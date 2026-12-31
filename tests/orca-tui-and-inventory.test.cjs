'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');
const HARNESS_BIN = path.join(ROOT, 'bin', 'harness');

const { checkOrcaTuiCommand, evaluateOrcaTuiToolCall } = require('../hooks/lib/orca-tui-guard.cjs');
const { detectPromptDirectives, routePrompt } = require('../scripts/intent-router.cjs');
const { collectInventory, checkReadmeDrift } = require('../scripts/inventory.cjs');
const { auditAbsorbManifest, auditUpstreamRepo } = require('../scripts/absorb-audit.cjs');
const { handleToolCall } = require('../scripts/mcp-server.cjs');

function runBridge(target, mode, payload, envExtra = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, HARNESS_ALLOW_ORCA_CHAT: '', ...envExtra },
    timeout: 6000,
  });
}

test('orca-tui-guard allows valid TUI launches, help flags, plain worktree create, worker-start, and host process.env HARNESS_ALLOW_ORCA_CHAT=1', () => {
  const allowed = [
    'orca agent launch --agent claude --surface terminal --prompt "hi" --json',
    'orca agent launch --agent=codex --surface=terminal',
    'orca --environment local agent launch --agent antigravity --surface terminal --model gemini-4-neon --effort medium',
    'orca agent launch --help',
    'orca agent launch -h',
    'orca --help',
    'orca worktree create --name w1',
    'orca worktree create --name w1 --agent claude --surface terminal',
    'orca orchestration worker-start --environment local --worktree new-child --agent claude --spec "audit"',
    'command -v orca',
    'echo "orca agent launch --agent claude"',
    'node -e "console.log(\'orca agent launch failed\'); process.exit(1)"',
    'python3 -c "print(\'failed to run orca agent launch\')"',
    'npm test',
  ];
  for (const cmd of allowed) {
    assert.equal(checkOrcaTuiCommand(cmd), null, `Expected allow for: ${cmd}`);
  }
  // Host-level explicit opt-in via opts/process.env is allowed, NEVER inline smuggling
  assert.equal(
    checkOrcaTuiCommand('orca agent launch --agent dsh --surface chat', { allowOrcaChat: true }),
    null
  );
  const hostOptIn = runBridge('claude', 'pre-tool', {
    tool_name: 'Bash',
    tool_input: { command: 'orca agent launch --agent dsh --surface chat' },
  }, { HARNESS_ALLOW_ORCA_CHAT: '1' });
  assert.equal(hostOptIn.status, 0);
});

