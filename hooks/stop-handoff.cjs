#!/usr/bin/env node
'use strict';

const { readStdinSync } = require('./lib/stdin.cjs');
const { saveHandoff, loadHandoff } = require('../scripts/memory-engine.cjs');
const { resolvePending } = require('./lib/exit-code.cjs');
const { checkStopVerificationGate, checkStopTier2VerifierGate, isChildSubagentPayload } = require('./lib/turn-state.cjs');
const {
  resolveEffectiveCwd,
  isBroadOrSensitiveDir,
  isNonRepoEphemeral,
  writeLastCompactMarker,
  buildActiveTaskSnippet,
} = require('./lib/compact-handoff.cjs');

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
  const cwd = resolveEffectiveCwd(payload);
  const sessionId = String(payload.session_id || payload.conversationId || '');
  const isAgy = TARGET ? TARGET === 'antigravity' : (IS_AGY_ENV || Boolean(payload.conversationId));

  // Flush any deferred Antigravity verification receipts at end of turn
  if (isAgy) {
    resolvePending();
  }

  // Deterministic Stop Verification Gate + Tier-2 Builder!=Breaker Verifier Gate (bounded max 2 blocks, honors stop_hook_active & continuationActive)
  const isStop = /^stop$/i.test(String(event || ''));
  const isPreCompact = /^pre[-_]?compact$/i.test(String(event || ''));
  let unverifiedSummary = '';
  let verifiedCleanStop = false;
  const stopHookActive = payload.stop_hook_active === true || payload.stopHookActive === true || payload.continuationActive === true;
  const isChildSubagent = isChildSubagentPayload(payload);
  if (isStop && !stopHookActive) {
    // On Antigravity, check Tier-2 Verifier Gate FIRST so early return does not prematurely consume stopBlocks on checkStopVerificationGate
    const termReason = String(payload.terminationReason || 'NO_TOOL_CALL').toUpperCase();
    if (isAgy && !isChildSubagent && termReason === 'NO_TOOL_CALL') {
      const verifierGate = checkStopTier2VerifierGate(cwd, { sessionId });
      if (verifierGate.shouldBlock) {
        if (!isBroadOrSensitiveDir(cwd)) {
          saveHandoff({ cwd, event, summary: `[BLOCKED_STOP] Missing Tier-2 verifiers: ${(verifierGate.missingVerifiers || []).join(', ')}` });
        }
        process.stdout.write(JSON.stringify({ decision: 'continue', reason: verifierGate.reason }) + '\n');
        return;
      }
    }

    const gate = checkStopVerificationGate(cwd, { sessionId });
    if (gate.shouldBlock) {
      if (!isAgy) {
        if (!isBroadOrSensitiveDir(cwd)) {
          saveHandoff({ cwd, event, summary: `[BLOCKED_STOP] Unverified edits: ${(gate.editedFiles || []).join(', ')}` });
        }
        process.stdout.write(JSON.stringify({ decision: 'block', reason: gate.reason }) + '\n');
        return;
      }
      unverifiedSummary = `[UNVERIFIED_CODE_EDIT] Edited ${(gate.editedFiles || []).join(', ')} without fresh exit-0 receipt`;
    } else if (gate.capped) {
      unverifiedSummary = `[UNVERIFIED_CODE_EDIT] Edited ${(gate.editedFiles || []).join(', ')} without fresh exit-0 receipt (stop-block cap reached)`;
    } else if (gate.clean || gate.verified || gate.expired) {
      verifiedCleanStop = true;
    }

    // On Claude/Codex, enforce Tier-2 Builder!=Breaker Verifier Gate after test verification passes (skipped inside child subagents)
    if (!isAgy && !isChildSubagent) {
      const verifierGate = checkStopTier2VerifierGate(cwd, { sessionId });
      if (verifierGate.shouldBlock) {
        if (!isBroadOrSensitiveDir(cwd)) {
          saveHandoff({ cwd, event, summary: `[BLOCKED_STOP] Missing Tier-2 verifiers: ${(verifierGate.missingVerifiers || []).join(', ')}` });
        }
        process.stdout.write(JSON.stringify({ decision: 'block', reason: verifierGate.reason }) + '\n');
        return;
      }
    }
  }

  // Capture concise [ActiveTask] fallback summary on real repos ONLY when no manual handoff summary exists
  const canPersistRepoMeta = !isNonRepoEphemeral(cwd) && !isBroadOrSensitiveDir(cwd);
  let summaryToSave = unverifiedSummary;
  if (!summaryToSave && canPersistRepoMeta) {
    const rawPrompt = (typeof payload.lastUserInput === 'string' && payload.lastUserInput)
      || (typeof payload.prompt === 'string' && payload.prompt)
      || '';
    if (rawPrompt) {
      const existing = loadHandoff(cwd);
      const prevSum = existing && typeof existing.summary === 'string' ? existing.summary : '';
      const isGateOrAuto = !prevSum
        || prevSum.startsWith('[ActiveTask]')
        || (verifiedCleanStop && /^\[(?:BLOCKED_STOP|UNVERIFIED_CODE_EDIT)\]/.test(prevSum));
      if (isGateOrAuto) {
        summaryToSave = buildActiveTaskSnippet(rawPrompt);
      }
    }
  }

  // Persist cross-harness handoff snapshot on Stop/PreCompact (clear stale [BLOCKED_STOP] ONLY on verified clean Stop)
  if (!isBroadOrSensitiveDir(cwd)) {
    saveHandoff(
      { cwd, event, summary: summaryToSave },
      { clearGateSummary: verifiedCleanStop }
    );
  }

  const hitTokenBudget = String(payload.terminationReason || '').toUpperCase() === 'MAX_TOKEN_BUDGET_EXCEEDED';
  if ((isPreCompact || hitTokenBudget) && canPersistRepoMeta) {
    writeLastCompactMarker(cwd, {
      source: isPreCompact ? 'claude-pre-compact' : 'stop-token-budget',
    });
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
