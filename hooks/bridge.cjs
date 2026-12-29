#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const HOOK_MAP = {
  'session-start': 'session-start.cjs',
  'pre-tool': 'pre-tool-guard.cjs',
  'post-tool': 'post-tool-receipt.cjs',
  'pre-compact': 'stop-handoff.cjs',
  'stop': 'stop-handoff.cjs',
};

const target = process.argv[2] || 'claude';
const mode = process.argv[3] || '';
const scriptName = HOOK_MAP[mode];

if (!scriptName) {
  process.exit(0);
}

const scriptPath = path.join(__dirname, scriptName);
const env = {
  ...process.env,
  HARNESS_BRIDGE_TARGET: target,
  HARNESS_HOOK_EVENT: mode === 'pre-compact' ? 'PreCompact' : mode,
};

const result = spawnSync(process.execPath, [scriptPath], {
  stdio: 'inherit',
  env,
});

process.exit(typeof result.status === 'number' ? result.status : 0);
