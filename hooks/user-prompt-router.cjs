#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readStdinSync } = require('./lib/stdin.cjs');
const { resolveStateDir } = require('../scripts/pack-manager.cjs');
const { routePrompt, formatCompactRouteHint, detectPromptDirectives } = require('../scripts/intent-router.cjs');
const { precheckAbsorbInput, formatAbsorbHookContext } = require('../scripts/absorb-precheck.cjs');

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

function readPreInvTurnKey(statePath) {
  try {
    const st = fs.lstatSync(statePath);
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_STATE_BYTES) return '';
    const prev = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return prev && typeof prev.lastTurnKey === 'string' ? prev.lastTurnKey : '';
  } catch {
    return '';
  }
}

function writePreInvTurnKeyAtomic(statePath, turnKey) {
  try {
    // Refuse to overwrite if an unexpected symlink exists at the target path
    try {
      if (fs.lstatSync(statePath).isSymbolicLink()) return;
    } catch {}
    const tmp = `${statePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, JSON.stringify({ lastTurnKey: turnKey, ts: Date.now() }), { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, statePath);
  } catch {}
}

function extractTurnKey(payload) {
  const convId = typeof payload.conversationId === 'string' ? payload.conversationId.trim() : '';
  if (!convId || convId.length > 128) return null;
  if (typeof payload.initialNumSteps !== 'number' || !Number.isInteger(payload.initialNumSteps) || payload.initialNumSteps < 0) {
    return null;
  }
  return {
    convId,
    turnKey: `${convId}:${payload.initialNumSteps}`,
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

function buildContextForPrompt(prompt, cwd) {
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

  // 2. Universal Absorb Auto-Precheck FIRST unless user explicitly invoked a non-absorb workflow
  if (!isExplicitNonAbsorbWorkflow) {
    const absorbReport = precheckAbsorbInput(prompt);
    if (absorbReport.hasCandidateUrls && absorbReport.absorbIntent) {
      baseContext = formatAbsorbHookContext(absorbReport);
    }
  }

  // 3. General VI/EN intent router + Vault lesson hint
  if (!baseContext) {
    const routed = routePrompt(prompt, { cwd, vaultLimit: 2 });
    if (routed.matched) {
      baseContext = formatCompactRouteHint(routed);
    }
  }

  return [baseContext, ...directives.lines].filter(Boolean).join('\n');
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

    // Strict Turn-0 gate: proto3 protojson omits scalar 0, so treat undefined as 0; skip invocationNum > 0
    const invNum = payload.invocationNum === undefined ? 0 : payload.invocationNum;
    if (typeof invNum !== 'number' || invNum !== 0) {
      process.stdout.write('{}\n');
      return;
    }

    // Validate prompt BEFORE touching turn-debounce state (prevents empty warmup calls from poisoning turn 0)
    const prompt = extractStringPrompt(payload, ['lastUserInput', 'prompt']);
    if (!prompt) {
      process.stdout.write('{}\n');
      return;
    }

    const turnMeta = extractTurnKey(payload);
    let statePath = '';
    if (turnMeta) {
      statePath = resolvePreInvStatePath(turnMeta.convId);
      if (readPreInvTurnKey(statePath) === turnMeta.turnKey) {
        process.stdout.write('{}\n');
        return;
      }
    }

    const cwd = (typeof payload.cwd === 'string' && payload.cwd) ? payload.cwd : process.cwd();
    const message = buildContextForPrompt(prompt, cwd);

    if (turnMeta && statePath) {
      writePreInvTurnKeyAtomic(statePath, turnMeta.turnKey);
    }

    emitAgyPreInvocation(message);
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

  const cwd = (typeof payload.cwd === 'string' && payload.cwd) ? payload.cwd : process.cwd();
  const hint = buildContextForPrompt(prompt, cwd);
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
