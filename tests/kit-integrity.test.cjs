'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { verifyKit } = require('../scripts/verify-kit.cjs');

test('Harness Kit integrity passes (skills, workflows, agents, CORE.md)', () => {
  const res = verifyKit();
  assert.equal(res.ok, true, `Kit verification errors: ${res.errors.join('; ')}`);
  assert.equal(res.agentCount, 6);
  // 9 workflows + 12 core skills + 6 pack skills = 27
  assert.equal(res.skillCount, 27);
});

test('SessionStart hook injects Auto-Pipeline bootstrap without error', () => {
  const hookBin = path.resolve(__dirname, '../hooks/session-start.cjs');
  const res = spawnSync(process.execPath, [hookBin], { encoding: 'utf8' });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /Auto-Pipeline Active/);
  assert.match(res.stdout, /\/spec/);
});
