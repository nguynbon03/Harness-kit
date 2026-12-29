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
  assert.equal(res.agents, 15);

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

test('Doctor validates Antigravity hooks.json and broken dot-symlinks; mcp-sync reconciles serena --context, Codex [features], and AGY-App config', () => {
  const { checkAntigravityPluginHooks, countValidEntries } = require('../scripts/doctor.cjs');
  const { mergeJsonMcpFile, mergeCodexTomlMcp, hasCodexFeaturesHooksEnabled, auditCoreMcps } = require('../scripts/mcp-sync.cjs');

  // 1. Doctor hooks.json validator catches missing bridge wiring and missing matcher on grouped events
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-doc-mcp-'));
  const badHooks = path.join(tmpDir, 'hooks.json');
  fs.writeFileSync(badHooks, JSON.stringify({
    'harness-session-start': { SessionStart: [{ type: 'command', command: 'node "./hooks/session-start.cjs"' }] },
    'harness-pre-tool-guard': { PreToolUse: [{ hooks: [{ type: 'command', command: 'node "./hooks/bridge.cjs" antigravity pre-tool' }] }] },
  }));
  const badCheck = checkAntigravityPluginHooks(badHooks, tmpDir);
  assert.equal(badCheck.ok, false);
  assert.match(badCheck.detail, /matcher|bridge\.cjs/);

  // 2. countValidEntries flags broken .venv dot-symlink while ignoring regular .DS_Store
  const skDir = path.join(tmpDir, 'skills');
  fs.mkdirSync(skDir, { recursive: true });
  fs.writeFileSync(path.join(skDir, '.DS_Store'), '');
  fs.symlinkSync('/nonexistent/venv/path', path.join(skDir, '.venv'));
  assert.equal(countValidEntries(skDir).broken, 1);

  // 3. Codex TOML [features] handles commented hooks = true, replaces hooks = false, and reconciles context_mode & serena
  const tomlPath = path.join(tmpDir, 'config.toml');
  fs.writeFileSync(tomlPath, [
    '# hooks = true',
    '[mcp_servers.graphify]',
    'command = "/bin/echo"',
    'args = []',
    '[mcp_servers.serena]',
    'command = "/bin/echo"',
    'args = ["start-mcp-server", "--context=antigravity"]',
    '[mcp_servers.context_mode]',
    'command = "/Users/demo/.local/bin/context-mode"',
    'args = []',
    '[features]',
    'hooks = false',
  ].join('\n') + '\n');
  assert.equal(hasCodexFeaturesHooksEnabled(fs.readFileSync(tomlPath, 'utf8')), false);
  const tomlRes = mergeCodexTomlMcp(tomlPath, { stateDir: tmpDir }, false);
  assert.equal(tomlRes.updated, true);
  const updatedToml = fs.readFileSync(tomlPath, 'utf8');
  assert.equal(hasCodexFeaturesHooksEnabled(updatedToml), true);
  assert.equal((updatedToml.match(/^hooks\s*=/gm) || []).length, 1, 'Must not insert duplicate hooks key');
  assert.match(updatedToml, /--context=codex/);

  // 4. mergeJsonMcpFile reconciles wrong serena --context in ~/.claude.json
  const claudeJson = path.join(tmpDir, '.claude.json');
  fs.writeFileSync(claudeJson, JSON.stringify({
    mcpServers: {
      serena: { command: '/usr/bin/env', args: ['start-mcp-server', '--context=antigravity'] },
    },
  }));
  const claudeRes = mergeJsonMcpFile(claudeJson, 'claude', { stateDir: tmpDir }, false);
  const claudeCfg = JSON.parse(fs.readFileSync(claudeJson, 'utf8'));
  assert.equal(claudeRes.updated, true);
  assert.ok(claudeCfg.mcpServers.serena.args.includes('--context=claude-code'));

  // 5. auditCoreMcps catches broken serena --context in ~/.gemini/antigravity/mcp_config.json & Codex config.toml, and Codex PostToolUse accepts exec_command
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-mcp-audit-'));
  installAll({ home: fakeHome });
  const codexHooksCfg = JSON.parse(fs.readFileSync(path.join(fakeHome, '.codex', 'hooks.json'), 'utf8'));
  assert.equal(codexHooksCfg.hooks.PostToolUse[0].matcher, '*', 'Codex PostToolUse matcher must allow exec_command/shell/Bash');
  const agyAppPath = path.join(fakeHome, '.gemini', 'antigravity', 'mcp_config.json');
  fs.mkdirSync(path.dirname(agyAppPath), { recursive: true });
  fs.writeFileSync(agyAppPath, JSON.stringify({
    mcpServers: {
      serena: { command: '/nonexistent/serena', args: ['--context=claude-code'] },
    },
  }));
  const mcpAudit = auditCoreMcps({ home: fakeHome });
  assert.equal(mcpAudit.ok, false);
  assert.match(mcpAudit.detail, /AGY-App/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.rmSync(fakeHome, { recursive: true, force: true });
});

test('Installer auto-enables HarnessKit in AGY config.json, sweeps legacy MyKit plugins/symlinks/bridges, and migrates humanizer-tieng-viet', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-legacy-sweep-'));
  const agyCfgDir = path.join(fakeHome, '.gemini', 'config');
  const agyLegacySkills = path.join(fakeHome, '.gemini', 'antigravity', 'skills');
  const sharedAgents = path.join(fakeHome, '.agents');
  const claudeHooks = path.join(fakeHome, '.claude', 'hooks');
  const codexHooks = path.join(fakeHome, '.codex', 'hooks');

  fs.mkdirSync(path.join(agyCfgDir, 'skills'), { recursive: true });
  fs.mkdirSync(agyLegacySkills, { recursive: true });
  fs.mkdirSync(path.join(sharedAgents, 'skills'), { recursive: true });
  fs.mkdirSync(claudeHooks, { recursive: true });
  fs.mkdirSync(codexHooks, { recursive: true });

  // Seed legacy MyKit plugin entry, symlinks, and bridge hooks
  fs.writeFileSync(path.join(agyCfgDir, 'config.json'), JSON.stringify({
    plugins: { MyKit: { enabled: true }, swarm: { enabled: true } },
  }, null, 2));
  fs.symlinkSync('/tmp/scratch/MyKit/templates/user-skills/humanizer-tieng-viet', path.join(agyCfgDir, 'skills', 'humanizer-tieng-viet'));
  fs.symlinkSync('/tmp/scratch/MyKit/templates/user-skills/humanizer-tieng-viet', path.join(sharedAgents, 'skills', 'humanizer-tieng-viet'));
  fs.symlinkSync('/tmp/scratch/MyKit/workflows/mykit-plan', path.join(agyLegacySkills, 'mykit-plan'));
  fs.symlinkSync('/nonexistent/.venv', path.join(agyLegacySkills, '.venv'));
  fs.symlinkSync('/tmp/scratch/MyKit/rules/AGENTS.md', path.join(sharedAgents, 'AGENTS.md'));
  fs.symlinkSync('/tmp/scratch/MyKit/hooks/claude-bridge.cjs', path.join(claudeHooks, 'mykit-claude-bridge.cjs'));
  fs.symlinkSync('/tmp/scratch/MyKit/hooks/claude-bridge.cjs', path.join(codexHooks, 'mykit-codex-bridge.cjs'));

  installAll({ home: fakeHome });

  const updatedCfg = JSON.parse(fs.readFileSync(path.join(agyCfgDir, 'config.json'), 'utf8'));
  assert.equal(updatedCfg.plugins.HarnessKit.enabled, true);
  assert.equal(Object.hasOwn(updatedCfg.plugins, 'MyKit'), false);
  assert.equal(updatedCfg.plugins.swarm.enabled, true);

  assert.match(fs.readlinkSync(path.join(agyCfgDir, 'skills', 'humanizer-tieng-viet')), /harness-growth\/references\/humanizer-tieng-viet$/);
  assert.match(fs.readlinkSync(path.join(sharedAgents, 'skills', 'humanizer-tieng-viet')), /harness-growth\/references\/humanizer-tieng-viet$/);
  assert.match(fs.readlinkSync(path.join(sharedAgents, 'AGENTS.md')), /rules\/CORE\.md$/);
  assert.throws(() => fs.lstatSync(path.join(agyLegacySkills, 'mykit-plan')));
  assert.throws(() => fs.lstatSync(path.join(agyLegacySkills, '.venv')));
  assert.throws(() => fs.lstatSync(path.join(claudeHooks, 'mykit-claude-bridge.cjs')));
  assert.throws(() => fs.lstatSync(path.join(codexHooks, 'mykit-codex-bridge.cjs')));

  fs.rmSync(fakeHome, { recursive: true, force: true });
});
