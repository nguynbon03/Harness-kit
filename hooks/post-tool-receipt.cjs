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
  extractGateDomainFromCommand,
  isGateSegmentAuthoritative,
  extractScriptRunFromCommand,
  evaluateVerifyScope,
  isChildSubagentPayload,
  recordCodeEdit,
  recordSpecialistDispatch,
  consumePendingSpecialistNudge,
  recordVerifyOutcome,
  runFastEditSensors,
} = require('./lib/turn-state.cjs');
const {
  resolveEffectiveCwd,
  isBroadOrSensitiveDir,
} = require('./lib/compact-handoff.cjs');
const {
  extractAssetRef,
  extractAgentDispatch,
  recordActivation,
} = require('./lib/activation-telemetry.cjs');
const { recordCommandOutcome, deriveProjectScope } = require('../scripts/memory-engine.cjs');

const READ_TOOL_RE = /^(?:read_file|read|view_file|view_file_outline|view_code_item)$/i;

function extractReadFilePath(args) {
  if (!args || typeof args !== 'object') return '';
  for (const k of ['Path', 'file_path', 'filePath', 'path', 'AbsolutePath']) {
    if (typeof args[k] === 'string' && args[k].trim()) return args[k].trim();
  }
  return '';
}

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
  const call = extractCall(payload, TARGET);
  const isAgy = TARGET ? TARGET === 'antigravity' : (call.agy || IS_AGY_ENV);
  const hasPayloadError = typeof payload.error === 'string' && Boolean(payload.error.trim());
  const eventName =
    payload.hook_event_name ||
    payload.hookEventName ||
    (hasPayloadError ? 'PostToolUseFailure' : 'PostToolUse');
  const isFailureEvent = eventName === 'PostToolUseFailure' || hasPayloadError;
  const sessionId = String(payload.session_id || payload.conversationId || '');
  const rawCwdFallback =
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (payload.toolCall && typeof payload.toolCall.cwd === 'string' && payload.toolCall.cwd) ||
    process.cwd();
  const cwd = resolveEffectiveCwd({ ...payload, cwd: rawCwdFallback });
  const safeStateCwd = !isBroadOrSensitiveDir(cwd);
  const isChildSubagent = isChildSubagentPayload(payload);

  const harness = TARGET || (isAgy ? 'antigravity' : 'unknown');
  const repoScope = deriveProjectScope(cwd);

  // Resolve any previously deferred Antigravity receipts whose transcript steps have now flushed
  if (isAgy) {
    resolvePending();
  }

  // 0a. Lightweight secret-free Activation Telemetry + Session Specialist Dispatch Tracking (<5ms, fail-open)
  // Only successful native subagent tool calls (`invoke_subagent`/`Agent`/`Task`/`spawn_agent`) satisfy the verifier gate
  const dispatch = extractAgentDispatch(call.toolName, call.args, call.command);
  if (dispatch && !isFailureEvent) {
    let orcaFailed = false;
    if (dispatch.via === 'orca') {
      const oInf = inferExit(payload, call, TARGET);
      if (oInf && typeof oInf.exitCode === 'number' && oInf.exitCode !== 0) orcaFailed = true;
    }
    if (!orcaFailed) {
      recordActivation({ op: 'agent_dispatch', harness, repo: repoScope, sessionId, attrs: dispatch });
      if (safeStateCwd && dispatch.via !== 'orca') {
        try {
          recordSpecialistDispatch(cwd, dispatch.agent, { sessionId });
        } catch {}
      }
    }
  }
  if (READ_TOOL_RE.test(String(call.toolName || '').trim())) {
    const assetRef = extractAssetRef(extractReadFilePath(call.args));
    if (assetRef) {
      recordActivation({ op: 'skill_read', harness, repo: repoScope, sessionId, attrs: assetRef });
    }
    return;
  }

  // 1. Fast Computational Sensors + Shift-Left Domain Nudge + Doom-Loop Tracking for File-Edit Tools
  if (isEditToolName(call.toolName)) {
    const editedPaths = extractEditedFilePaths(call.toolName, call.args, cwd);
    if (editedPaths.length > 0) {
      const warnings = [];
      const nudges = [];
      for (const editedPath of editedPaths) {
        if (safeStateCwd) {
          const editTrack = recordCodeEdit(cwd, editedPath, { sessionId });
          if (editTrack.doomLoopWarning) warnings.push(editTrack.doomLoopWarning);
          if (editTrack.domainGateWarning) warnings.push(editTrack.domainGateWarning);
          if (editTrack.shiftLeftNudge) nudges.push(editTrack.shiftLeftNudge);
        }
        const sensor = runFastEditSensors(editedPath);
        if (sensor.warnings.length > 0) warnings.push(...sensor.warnings);
      }
      // Record telemetry strictly AFTER turn-state lock release to prevent recursive lock deadlock
      for (const n of nudges) {
        recordActivation({
          op: 'shift_left_nudge',
          harness,
          repo: repoScope,
          sessionId,
          attrs: { domain: n.domain, fileCount: n.fileCount, specialist: n.specialist, emitted: !isAgy },
        });
      }
      if (!isAgy && safeStateCwd && !isChildSubagent) {
        try {
          const spNudge = consumePendingSpecialistNudge(cwd, { sessionId });
          if (spNudge) warnings.push(spNudge);
        } catch {}
      }
      emitFeedback(isAgy, warnings, eventName);
    }
    return;
  }

  // 1b. Track anchored `harness script run <id>` runs in telemetry (ignores echo/commit/help strings)
  if (call.command) {
    const scriptId = extractScriptRunFromCommand(call.command);
    if (scriptId) {
      const sInf = inferExit(payload, call, TARGET);
      const sCode = sInf && typeof sInf.exitCode === 'number' && Number.isFinite(sInf.exitCode) ? sInf.exitCode : null;
      recordActivation({ op: 'script_run', harness, repo: repoScope, sessionId, attrs: { scriptId, exitCode: sCode } });
    }
  }

  // 2. Verification Command HMAC Receipts + Failure DNA + Command Doom-Loop Tracking
  if (!isVerificationCommand(call.command) || !isExitAuthoritative(call.command)) {
    const nonVerifyGate = extractGateDomainFromCommand(call.command);
    if (nonVerifyGate && isGateSegmentAuthoritative(call.command)) {
      const gInf = inferExit(payload, call, TARGET);
      const gCode = gInf && typeof gInf.exitCode === 'number' && Number.isFinite(gInf.exitCode) ? gInf.exitCode : null;
      const gScope = evaluateVerifyScope(cwd, call.command);
      recordActivation({ op: 'gate_run', harness, repo: repoScope, sessionId, attrs: { domain: nonVerifyGate, exitCode: gCode, fullRepo: gScope.fullRepo } });
      // Non-Stop-Gate domain gates (e.g. `harness gate fe .`) clear only their own Shift-Left domain state on full-repo pass (never bypassing Stop Gate!)
      if (gCode === 0 && gScope.fullRepo) {
        recordVerifyOutcome(cwd, call.command, 0, { sessionId, eventTs: Date.now(), clearsTurnState: false, fullRepo: true });
      }
    }
    return;
  }

  const inf = inferExit(payload, call, TARGET);
  if (!inf) return;

  const key = makeReceiptKey(payload.conversationId || payload.session_id, call.toolUseId, payload.stepIdx);
  const gateDomain = extractGateDomainFromCommand(call.command);

  if (inf.pending) {
    const step = readAgyStep(payload.transcriptPath, payload.stepIdx);
    if (step && typeof step.exitCode === 'number' && Number.isFinite(step.exitCode)) {
      if (!claimReceiptKey(key)) return;
      const now = Date.now();
      const scope = evaluateVerifyScope(cwd, call.command);
      recordReceipt({ cwd, command: call.command, exitCode: step.exitCode, toolUseId: call.toolUseId, harness, ts: now, fullRepo: scope.fullRepo });
      recordCommandOutcome({ cwd, command: call.command, exitCode: step.exitCode, errorHint: step.errorHint || '' });
      recordVerifyOutcome(cwd, call.command, step.exitCode, { sessionId, eventTs: now, clearsTurnState: scope.clearsTurnState });
      if (gateDomain) {
        recordActivation({ op: 'gate_run', harness, repo: repoScope, sessionId, attrs: { domain: gateDomain, exitCode: step.exitCode, fullRepo: scope.fullRepo } });
      }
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
    if (gateDomain) {
      recordActivation({ op: 'gate_run', harness, repo: repoScope, sessionId, attrs: { domain: gateDomain, exitCode: inf.exitCode, fullRepo: scope.fullRepo } });
    }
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