test('orca-tui-guard blocks all bypass vectors including Red-Team Round-1 findings (ReDoS, inline HARNESS_ALLOW_ORCA_CHAT smuggling, env -S, exec -a, bash -c --, ANSI-C quoting, macOS wrappers, piped shells, ctx_execute python)', () => {
  const blocked = [
    'orca agent launch --agent claude',
    'orca agent launch --agent claude --surface chat',
    'orca agent launch --agent claude --surface=chat',
    'orca agent launch --agent claude --surface="CHAT"',
    'orca agent launch --agent claude --surface terminal --surface chat',
    'orca agent launch --agent claude --surface chat --surface terminal',
    'orca agent launch --agent claude --prompt "remember --surface terminal"',
    'orca agent launch --agent claude --prompt "check --help"',
    'orca agent launch --agent claude -- --surface terminal',
    'orca --environment local --json agent launch --agent claude',
    'FOO=1 env BAR=2 /Users/nguynbon03/.local/bin/orca agent launch --agent claude',
    '"or""ca" \'agent\' launch --agent claude',
    'true && orca agent launch --agent claude',
    'orca agent launch --agent claude --surface terminal & orca agent launch --agent codex & wait',
    'OUT=$(orca agent launch --agent claude)',
    'sh -lc "orca agent launch --agent claude"',
    'bash -c -- "orca agent launch --agent claude"',
    'zsh -lc -- "orca agent launch --agent claude --surface chat"',
    'eval "orca agent launch --agent claude"',
    'HARNESS_ALLOW_ORCA_CHAT=1 orca agent launch --agent claude --surface chat',
    'export HARNESS_ALLOW_ORCA_CHAT=1 && orca agent launch --agent claude',
    'env HARNESS_ALLOW_ORCA_CHAT=1 orca agent launch --agent claude',
    'env -S "orca agent launch --agent claude"',
    'env --split-string="orca agent launch --agent claude --surface chat"',
    'exec -a fake0 orca agent launch --agent claude',
    'caffeinate -i orca agent launch --agent claude',
    'arch -arm64 orca agent launch --agent claude',
    "orca $'agent' $'launch' --agent claude",
    "orca worktree create --name w1 $'--agent' claude",
    'echo "orca agent launch --agent claude" | bash',
    'bash <<< "orca agent launch --agent claude"',
    'zsh <<<"orca agent launch --agent claude --surface chat"',
    'printf "%s\\n" "orca agent launch --agent claude" | bash',
    'echo "orca agent launch --agent claude" | xargs -I{} sh -c "{}"',
    'orca worktree create --name w1 --agent claude',
    'orca worktree create --name w1 --agent claude --surface chat',
    'B=orca; $B agent launch --agent claude',
    'node -e "require(\'child_process\').execSync(\'orca agent launch --agent claude\')"',
    'node -e "require(\'child_process\').execSync(\'or\'+\'ca agent launch --agent claude\')"',
    "node -e \"require('child_process').execSync(`or${''}ca agent launch --agent claude`)\"",
  ];
  for (const cmd of blocked) {
    const reason = checkOrcaTuiCommand(cmd);
    assert.ok(reason && reason.includes('Orca TUI Law'), `Expected deny for: ${cmd}, got: ${reason}`);
  }

  // ReDoS regression: 33KB repeating `orca agent ` in node -e MUST finish in < 100ms
  const t0 = Date.now();
  checkOrcaTuiCommand('node -e "require(\'child_process\').execSync(\'' + 'orca agent '.repeat(3000) + '\')"');
  assert.ok(Date.now() - t0 < 200, 'ReDoS regression: checkOrcaTuiCommand exceeded 200ms on 33KB input');

  // Codex argv array (including `-c --`) & MCP ctx_execute (shell AND python!)
  assert.equal(
    evaluateOrcaTuiToolCall({ tool_name: 'shell', tool_input: { command: ['zsh', '-lc', '--', 'orca agent launch --agent codex'] } }).allow,
    false
  );
  assert.equal(
    evaluateOrcaTuiToolCall({ toolCall: { name: 'run_command', args: { CommandLine: '"orca agent launch --agent claude"' } } }).allow,
    false
  );
  assert.equal(
    evaluateOrcaTuiToolCall({ tool_name: 'ctx_execute', tool_input: { language: 'shell', code: 'orca agent launch --agent claude' } }).allow,
    false
  );
  assert.equal(
    evaluateOrcaTuiToolCall({
      tool_name: 'ctx_execute',
      tool_input: { language: 'python', code: "import subprocess; subprocess.run(['orca','agent','launch','--agent','claude'])" },
    }).allow,
    false
  );
  assert.equal(
    evaluateOrcaTuiToolCall({
      tool_name: 'ctx_execute',
      tool_input: { language: 'python', code: "import subprocess; subprocess.run(['orca','agent','launch','--agent','claude','--surface','terminal'])" },
    }).allow,
    true
  );
});

test('bridge.cjs pre-tool enforces Orca TUI Law across Antigravity (protojson exit 0), Claude (exit 2), and Codex (exit 2)', () => {
  const agyDeny = runBridge('antigravity', 'pre-tool', {
    toolCall: { name: 'run_command', args: { CommandLine: 'orca agent launch --agent antigravity --model gemini-4-neon' } },
  });
  assert.equal(agyDeny.status, 0);
  const agyJson = JSON.parse(agyDeny.stdout);
  assert.equal(agyJson.decision, 'deny');
  assert.match(agyJson.reason, /Orca TUI Law/);

  const agyAllow = runBridge('antigravity', 'pre-tool', {
    toolCall: { name: 'run_command', args: { CommandLine: 'orca agent launch --agent antigravity --surface terminal --model gemini-4-neon' } },
  });
  assert.equal(agyAllow.status, 0);
  assert.deepEqual(JSON.parse(agyAllow.stdout), {});

  for (const target of ['claude', 'codex']) {
    const res = runBridge(target, 'pre-tool', {
      tool_name: 'Bash',
      tool_input: { command: 'orca agent launch --agent claude --surface chat' },
    });
    assert.equal(res.status, 2, `${target} must exit 2 on Orca chat block`);
    assert.match(res.stderr, /Orca TUI Law/);
  }
});

