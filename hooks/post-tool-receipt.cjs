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
const { recordCommandOutcome } = require('../scripts/memory-engine.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const IS_AGY_ENV = TARGET === 'antigravity' || (!TARGET && Boolean(process.env.PLUGIN_ROOT));

function main() {
  const { ok, raw } = readStdinSync();
  if (!ok || !raw) return;

  const payload = JSON.parse(raw);
  const call = extractCall(payload);
  const isAgy = call.agy || IS_AGY_ENV;

  // Resolve any previously deferred Antigravity receipts whose transcript steps have now flushed
  if (isAgy) {
    resolvePending();
  }

  if (!isVerificationCommand(call.command) || !isExitAuthoritative(call.command)) return;

  const inf = inferExit(payload, call, TARGET);
  if (!inf) return;

  const cwd =
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (payload.toolCall && typeof payload.toolCall.cwd === 'string' && payload.toolCall.cwd) ||
    process.cwd();
  const harness = TARGET || (isAgy ? 'antigravity' : 'unknown');
  const key = makeReceiptKey(payload.conversationId || payload.session_id, call.toolUseId, payload.stepIdx);

  if (inf.pending) {
    // Try immediate transcript lookup in case the step already flushed; otherwise defer to next PostToolUse/Stop
    const step = readAgyStep(payload.transcriptPath, payload.stepIdx);
    if (step && typeof step.exitCode === 'number' && Number.isFinite(step.exitCode)) {
      if (!claimReceiptKey(key)) return;
      recordReceipt({ cwd, command: call.command, exitCode: step.exitCode, toolUseId: call.toolUseId, harness });
      recordCommandOutcome({ cwd, command: call.command, exitCode: step.exitCode, errorHint: step.errorHint || '' });
      return;
    }
    enqueuePending({
      key,
      cwd,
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
    recordReceipt({ cwd, command: call.command, exitCode: inf.exitCode, toolUseId: call.toolUseId, harness });
    recordCommandOutcome({ cwd, command: call.command, exitCode: inf.exitCode, errorHint: inf.errorHint || '' });
  }
}

try {
  main();
} catch {
  // PostToolUse receipt & Failure DNA logging is fail-open
}
if (IS_AGY_ENV) {
  process.stdout.write('{}\n');
}
process.exit(0);
