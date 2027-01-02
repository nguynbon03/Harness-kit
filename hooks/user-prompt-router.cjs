#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readStdinSync } = require('./lib/stdin.cjs');
const { resolveStateDir } = require('../scripts/pack-manager.cjs');
const {
  routePrompt,
  formatCompactRouteHint,
  formatAutoPipelineDirective,
  detectPromptDirectives,
} = require('../scripts/intent-router.cjs');
const { precheckAbsorbInput, formatAbsorbHookContext } = require('../scripts/absorb-precheck.cjs');
const { deriveProjectScope, saveHandoff, loadHandoff, writeFileAtomic } = require('../scripts/memory-engine.cjs');
const { getDirtyDomains, consumePendingSpecialistNudge, isChildSubagentPayload } = require('./lib/turn-state.cjs');
const { recordActivation } = require('./lib/activation-telemetry.cjs');
const {
  PRE_COMPACT_PRESSURE_BYTES,
  PRE_COMPACT_PRESSURE_COOLDOWN_MS,
  CONTEXT_ROT_RECITE_BYTES,
  CONTEXT_ROT_RECITE_COOLDOWN_MS,
  readRegularFileSafe,
  isBroadOrSensitiveDir,
  isNonRepoEphemeral,
  resolveEffectiveCwd,
  inspectTranscriptCompact,
  extractAnchoredSessionState,
  saveConversationHandoff,
  buildContextAnchorRecitation,
  writeLastCompactMarker,
  buildActiveTaskSnippet,
  buildPostCompactRecoveryMessage,
} = require('./lib/compact-handoff.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const HOOK_EVENT = process.env.HARNESS_HOOK_EVENT || '';
const IS_AGY_ENV = TARGET === 'antigravity' || (!TARGET && Boolean(process.env.PLUGIN_ROOT));
const MAX_STATE_BYTES = 4096;

function emitAgyPreInvocation(message) {
  if (!message) {
    process.stdout.write('{}\n');
    return;
  }
  process.stdout.write(JSON.stringify({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message,
        },
      },
    ],
  }) + '\n');
}

function resolvePreInvStatePath(convId) {
  const stateDir = resolveStateDir();
  if (!fs.existsSync(stateDir)) {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  }
  const hash = crypto.createHash('sha256').update(convId).digest('hex').slice(0, 16);
  return path.join(stateDir, `preinv-state-${hash}.json`);
}

function readPreInvState(statePath) {
  const defaults = { lastTurnKey: '', lastCheckpointStep: -1, lastPressureSnapTs: 0, lastReciteTs: 0 };
  if (!statePath) return defaults;
  try {
    const file = readRegularFileSafe(statePath, MAX_STATE_BYTES);
    if (!file) return defaults;
    const prev = JSON.parse(file.content);
    if (!prev || typeof prev !== 'object' || Array.isArray(prev)) return defaults;
    return {
      lastTurnKey: typeof prev.lastTurnKey === 'string' ? prev.lastTurnKey : '',
      lastCheckpointStep: Number.isInteger(prev.lastCheckpointStep) && prev.lastCheckpointStep >= 0
        ? prev.lastCheckpointStep
        : -1,
      lastPressureSnapTs: Number.isFinite(prev.lastPressureSnapTs) && prev.lastPressureSnapTs >= 0
        ? prev.lastPressureSnapTs
        : 0,
      lastReciteTs: Number.isFinite(prev.lastReciteTs) && prev.lastReciteTs >= 0
        ? prev.lastReciteTs
        : 0,
    };
  } catch {
    return defaults;
  }
}

function writePreInvStateAtomic(statePath, stateObj) {
  if (!statePath) return;
  try {
    const payload = {
      lastTurnKey: typeof stateObj.lastTurnKey === 'string' ? stateObj.lastTurnKey : '',
      lastCheckpointStep: Number.isInteger(stateObj.lastCheckpointStep) ? stateObj.lastCheckpointStep : -1,
      lastPressureSnapTs: Number.isFinite(stateObj.lastPressureSnapTs) && stateObj.lastPressureSnapTs >= 0
        ? stateObj.lastPressureSnapTs
        : 0,
      lastReciteTs: Number.isFinite(stateObj.lastReciteTs) && stateObj.lastReciteTs >= 0
        ? stateObj.lastReciteTs
        : 0,
      ts: Date.now(),
    };
    writeFileAtomic(statePath, JSON.stringify(payload), 0o600);
  } catch {}
}

