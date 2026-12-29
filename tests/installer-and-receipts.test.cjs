'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { recordReceipt, verifyReceipt } = require('../hooks/lib/receipts.cjs');
const { installAll } = require('../scripts/installer.cjs');
const { runDoctor } = require('../scripts/doctor.cjs');

test('HMAC receipts verify valid entries and reject tampered entries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-receipts-'));
  const keyPath = path.join(tmpDir, '.hmac-key');
  const receiptsPath = path.join(tmpDir, 'receipts.jsonl');

  const entry = recordReceipt(
    { cwd: '/tmp/proj', command: 'npm test', exitCode: 0 },
    { keyPath, receiptsPath }
  );
  assert.equal(verifyReceipt(entry, { keyPath }), true);
  assert.equal(verifyReceipt({ ...entry, exitCode: 1 }, { keyPath }), false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Installer fixes broken ~/.claude/agents symlink and passes doctor in isolated HOME', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-home-'));
  // Simulate pre-existing broken symlink bug from legacy MyKit install
  const agyAgents = path.join(fakeHome, '.gemini', 'antigravity', 'agents');
  fs.mkdirSync(agyAgents, { recursive: true });
  fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
  fs.symlinkSync(agyAgents, path.join(fakeHome, '.claude', 'agents'));

  const res = installAll({ home: fakeHome });
  assert.equal(res.workflows, 8);
  assert.equal(res.coreSkills, 7);
  assert.equal(res.agents, 6);

  // Confirm ~/.claude/agents is now a real directory with native Claude agents
  const claudeAgentsStat = fs.lstatSync(path.join(fakeHome, '.claude', 'agents'));
  assert.equal(claudeAgentsStat.isSymbolicLink(), false);
  assert.equal(claudeAgentsStat.isDirectory(), true);

  const doctor = runDoctor({ home: fakeHome });
  assert.equal(
    doctor.ok,
    true,
    `Doctor failed: ${doctor.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`).join(' | ')}`
  );

  fs.rmSync(fakeHome, { recursive: true, force: true });
});
