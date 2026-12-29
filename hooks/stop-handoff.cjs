#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { readStdinSync } = require('./lib/stdin.cjs');
const { resolveStateDir } = require('../scripts/pack-manager.cjs');
const { saveHandoff, isEphemeralCwd, writeFileAtomic } = require('../scripts/memory-engine.cjs');
const { resolvePending } = require('./lib/exit-code.cjs');
const { checkStopVerificationGate } = require('./lib/turn-state.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const IS_AGY_ENV = TARGET === 'antigravity' || (!TARGET && Boolean(process.env.PLUGIN_ROOT));

function readPayload() {
  const { ok, raw } = readStdinSync();
  if (!ok || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function main() {
  const payload = readPayload();
  const event = payload.hookEventName || payload.hook_event_name || process.env.HARNESS_HOOK_EVENT || 'Stop';
  const cwd = (typeof payload.cwd === 'string' && payload.cwd) ? payload.cwd : process.cwd();
  const sessionId = String(payload.session_id || payload.conversationId || '');
  const isAgy = IS_AGY_ENV || Boolean(payload.conversationId);

  // Flush any deferred Antigravity verification receipts at end of turn
  if (isAgy) {
    resolvePending();
  }

  // Deterministic Stop Verification Gate (reuses HMAC receipt ledger; bounded max 2 blocks, honors stop_hook_active)
  const isStop = /^stop$/i.test(String(event || ''));
  const isPreCompact = /^pre[-_]?compact$/i.test(String(event || ''));
  let unverifiedSummary = '';
  let verifiedCleanStop = false;
  const stopHookActive = payload.stop_hook_active === true || payload.stopHookActive === true;
  if (isStop && !stopHookActive) {
    const gate = checkStopVerificationGate(cwd, { sessionId });
    if (gate.shouldBlock) {
      if (!isAgy) {
        saveHandoff({ cwd, event, summary: `[BLOCKED_STOP] Unverified edits: ${(gate.editedFiles || []).join(', ')}` });
        process.stdout.write(JSON.stringify({ decision: 'block', reason: gate.reason }) + '\n');
        return;
      }
      unverifiedSummary = `[UNVERIFIED_CODE_EDIT] Edited ${(gate.editedFiles || []).join(', ')} without fresh exit-0 receipt`;
    } else if (gate.capped) {
      unverifiedSummary = `[UNVERIFIED_CODE_EDIT] Edited ${(gate.editedFiles || []).join(', ')} without fresh exit-0 receipt (stop-block cap reached)`;
    } else if (gate.clean || gate.verified || gate.expired) {
      verifiedCleanStop = true;
    }
  }

  // Persist cross-harness handoff snapshot on Stop/PreCompact (clear stale [BLOCKED_STOP] ONLY on verified clean Stop)
  saveHandoff(
    { cwd, event, summary: unverifiedSummary },
    { clearGateSummary: verifiedCleanStop }
  );

  if (isPreCompact && !isEphemeralCwd(cwd)) {
    const stateDir = resolveStateDir();
    const snapPath = path.join(stateDir, 'last-compact.json');
    writeFileAtomic(snapPath, JSON.stringify({
      ts: new Date().toISOString(),
      cwd: path.resolve(cwd),
    }, null, 2) + '\n', 0o600);
  }

  if (isAgy) {
    process.stdout.write('{"decision":""}\n');
  }
}

try {
  main();
} catch {
  if (IS_AGY_ENV) {
    process.stdout.write('{"decision":""}\n');
  }
}
process.exit(0);