function extractConvMeta(payload) {
  const convId = typeof payload.conversationId === 'string' ? payload.conversationId.trim() : '';
  if (!convId || convId.length > 128) return { convId: '', turnKey: '' };
  const validSteps = typeof payload.initialNumSteps === 'number'
    && Number.isInteger(payload.initialNumSteps)
    && payload.initialNumSteps >= 0;
  return {
    convId,
    turnKey: validSteps ? `${convId}:${payload.initialNumSteps}` : '',
  };
}

function extractStringPrompt(payload, fields) {
  for (const k of fields) {
    if (typeof payload[k] === 'string' && payload[k].trim()) {
      return payload[k].trim();
    }
  }
  return '';
}

function savePressureSnapshotIfSafe(cwd, prompt, event = 'PreCompact') {
  if (!cwd || isNonRepoEphemeral(cwd) || isBroadOrSensitiveDir(cwd)) return;
  try {
    const existing = loadHandoff(cwd);
    const existingSummary = existing && typeof existing.summary === 'string' ? existing.summary : '';
    const canAutoFill = !existingSummary || existingSummary.startsWith('[ActiveTask]');
    const taskSnippet = canAutoFill ? buildActiveTaskSnippet(prompt) : '';
    saveHandoff({ cwd, event, summary: taskSnippet });
  } catch {}
}

function persistAnchoredFromTranscript(convId, transcriptPath, cwd, opts = {}) {
  if (!convId || typeof transcriptPath !== 'string' || !transcriptPath.trim()) return null;
  try {
    const anchored = extractAnchoredSessionState(transcriptPath, { cwd });
    if (!anchored) return null;
    return saveConversationHandoff(convId, {
      ...anchored,
      cwd,
      ...(opts.incrementCompaction ? { incrementCompaction: true } : {}),
    });
  } catch {
    return null;
  }
}

