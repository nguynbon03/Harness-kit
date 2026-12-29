'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isVerificationCommand, recordReceipt, verifyReceipt } = require('../hooks/lib/receipts.cjs');
const { installAll } = require('../scripts/installer.cjs');
const { runDoctor } = require('../scripts/doctor.cjs');

test('HMAC receipts verify valid entries, reject tampered entries, and reject echo-forged commands', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-receipts-'));
  const keyPath = path.join(tmpDir, '.hmac-key');
  const receiptsPath = path.join(tmpDir, 'receipts.jsonl');

  assert.equal(isVerificationCommand('npm test'), true);
  assert.equal(isVerificationCommand('rtk npm test'), true);
  assert.equal(isVerificationCommand('echo "npm test"'), false);

  const entry = recordReceipt(
    { cwd: '/tmp/proj', command: 'npm test', exitCode: 0 },
    { keyPath, receiptsPath }
  );
  assert.equal(verifyReceipt(entry, { keyPath }), true);
  assert.equal(verifyReceipt({ ...entry, exitCode: 1 }, { keyPath }), false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Installer fixes broken ~/.claude/agents symlink, preserves custom Codex agent, is idempotent, and passes doctor', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-home-'));
  const agyAgents = path.join(fakeHome, '.gemini', 'antigravity', 'agents');
  fs.mkdirSync(agyAgents, { recursive: true });
  fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
  fs.symlinkSync(agyAgents, path.join(fakeHome, '.claude', 'agents'));

  // Custom user Codex agent must NOT be wiped
  const codexAgentsDir = path.join(fakeHome, '.codex', 'agents');
  fs.mkdirSync(codexAgentsDir, { recursive: true });
  fs.writeFileSync(path.join(codexAgentsDir, 'my-custom.toml'), 'name = "my-custom"\n');

  const res = installAll({ home: fakeHome });
  assert.equal(res.workflows, 11);
  assert.equal(res.domains, 9);
  assert.equal(res.coreSkills, 14);
  assert.equal(res.agents, 14);

  // Verify Claude /harness:* native commands and Codex harness-* spec-compliant skills exist
  assert.equal(fs.existsSync(path.join(fakeHome, '.claude', 'commands', 'harness', 'init.md')), true);
  assert.equal(fs.existsSync(path.join(fakeHome, '.claude', 'commands', 'harness', 'fe.md')), true);
  assert.equal(fs.existsSync(path.join(fakeHome, '.codex', 'skills', 'harness-fe', 'SKILL.md')), true);
  assert.match(
    fs.readFileSync(path.join(fakeHome, '.codex', 'skills', 'harness-fe', 'SKILL.md'), 'utf8'),
    /^name: harness-fe$/m
  );

  // Run twice to verify idempotency (no duplicate hooks)
  installAll({ home: fakeHome });
  const claudeSettings = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude', 'settings.json'), 'utf8'));
  assert.equal(claudeSettings.hooks.PreToolUse.length, 1);

  // Custom user agent still exists
  assert.equal(fs.existsSync(path.join(codexAgentsDir, 'my-custom.toml')), true);

  // ~/.claude/agents is now a real directory with native Claude agents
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

test('Installer fails fast on malformed settings.json without mutating directories', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-badjson-'));
  fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(fakeHome, '.claude', 'settings.json'), '{broken json');

  assert.throws(() => installAll({ home: fakeHome }));
  assert.equal(fs.existsSync(path.join(fakeHome, '.local', 'bin', 'harness')), false);

  fs.rmSync(fakeHome, { recursive: true, force: true });
});
