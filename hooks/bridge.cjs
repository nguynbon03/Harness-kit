#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ALLOWED_TARGETS = new Set(['claude', 'codex', 'antigravity']);
const HOOK_MAP = {
  'session-start': 'session-start.cjs',
  'pre-tool': 'pre-tool-guard.cjs',
  'post-tool': 'post-tool-receipt.cjs',
  'pre-compact': 'stop-handoff.cjs',
  'stop': 'stop-handoff.cjs',
};

const rawTarget = process.argv[2] || 'claude';
const target = ALLOWED_TARGETS.has(rawTarget) ? rawTarget : 'claude';
const mode = process.argv[3] || '';
const scriptName = HOOK_MAP[mode];

if (!scriptName) {
  process.exit(0);
}

const scriptPath = path.join(__dirname, scriptName);
const EVENT_NAME_MAP = {
  'session-start': 'SessionStart',
  'pre-tool': 'PreToolUse',
  'post-tool': 'PostToolUse',
  'pre-compact': 'PreCompact',
  'stop': 'Stop',
};
const env = {
  ...process.env,
  HARNESS_BRIDGE_TARGET: target,
  HARNESS_HOOK_EVENT: EVENT_NAME_MAP[mode] || mode,
};

const result = spawnSync(process.execPath, [scriptPath], {
  stdio: 'inherit',
  env,
});

// Fail closed on pre-tool guard if child was killed by signal or failed to spawn
if (mode === 'pre-tool' && result.status !== 0) {
  process.exit(typeof result.status === 'number' ? result.status : 2);
}

process.exit(typeof result.status === 'number' ? result.status : 0);