function buildContextForPrompt(prompt, cwd, opts = {}) {
  const directives = detectPromptDirectives(prompt);

  // 1. Respect explicit NON-absorb `/harness:<workflow>` commands (never hijack /harness:fix, /harness:review, etc.)
  const explicitMatch = prompt.match(/(?:^|[\s(`"'[])\/harness:([a-z0-9-]+)\b/i);
  const explicitCmd = explicitMatch ? `/harness:${explicitMatch[1].toLowerCase()}` : '';
  const DOMAIN_CMDS = new Set([
    '/harness:fe', '/harness:be', '/harness:db', '/harness:devops',
    '/harness:security', '/harness:mmo', '/harness:growth', '/harness:data', '/harness:ai',
  ]);
  const isExplicitNonAbsorbWorkflow = Boolean(
    explicitCmd && explicitCmd !== '/harness:absorb' && !DOMAIN_CMDS.has(explicitCmd)
  );

  let baseContext = '';
  let pipelineLine = '';

  // 2. Universal Absorb Auto-Precheck FIRST unless user explicitly invoked a non-absorb workflow
  if (!isExplicitNonAbsorbWorkflow) {
    const absorbReport = precheckAbsorbInput(prompt);
    if (absorbReport.hasCandidateUrls && absorbReport.absorbIntent) {
      baseContext = formatAbsorbHookContext(absorbReport);
    }
  }

  // 3. General VI/EN intent router + Vault lesson hint + Zero-Slash Auto-Pipeline (+ secret-free activation telemetry)
  if (!baseContext) {
    const routed = routePrompt(prompt, { cwd, vaultLimit: 2 });
    if (routed.matched) {
      pipelineLine = formatAutoPipelineDirective(routed);
      baseContext = formatCompactRouteHint(routed, { maxChars: 480 });
      try {
        recordActivation({
          op: 'route',
          harness: opts.harness || (IS_AGY_ENV ? 'antigravity' : (TARGET || 'unknown')),
          repo: deriveProjectScope(cwd),
          sessionId: opts.sessionId || '',
          attrs: {
            command: routed.command,
            domain: routed.domain,
            specialist: routed.specialist,
            specialists: routed.specialists || [routed.specialist],
            secondary: routed.secondary || [],
            explicit: Boolean(routed.explicit),
            gateDomain: routed.gateDomain || null,
          },
        });
      } catch {}
    }
  }

  // 4. Antigravity Shift-Left Reminder (AGY PostToolUse keeps strict {} protojson, so unverified domain edits surface once on next Turn-0 PreInvocation)
  let shiftLeftLine = '';
  if (opts.includeShiftLeft && opts.sessionId) {
    try {
      const dirty = getDirtyDomains(cwd, { sessionId: opts.sessionId });
      if (dirty.length > 0) {
        const top = dirty[0];
        shiftLeftLine = `[Shift-Left] Unverified ${top.domain} edits (${top.fileCount} files) -> run \`${top.gateCmd}\` or dispatch ${top.specialist}.`.slice(0, 140);
      }
    } catch {}
  }

  return [baseContext, pipelineLine, shiftLeftLine, ...directives.lines].filter(Boolean).join('\n');
}

function main() {
  const { ok, raw } = readStdinSync();

  if (IS_AGY_ENV) {
    // Legacy `antigravity user-prompt` stays an instant no-op; active Antigravity routing uses `PreInvocation`.
    if (HOOK_EVENT && HOOK_EVENT !== 'PreInvocation') {
      process.stdout.write('{}\n');
      return;
    }
    if (!ok || !raw) {
      process.stdout.write('{}\n');
      return;
    }
    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      process.stdout.write('{}\n');
      return;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      process.stdout.write('{}\n');
      return;
    }

    const invNum = payload.invocationNum === undefined ? 0 : payload.invocationNum;
    if (!Number.isInteger(invNum) || invNum < 0) {
      process.stdout.write('{}\n');
      return;
    }

    const cwd = resolveEffectiveCwd(payload);
    const { convId, turnKey } = extractConvMeta(payload);
    const statePath = convId ? resolvePreInvStatePath(convId) : '';
    const state = readPreInvState(statePath);
    let stateDirty = false;
    let compactRecovery = '';
    const nowMs = Date.now();
    let anchoredRefreshedThisTurn = false;

    // 0. Antigravity Auto-Compact Continuity (detects SYSTEM CHECKPOINT in transcript tail on BOTH Turn 0 & mid-turn!)
    let compactInfo = { ok: false, fileSize: 0, checkpointStep: null };
    if (convId && typeof payload.transcriptPath === 'string' && payload.transcriptPath.trim()) {
      compactInfo = inspectTranscriptCompact(payload.transcriptPath);
      if (compactInfo.checkpointStep !== null && compactInfo.checkpointStep > state.lastCheckpointStep) {
        state.lastCheckpointStep = compactInfo.checkpointStep;
        state.lastPressureSnapTs = nowMs;
        state.lastReciteTs = nowMs;
        stateDirty = true;
        anchoredRefreshedThisTurn = true;
        persistAnchoredFromTranscript(convId, payload.transcriptPath, cwd, { incrementCompaction: true });
        savePressureSnapshotIfSafe(cwd, extractStringPrompt(payload, ['lastUserInput', 'prompt']), 'AutoCompact');
        writeLastCompactMarker(cwd, {
          source: 'antigravity-auto-compact',
          stepIndex: compactInfo.checkpointStep,
        });
        compactRecovery = buildPostCompactRecoveryMessage(cwd, { sessionId: convId, convId });
      }
    }

    // 0b. Mid-turn Monolith Breaker & Missing-Specialist Nudge (fires ONCE per threshold crossing; skipped for child subagents & Tier 0)
    let specialistNudge = '';
    if (convId && !isChildSubagentPayload(payload)) {
      try {
        specialistNudge = consumePendingSpecialistNudge(cwd, { sessionId: convId });
      } catch {}
    }

    // Mid-turn follow-up calls (invocationNum > 0): emit ONLY fresh post-compact handoff or 1-time specialist nudge, else silent {}
    if (invNum !== 0) {
      if (stateDirty && statePath) writePreInvStateAtomic(statePath, state);
      emitAgyPreInvocation([compactRecovery, specialistNudge].filter(Boolean).join('\n\n'));
      return;
    }

    // Validate prompt BEFORE touching turn-debounce state (prevents empty warmup calls from poisoning turn 0)
    const prompt = extractStringPrompt(payload, ['lastUserInput', 'prompt']);
    if (!prompt) {
      if (stateDirty && statePath) writePreInvStateAtomic(statePath, state);
      emitAgyPreInvocation([compactRecovery, specialistNudge].filter(Boolean).join('\n\n'));
      return;
    }

    // Proactive Pre-Compact pressure snapshot when transcript grows large (Turn 0, 5-min cooldown; works in scratch dirs too!)
    if (
      convId &&
      !anchoredRefreshedThisTurn &&
      compactInfo.ok &&
      compactInfo.fileSize >= PRE_COMPACT_PRESSURE_BYTES &&
      nowMs - state.lastPressureSnapTs >= PRE_COMPACT_PRESSURE_COOLDOWN_MS
    ) {
      persistAnchoredFromTranscript(convId, payload.transcriptPath, cwd);
      anchoredRefreshedThisTurn = true;
      savePressureSnapshotIfSafe(cwd, prompt);
      state.lastPressureSnapTs = nowMs;
      stateDirty = true;
    }

    if (turnKey && state.lastTurnKey === turnKey) {
      if (stateDirty && statePath) writePreInvStateAtomic(statePath, state);
      emitAgyPreInvocation([compactRecovery, specialistNudge].filter(Boolean).join('\n\n'));
      return;
    }

    // Mid-session Context-Rot Recitation when transcript grows large (>= 550 KB, 10-min cooldown, Turn 0, only when compactRecovery is empty)
    let anchorRecite = '';
    if (
      convId &&
      !compactRecovery &&
      compactInfo.ok &&
      compactInfo.fileSize >= CONTEXT_ROT_RECITE_BYTES &&
      nowMs - state.lastReciteTs >= CONTEXT_ROT_RECITE_COOLDOWN_MS
    ) {
      if (!anchoredRefreshedThisTurn) {
        persistAnchoredFromTranscript(convId, payload.transcriptPath, cwd);
      }
      anchorRecite = buildContextAnchorRecitation(convId);
      if (anchorRecite) {
        state.lastReciteTs = nowMs;
        stateDirty = true;
      }
    }

    const turnMessage = buildContextForPrompt(prompt, cwd, {
      harness: 'antigravity',
      sessionId: convId,
      includeShiftLeft: Boolean(convId) && !compactRecovery,
    });

    if (turnKey) {
      state.lastTurnKey = turnKey;
      stateDirty = true;
    }
    if (stateDirty && statePath) {
      writePreInvStateAtomic(statePath, state);
    }

    emitAgyPreInvocation([compactRecovery, specialistNudge, anchorRecite, turnMessage].filter(Boolean).join('\n\n'));
    return;
  }

  if (!ok || !raw) return;

  let payload = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;

  const prompt = extractStringPrompt(payload, ['prompt', 'user_prompt', 'userPrompt', 'message']);
  if (!prompt) return;

  const cwd = resolveEffectiveCwd(payload);
  const sessionId = (typeof payload.session_id === 'string' && payload.session_id.trim())
    ? payload.session_id.trim()
    : ((typeof payload.conversationId === 'string' && payload.conversationId.trim()) ? payload.conversationId.trim() : '');
  const hint = buildContextForPrompt(prompt, cwd, {
    harness: TARGET || 'claude',
    sessionId,
    includeShiftLeft: false,
  });
  if (!hint) return;

  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: hint,
    },
  }) + '\n');
}

try {
  main();
} catch {
  if (IS_AGY_ENV) process.stdout.write('{}\n');
}
process.exit(0);
