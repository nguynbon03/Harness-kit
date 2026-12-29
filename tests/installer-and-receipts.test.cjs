'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isVerificationCommand, recordReceipt, verifyReceipt } = require('../hooks/lib/receipts.cjs');
const { installAll, resolveStableNodeBin } = require('../scripts/installer.cjs');
const { runDoctor, extractNodeBinFromCommand } = require('../scripts/doctor.cjs');
const { setDomainEnabled } = require('../scripts/pack-manager.cjs');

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

test('Installer fixes broken ~/.claude/agents symlink, sweeps dangling & regular .bak trash, preserves custom Codex agent & disable-model-invocation, resolves 100+ Claude links, is idempotent, and passes doctor', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-home-'));
  const agyAgents = path.join(fakeHome, '.gemini', 'antigravity', 'agents');
  fs.mkdirSync(agyAgents, { recursive: true });
  fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
  fs.symlinkSync(agyAgents, path.join(fakeHome, '.claude', 'agents'));

  // Custom user Codex agent must NOT be wiped; regular AND dangling symlink .bak-harness-* trash MUST be swept
  const codexAgentsDir = path.join(fakeHome, '.codex', 'agents');
  fs.mkdirSync(codexAgentsDir, { recursive: true });
  fs.writeFileSync(path.join(codexAgentsDir, 'my-custom.toml'), 'name = "my-custom"\n');
  fs.writeFileSync(path.join(codexAgentsDir, 'planner.toml.bak-harness-2026-01-01'), 'stale backup\n');
  fs.symlinkSync('/nonexistent/target/old-agent.toml', path.join(codexAgentsDir, 'dangling.toml.bak-harness-2026-01-01'));

  const res = installAll({ home: fakeHome });
  assert.equal(res.workflows, 11);
  assert.equal(res.domains, 9);
  assert.equal(res.coreSkills, 14);
  assert.equal(res.agents, 14);

  // Regular AND dangling symlink .bak trash swept cleanly out of live agents dir
  assert.equal(fs.existsSync(path.join(codexAgentsDir, 'planner.toml.bak-harness-2026-01-01')), false);
  assert.throws(() => fs.lstatSync(path.join(codexAgentsDir, 'dangling.toml.bak-harness-2026-01-01')));
  assert.equal(fs.existsSync(path.join(codexAgentsDir, 'my-custom.toml')), true);

  // Verify disable-model-invocation: true is preserved for user-only workflows (e.g. init, ship) across Claude & Codex
  assert.match(
    fs.readFileSync(path.join(fakeHome, '.claude', 'commands', 'harness', 'ship.md'), 'utf8'),
    /^disable-model-invocation: true$/m
  );
  assert.match(
    fs.readFileSync(path.join(fakeHome, '.codex', 'skills', 'harness-ship', 'SKILL.md'), 'utf8'),
    /^disable-model-invocation: true$/m
  );

  // Verify ALL embedded absolute links in ~/.claude/commands/harness/*.md resolve on disk
  const cmdDir = path.join(fakeHome, '.claude', 'commands', 'harness');
  let linkCount = 0;
  for (const f of fs.readdirSync(cmdDir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(cmdDir, f), 'utf8');
    for (const m of raw.matchAll(/\]\((\/[^)]+)\)/g)) {
      linkCount++;
      assert.equal(fs.existsSync(m[1]), true, `Broken absolute link in ${f}: ${m[1]}`);
    }
  }
  assert.ok(linkCount >= 100, `Expected >= 100 resolved Claude links, got ${linkCount}`);

  // Run twice to verify idempotency (no duplicate hooks)
  installAll({ home: fakeHome });
  const claudeSettings = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude', 'settings.json'), 'utf8'));
  assert.equal(claudeSettings.hooks.PreToolUse.length, 1);

  const doctor = runDoctor({ home: fakeHome });
  assert.equal(
    doctor.ok,
    true,
    `Doctor failed: ${doctor.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`).join(' | ')}`
  );

  // Verify disabling a domain removes it across AGY, Claude, and Codex, and re-enabling restores it
  setDomainEnabled('mmo', false, { home: fakeHome });
  const disabledRes = installAll({ home: fakeHome });
  assert.equal(disabledRes.domains, 8);
  assert.equal(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'skills', 'harness-mmo')), false);
  assert.equal(fs.existsSync(path.join(fakeHome, '.claude', 'commands', 'harness', 'mmo.md')), false);
  assert.equal(fs.existsSync(path.join(fakeHome, '.codex', 'skills', 'harness-mmo', 'SKILL.md')), false);

  setDomainEnabled('mmo', true, { home: fakeHome });
  const restoredRes = installAll({ home: fakeHome });
  assert.equal(restoredRes.domains, 9);
  assert.equal(fs.existsSync(path.join(fakeHome, '.claude', 'commands', 'harness', 'mmo.md')), true);

  fs.rmSync(fakeHome, { recursive: true, force: true });
});

test('Doctor detects missing/non-executable Node binary and parses shellQuote apostrophes accurately', () => {
  assert.equal(
    extractNodeBinFromCommand(`'/Users/o'\\''malley/bin/node' '/path/bridge.cjs' claude pre-tool`),
    "/Users/o'malley/bin/node"
  );

  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-deadnode-'));
  installAll({ home: fakeHome });
  const settingsPath = path.join(fakeHome, '.claude', 'settings.json');
  const nodeBin = resolveStableNodeBin();
  const raw = fs.readFileSync(settingsPath, 'utf8').split(nodeBin).join('/nonexistent/dead/node');
  fs.writeFileSync(settingsPath, raw, 'utf8');

  const doctor = runDoctor({ home: fakeHome });
  const claudeHookCheck = doctor.checks.find((c) => c.name === 'Claude Code Hooks');
  assert.equal(claudeHookCheck.ok, false);
  assert.match(claudeHookCheck.detail, /missing or non-executable node binary/);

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
