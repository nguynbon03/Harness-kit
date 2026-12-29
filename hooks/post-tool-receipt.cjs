#!/usr/bin/env node
'use strict';

const { readStdinSync } = require('./lib/stdin.cjs');
const { isVerificationCommand, isExitAuthoritative, recordReceipt } = require('./lib/receipts.cjs');
const {
  extractCall,
  inferExit,
  readAgyStep,
  makeReceiptKey,
  claimReceiptKey,
  enqueuePending,
  resolvePending,
} = require('./lib/exit-code.cjs');
const {
  isEditToolName,
  extractEditedFilePaths,
  evaluateVerifyScope,
  recordCodeEdit,
  recordVerifyOutcome,
  runFastEditSensors,
} = require('./lib/turn-state.cjs');
const { recordCommandOutcome } = require('../scripts/memory-engine.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const IS_AGY_ENV = TARGET === 'antigravity' || (!TARGET && Boolean(process.env.PLUGIN_ROOT));

function emitFeedback(isAgy, warnings, eventName = 'PostToolUse') {
  if (isAgy) return; // Antigravity PostToolUse keeps strict {} protojson output
  if (!Array.isArray(warnings) || warnings.length === 0) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: eventName || 'PostToolUse',
      additionalContext: warnings.join('\n').slice(0, 800),
    },
  }) + '\n');
}

function main() {
  const { ok, raw } = readStdinSync();
  if (!ok || !raw) return;

  const payload = JSON.parse(raw);
  const call = extractCall(payload);
  const isAgy = call.agy || IS_AGY_ENV;
  const eventName =
    payload.hook_event_name ||
    payload.hookEventName ||
    (typeof payload.error === 'string' && payload.error.trim() ? 'PostToolUseFailure' : 'PostToolUse');
  const sessionId = String(payload.session_id || payload.conversationId || '');
  const cwd =
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (payload.toolCall && typeof payload.toolCall.cwd === 'string' && payload.toolCall.cwd) ||
    process.cwd();

  // Resolve any previously deferred Antigravity receipts whose transcript steps have now flushed
  if (isAgy) {
    resolvePending();
  }

  // 1. Fast Computational Sensors + Doom-Loop Tracking for File-Edit Tools (incl. Codex apply_patch & AGY quoted Path)
  if (isEditToolName(call.toolName)) {
    const editedPaths = extractEditedFilePaths(call.toolName, call.args, cwd);
    if (editedPaths.length > 0) {
      const warnings = [];
      for (const editedPath of editedPaths) {
        const editTrack = recordCodeEdit(cwd, editedPath, { sessionId });
        if (editTrack.doomLoopWarning) warnings.push(editTrack.doomLoopWarning);
        const sensor = runFastEditSensors(editedPath);
        if (sensor.warnings.length > 0) warnings.push(...sensor.warnings);
      }
      emitFeedback(isAgy, warnings, eventName);
    }
    return;
  }

  // 2. Verification Command HMAC Receipts + Failure DNA + Command Doom-Loop Tracking
  if (!isVerificationCommand(call.command) || !isExitAuthoritative(call.command)) return;

  const inf = inferExit(payload, call, TARGET);
  if (!inf) return;

  const harness = TARGET || (isAgy ? 'antigravity' : 'unknown');
  const key = makeReceiptKey(payload.conversationId || payload.session_id, call.toolUseId, payload.stepIdx);

  if (inf.pending) {
    const step = readAgyStep(payload.transcriptPath, payload.stepIdx);
    if (step && typeof step.exitCode === 'number' && Number.isFinite(step.exitCode)) {
      if (!claimReceiptKey(key)) return;
      const now = Date.now();
      const scope = evaluateVerifyScope(cwd, call.command);
      recordReceipt({ cwd, command: call.command, exitCode: step.exitCode, toolUseId: call.toolUseId, harness, ts: now, fullRepo: scope.fullRepo });
      recordCommandOutcome({ cwd, command: call.command, exitCode: step.exitCode, errorHint: step.errorHint || '' });
      recordVerifyOutcome(cwd, call.command, step.exitCode, { sessionId, eventTs: now, clearsTurnState: scope.clearsTurnState });
      return;
    }
    enqueuePending({
      key,
      cwd,
      sessionId,
      command: call.command,
      toolUseId: call.toolUseId,
      harness,
      transcriptPath: payload.transcriptPath,
      stepIdx: payload.stepIdx,
    });
    return;
  }

  if (typeof inf.exitCode === 'number' && Number.isFinite(inf.exitCode)) {
    if (!claimReceiptKey(key)) return;
    const now = Date.now();
    const scope = evaluateVerifyScope(cwd, call.command);
    recordReceipt({ cwd, command: call.command, exitCode: inf.exitCode, toolUseId: call.toolUseId, harness, ts: now, fullRepo: scope.fullRepo });
    recordCommandOutcome({ cwd, command: call.command, exitCode: inf.exitCode, errorHint: inf.errorHint || '' });
    const outcome = recordVerifyOutcome(cwd, call.command, inf.exitCode, { sessionId, eventTs: now, clearsTurnState: scope.clearsTurnState });
    if (outcome.doomLoopWarning) {
      emitFeedback(isAgy, [outcome.doomLoopWarning], eventName);
    }
  }
}

try {
  main();
} catch {
  // PostToolUse sensors, receipts & Failure DNA are fail-open
}
if (IS_AGY_ENV) {
  process.stdout.write('{}\n');
}
process.exit(0);
