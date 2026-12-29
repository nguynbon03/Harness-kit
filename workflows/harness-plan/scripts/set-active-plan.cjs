#!/usr/bin/env node
/**
 * Update Harness Kit session state with the active plan path (locked atomic RMW).
 *
 * Usage: node workflows/harness-plan/scripts/set-active-plan.cjs <plan-path>
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { withMemoryLock } = require('../../../scripts/memory-engine.cjs');

const arg = process.argv[2];
if (!arg || arg === '-h' || arg === '--help') {
  console.log('Usage: node workflows/harness-plan/scripts/set-active-plan.cjs <plan-path>');
  console.log('Example: node workflows/harness-plan/scripts/set-active-plan.cjs docs/plans/2026-feature/plan.md');
  process.exit(arg ? 0 : 1);
}

const absolutePlan = path.resolve(arg);
const stateDir = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit', 'state');
fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });

const stateFile = path.join(stateDir, 'active-plan.json');

withMemoryLock(stateDir, () => {
  let current = {};
  try {
    if (fs.existsSync(stateFile)) {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        current = parsed;
      }
    }
  } catch {
    current = {};
  }

  const next = {
    ...current,
    activePlan: absolutePlan,
    cwd: process.cwd(),
    sessionId: process.env.CK_SESSION_ID || process.env.HARNESS_SESSION_ID || 'default',
    updatedAt: new Date().toISOString(),
  };

  const tmp = `${stateFile}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, stateFile);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    console.error(`Failed to update active plan state: ${err.message}`);
    process.exit(1);
  }
});

console.log(`Active plan set to: ${absolutePlan}`);
