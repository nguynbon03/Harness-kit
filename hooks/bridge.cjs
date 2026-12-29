#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ALLOWED_TARGETS = new Set(['claude', 'codex', 'antigravity']);
const HOOK_MAP = {
  'session-start': 'session-start.cjs',
  'user-prompt': 'user-prompt-router.cjs',
  'pre-invocation': 'user-prompt-router.cjs',
  'pre-tool': 'pre-tool-guard.cjs',
  'post-tool': 'post-tool-receipt.cjs',
  'pre-compact': 'stop-handoff.cjs',
  'stop': 'stop-handoff.cjs',
};
const EVENT_NAME_MAP = {
  'session-start': 'SessionStart',
  'user-prompt': 'UserPromptSubmit',
  'pre-invocation': 'PreInvocation',
  'pre-tool': 'PreToolUse',
  'post-tool': 'PostToolUse',
  'pre-compact': 'PreCompact',
  'stop': 'Stop',
};
const AGY_DEFAULT = {
  'session-start': '{}',
  'user-prompt': '{}',
  'pre-invocation': '{}',
  'pre-tool': '{}',
  'post-tool': '{}',
  'pre-compact': '{"decision":""}',
  'stop': '{"decision":""}',
};

const rawTarget = process.argv[2] || '';
const mode = process.argv[3] || '';

if (!ALLOWED_TARGETS.has(rawTarget)) {
  process.stderr.write(`[HarnessKit] unknown bridge target "${rawTarget}"\n`);
  process.exit(mode === 'pre-tool' ? 2 : 0);
}

const target = rawTarget;
const scriptName = Object.hasOwn(HOOK_MAP, mode) ? HOOK_MAP[mode] : null;
if (!scriptName) {
  if (target === 'antigravity') {
    process.stdout.write('{}\n');
  }
  process.exit(mode === 'pre-tool' ? 2 : 0);
}

const scriptPath = path.join(__dirname, scriptName);
const env = {
  ...process.env,
  HARNESS_BRIDGE_TARGET: target,
  HARNESS_HOOK_EVENT: EVENT_NAME_MAP[mode] || mode,
};

const childTimeoutMs = Math.max(
  100,
  Math.min(4500, Number(process.env.HARNESS_BRIDGE_TIMEOUT_MS) || 4000)
);

const result = spawnSync(process.execPath, [scriptPath], {
  stdio: ['inherit', 'pipe', 'inherit'],
  env,
  timeout: childTimeoutMs,
  killSignal: 'SIGKILL',
  maxBuffer: 1 << 20,
});

const out = (result.stdout || '').toString().trim();
const failed = Boolean(result.error) || result.status !== 0;

// Fail closed on pre-tool guard crash, timeout, or spawn failure
if (mode === 'pre-tool' && failed && result.status !== 2) {
  const reason = '[HarnessKit Security Guard] guard failed or timed out (fail-closed)';
  if (target === 'antigravity') {
    process.stdout.write(JSON.stringify({ decision: 'deny', reason }) + '\n');
    process.exit(0);
  }
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

if (target === 'antigravity') {
  let validJsonObj = false;
  if (out) {
    try {
      const parsed = JSON.parse(out);
      validJsonObj = Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed);
    } catch {}
  }
  if (mode === 'pre-tool' && (!validJsonObj || result.status !== 0)) {
    const reason = '[HarnessKit Security Guard] invalid or non-zero guard output (fail-closed)';
    process.stdout.write(JSON.stringify({ decision: 'deny', reason }) + '\n');
    process.exit(0);
  }
  process.stdout.write((validJsonObj ? out : (AGY_DEFAULT[mode] || '{}')) + '\n');
  process.exit(0);
}

if (out) {
  process.stdout.write(out + '\n');
}
if (mode === 'pre-tool' && typeof result.status !== 'number') {
  process.exit(2);
}
process.exit(typeof result.status === 'number' ? result.status : 0);