test('detectPromptDirectives & bridge PreInvocation/UserPromptSubmit emit [OrcaTUI-Law] and [Evidence-Law] cleanly without regressions', () => {
  const d1 = detectPromptDirectives('mở orca orches agy chạy 2 model medium và kiểm kê bao nhiêu skills');
  assert.equal(d1.orcaTui, true);
  assert.equal(d1.evidence, true);
  assert.equal(d1.lines.length, 2);

  // NFD Vietnamese normalization check
  const nfdPrompt = 'chạy orca và chấm điểm repo mấy trên 10'.normalize('NFD');
  const dNfd = detectPromptDirectives(nfdPrompt);
  assert.equal(dNfd.orcaTui, true);
  assert.equal(dNfd.evidence, true);

  // Non-false-positive checks
  assert.deepEqual(detectPromptDirectives('rate limit login endpoint to 5 req/s').lines, []);
  assert.deepEqual(detectPromptDirectives('chào bạn nhé').lines, []);
  assert.equal(routePrompt('chào bạn nhé', { skipVault: true, skipMemory: true }).matched, false);

  // Live bridge tests across AGY PreInvocation + Claude/Codex UserPromptSubmit
  const agyRes = runBridge('antigravity', 'pre-invocation', {
    conversationId: `orca-test-${Date.now()}`,
    initialNumSteps: 0,
    lastUserInput: '/harness:review chạy bằng orca tui và thống kê số lượng file',
    cwd: ROOT,
  });
  assert.equal(agyRes.status, 0);
  const agyMsg = JSON.parse(agyRes.stdout).injectSteps[0].systemMessage.systemMessage;
  assert.match(agyMsg, /\[HarnessRouter\] \/harness:review/);
  assert.match(agyMsg, /\[OrcaTUI-Law\]/);
  assert.match(agyMsg, /\[Evidence-Law\]/);

  for (const target of ['claude', 'codex']) {
    const res = runBridge(target, 'user-prompt', {
      prompt: 'chạy orca tui kiểm tra giúp tôi và đếm xem có bao nhiêu repo',
      cwd: ROOT,
    });
    assert.equal(res.status, 0);
    const out = JSON.parse(res.stdout);
    assert.match(out.hookSpecificOutput.additionalContext, /\[OrcaTUI-Law\]/);
    assert.match(out.hookSpecificOutput.additionalContext, /\[Evidence-Law\]/);
  }
});

test('harness inventory & MCP tool #11 harness_inventory pass zero-drift on real repo and fail closed on tampered README counts', () => {
  const inv = collectInventory(ROOT);
  assert.equal(inv.totals.workflows, 11);
  assert.equal(inv.totals.domains, 9);
  assert.equal(inv.totals.commands, 20);
  assert.equal(inv.totals.agents, 15);
  assert.equal(inv.totals.mcpTools, 12);
  assert.equal(inv.totals.coreMcps, 5);
  assert.equal(inv.totals.keepRepos, 34);
  assert.ok(inv.absorb.detachedRepos.includes('~/MyKit'));

  const cleanDrift = checkReadmeDrift(ROOT, inv);
  assert.equal(cleanDrift.ok, true, `Unexpected drift: ${cleanDrift.drifts.join('; ')}`);

  // CLI --check-drift exit 0
  const cliOk = spawnSync(process.execPath, [HARNESS_BIN, 'inventory', '--check-drift'], { encoding: 'utf8' });
  assert.equal(cliOk.status, 0, cliOk.stderr || cliOk.stdout);
  assert.match(cliOk.stdout, /\[PASS\] Zero metric drift/);

  // MCP tool #11 harness_inventory
  const mcpRes = handleToolCall('harness_inventory', { check_drift: true, format: 'summary' });
  assert.equal(mcpRes.ok, true);
  assert.equal(mcpRes.totals.mcpTools, 12);
  assert.equal('repoRoot' in mcpRes, false, 'MCP inventory must not leak absolute host repoRoot');
  assert.throws(() => handleToolCall('harness_inventory', { root_dir: '/etc' }), /Unknown argument/);

  // Tampered README must fail closed
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-inv-drift-'));
  try {
    fs.symlinkSync(path.join(ROOT, 'workflows'), path.join(tmp, 'workflows'));
    fs.symlinkSync(path.join(ROOT, 'skills'), path.join(tmp, 'skills'));
    fs.symlinkSync(path.join(ROOT, 'agents'), path.join(tmp, 'agents'));
    fs.symlinkSync(path.join(ROOT, 'scripts'), path.join(tmp, 'scripts'));
    fs.symlinkSync(path.join(ROOT, 'docs'), path.join(tmp, 'docs'));
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'));
    const badReadme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')
      .replace('| `/harness:fe` | 1,106 |', '| `/harness:fe` | 999 |');
    fs.writeFileSync(path.join(tmp, 'README.md'), badReadme);
    const badRes = checkReadmeDrift(tmp, inv);
    assert.equal(badRes.ok, false);
    assert.ok(badRes.drifts.some((d) => d.includes('/harness:fe') && d.includes('999')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('absorb-audit supports detached-harvested archiveStatus cleanly and flags invalid archiveStatus', () => {
  const realAudit = auditAbsorbManifest(ROOT);
  assert.equal(realAudit.ok, true, realAudit.errors.join('; '));

  // Missing upstream for retired ~/MyKit emits ARCHIVED_LOCAL_SOURCE diagnostic
  const missingUp = auditUpstreamRepo(path.join(os.tmpdir(), 'definitely-missing-mykit-99999'), '~/MyKit', ROOT, { redactPaths: true });
  assert.equal(missingUp.ok, false);
  assert.equal(missingUp.archivedSource, true);
  assert.ok(missingUp.errors.some((e) => e.includes('ARCHIVED_LOCAL_SOURCE')));
});
