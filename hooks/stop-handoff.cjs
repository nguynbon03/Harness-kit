#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { resolveStateDir } = require('../scripts/pack-manager.cjs');
const { saveHandoff, writeFileAtomic } = require('../scripts/memory-engine.cjs');

function readPayloadCwd() {
  if (process.stdin.isTTY) return process.cwd();
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    if (!raw) return process.cwd();
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed.cwd === 'string' && parsed.cwd) ? parsed.cwd : process.cwd();
  } catch {
    return process.cwd();
  }
}

function main() {
  const event = process.env.HARNESS_HOOK_EVENT || 'Stop';
  const cwd = readPayloadCwd();

  // Persist cross-harness handoff snapshot on every Stop and PreCompact automatically
  saveHandoff({ cwd, event });

  if (event === 'PreCompact') {
    const stateDir = resolveStateDir();
    const snapPath = path.join(stateDir, 'last-compact.json');
    writeFileAtomic(snapPath, JSON.stringify({
      ts: new Date().toISOString(),
      cwd: path.resolve(cwd),
    }, null, 2) + '\n', 0o600);
  }
}

try {
  main();
} catch {
  // Never trap Stop/PreCompact in a failure loop
}
process.exit(0);
