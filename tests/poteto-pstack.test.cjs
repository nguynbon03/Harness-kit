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
const HYGIENE_GATE = path.join(ROOT, 'skills', 'core', 'verification-gate', 'scripts', 'pstack-hygiene-gate.mjs');
const { evaluatePotetoGuards, isPureSleepCommand } = require('../hooks/lib/poteto-guards.cjs');
const { runAllowlistedScript } = require('../scripts/gate-runner.cjs');
const { buildActivationGraph } = require('../scripts/activation-graph.cjs');
const { detectPromptDirectives } = require('../scripts/intent-router.cjs');
const { recordLesson, recordExperience } = require('../scripts/memory-engine.cjs');
const { runDailyImprove } = require('../scripts/daily-improve.cjs');

function runBridge(target, mode, payload, envExtra = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
    timeout: 8000,
  });
}

test('poteto-guards blocks bare shell sleep polling & all red-team bypasses without false positives or ReDoS', () => {
  const blocked = [
    'sleep 10',
    '/bin/sleep 30',
    'env sleep 5',
    'command sleep 15',
    'nohup sleep 20',
    'sleep 5 && sleep 5',
    'sleep 2; sleep 3',
    'sleep 10 2>&1',
    'sleep 10 >/dev/null 2>&1',
    'sleep 10 &>/dev/null',
    '2>/dev/null sleep 10',
    '(sleep 30)',
    '{ sleep 30; }',
    '! sleep 30',
    '$(sleep 30)',
    '`sleep 30`',
    ': <(sleep 30)',
    'bash -c "sleep 20"',
    'sh -lc "sleep 10"',
    'fish -c "sleep 10"',
    'bash <<< "sleep 10"',
    'echo "sleep 10" | sh',
    'eval "sleep 30"',
    'timeout 60 sleep 30',
    'nice -n 5 sleep 30',
    'stdbuf -o0 sleep 30',
    'caffeinate sleep 30',
    'sudo sleep 30',
    'exec -a foo sleep 10',
    "$'sleep' 10",
    "$'\\x73leep' 10",
    '$"sleep" 10',
    'sl\\\neep 30',
    'HARNESS_ALLOW_SHELL_SLEEP=1 sleep 10',
    'env HARNESS_ALLOW_SHELL_SLEEP=1 sleep 10',
    'env -iS "sleep 10"',
    'env --split-string="sleep 10"',
    'env -S "FOO=1" sleep 10',
    'env -iu VAR sleep 10',
    'env -iC /tmp sleep 10',
    'env -S "-i" sleep 10',
    '(sleep 10) 2>/dev/null',
    '{ sleep 10; } >/dev/null',
    'eval -- "sleep 10"',
    'printf "%s\\n" "sleep 10" | sh',
    'sleep ${N}s',
  ];
  for (const cmd of blocked) {
    assert.equal(isPureSleepCommand(cmd), true, `Expected pure sleep block: ${JSON.stringify(cmd)}`);
    const v = evaluatePotetoGuards({ tool_name: 'Bash', tool_input: { command: cmd } });
    assert.equal(v.allow, false, `Expected evaluatePotetoGuards deny: ${JSON.stringify(cmd)}`);
    assert.equal(v.rule, 'poteto-block-sleep');
  }

  // Argv array forms (including quoted args & batch commands array)
  assert.equal(
    evaluatePotetoGuards({ tool_name: 'Bash', tool_input: { command: ['bash', '-c', 'FOO=1 sleep 10'] } }).allow,
    false
  );
  assert.equal(
    evaluatePotetoGuards({ tool_name: 'Bash', tool_input: { commands: [{ command: ['sleep', '10'] }] } }).allow,
    false
  );

  // Legitimate commands MUST NOT false-positive
  const allowed = [
    'npm test',
    'npm test & sleep 1',
    'echo "sleep 10"',
    'git commit -m "avoid sleep 30 polling"',
    'rg "sleep 10" hooks/',
    'command -v sleep',
    'command -V sleep',
    'exec -a sleep true',
    'bash deploy.sh -c "sleep 10"',
    'sh cli.sh -c sleep',
    'bash -C script.sh',
    'sleep --help',
    'sleep --version',
    'curl -fsS http://localhost:3000/health || (sleep 1 && curl -fsS http://localhost:3000/health)',
  ];
  for (const cmd of allowed) {
    assert.equal(isPureSleepCommand(cmd), false, `Expected allow: ${JSON.stringify(cmd)}`);
    const v = evaluatePotetoGuards({ tool_name: 'Bash', tool_input: { command: cmd } });
    assert.equal(v.allow, true, `Expected evaluatePotetoGuards allow: ${JSON.stringify(cmd)}`);
  }

  // Linear-time ReDoS immunity check on long -cccc...! and command -vvvv...! flags
  const t0 = Date.now();
  assert.equal(isPureSleepCommand('bash -' + 'c'.repeat(50000) + '! x'), false);
  assert.equal(isPureSleepCommand('command -' + 'v'.repeat(50000) + '! sleep 10'), true);
  assert.ok(Date.now() - t0 < 200, 'ReDoS guard took too long');

  // Non-shell tool is always allowed
  assert.equal(
    evaluatePotetoGuards({ tool_name: 'Read', tool_input: { file_path: 'sleep 10' } }).allow,
    true
  );

  // Bridge enforcement across Antigravity (exit 0 + protojson deny) and Claude (exit 2)
  const agy = runBridge('antigravity', 'pre-tool', {
    toolCall: { name: 'run_command', args: { CommandLine: 'sleep 30 2>&1' } },
  });
  assert.equal(agy.status, 0);
  const agyJson = JSON.parse(agy.stdout);
  assert.equal(agyJson.decision, 'deny');
  assert.match(agyJson.reason, /sleep/i);

  const claude = runBridge('claude', 'pre-tool', {
    tool_name: 'Bash',
    tool_input: { command: '(sleep 30)' },
  });
  assert.equal(claude.status, 2);
  assert.match(claude.stderr, /sleep/i);

  // Explicit HARNESS_BRIDGE_TARGET=claude stays exit-2 even if payload contains toolCall key
  const claudeTarget = runBridge('claude', 'pre-tool', {
    tool_name: 'Bash',
    tool_input: { command: 'sleep 30' },
    toolCall: { name: 'run_command', args: { CommandLine: 'sleep 30' } },
  });
  assert.equal(claudeTarget.status, 2);

  // Host process.env HARNESS_ALLOW_SHELL_SLEEP=1 allows explicitly
  const override = runBridge('claude', 'pre-tool', {
    tool_name: 'Bash',
    tool_input: { command: 'sleep 5' },
  }, { HARNESS_ALLOW_SHELL_SLEEP: '1' });
  assert.equal(override.status, 0);
});

test('pstack-hygiene-gate is language-aware, string-literal-safe, symlink-contained & strict-clean on harness-kit', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-pstack-hygiene-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-pstack-outside-'));
  try {
    // External dir with bloated rules file that MUST NOT be leaked through symlinked .cursor
    fs.mkdirSync(path.join(outside, 'rules'), { recursive: true });
    fs.writeFileSync(path.join(outside, 'rules', 'secret.mdc'), 'secret line\n'.repeat(2000));
    fs.symlinkSync(outside, path.join(tmp, '.cursor'));

    // Clean fixture: justified suppressions, owned TODOs, string literals containing comment-like text, JS private #TODO
    fs.writeFileSync(path.join(tmp, 'clean.js'), [
      '// eslint-disable-next-line no-console -- CLI reporter intentionally prints status',
      'console.log("// @ts-ignore");',
      'const sample = "// TODO fix later";',
      'class Box { #TODO = 1; }',
      '// TODO(alice): remove shim once v2 lands #142',
      'export const x = 1;',
    ].join('\n'));
    fs.writeFileSync(path.join(tmp, 'clean.py'), [
      'x = 10 // 3  # floor division is not a JS comment',
      'val = 1  # type: ignore[misc]  # legacy third-party stub',
      '# TODO(bob): migrate parser https://github.com/org/repo/issues/9',
    ].join('\n'));
    fs.writeFileSync(path.join(tmp, 'AGENTS.md'), '# Short rules\nKeep changes minimal.\n');

    const cleanRes = spawnSync(process.execPath, [HYGIENE_GATE, tmp, '--json', '--strict'], { encoding: 'utf8' });
    assert.equal(cleanRes.status, 0, cleanRes.stderr || cleanRes.stdout);
    const cleanJson = JSON.parse(cleanRes.stdout);
    assert.equal(cleanJson.totalFindings, 0);
    assert.equal(cleanJson.scannedProseFiles, 1, 'Symlinked .cursor/rules MUST NOT be traversed');

    // Dirty fixture: unjustified suppressions (incl. block comment trailing code, empty --, UTF-8 non-ticket), orphan TODOs, prose bloat
    fs.writeFileSync(path.join(tmp, 'dirty.ts'), [
      '// @ts-ignore',
      'const a: any = 1;',
      '// @ts-ignore --',
      '/* eslint-disable no-console */ i--;',
      '/* @ts-ignore */ const u = "https://example.com";',
      '// TODO: fix UTF-8 encoding',
      '// TODO(   ) whitespace owner',
      '// HACK temporary workaround',
    ].join('\n'));
    fs.writeFileSync(path.join(tmp, 'AGENTS.md'), 'rule line\n'.repeat(2000));

    const strictRes = spawnSync(process.execPath, [HYGIENE_GATE, tmp, '--json', '--strict'], { encoding: 'utf8' });
    assert.equal(strictRes.status, 1);
    const dirtyJson = JSON.parse(strictRes.stdout);
    assert.equal(dirtyJson.byRule.SUPPRESSION_NO_REASON, 4);
    assert.equal(dirtyJson.byRule.ORPHAN_TODO_WORKAROUND, 3);
    assert.equal(dirtyJson.byRule.AGENT_PROSE_BLOAT, 1);

    // Rejects broad home/root & sensitive target directories directly
    assert.equal(spawnSync(process.execPath, [HYGIENE_GATE, os.homedir()], { encoding: 'utf8' }).status, 2);
    assert.equal(spawnSync(process.execPath, [HYGIENE_GATE, '/'], { encoding: 'utf8' }).status, 2);
    assert.equal(spawnSync(process.execPath, [HYGIENE_GATE, '--bogus'], { encoding: 'utf8' }).status, 2);

    // Passes on real harness-kit repo via runAllowlistedScript with explicit positional dir AND 5-arg combo
    const viaDefault = runAllowlistedScript('pstack-hygiene-gate', ['--json'], { cwd: ROOT });
    assert.equal(viaDefault.exitCode, 0, viaDefault.output);
    const viaSubdir = runAllowlistedScript('pstack-hygiene-gate', ['hooks', '--json', '--strict', '--max-prose-bytes', '8192'], { cwd: ROOT });
    assert.equal(viaSubdir.exitCode, 0, viaSubdir.output);
    const viaSelfTests = runAllowlistedScript('pstack-hygiene-gate', ['tests', '--json', '--strict'], { cwd: ROOT });
    assert.equal(viaSelfTests.exitCode, 0, `False positive on tests/: ${viaSelfTests.output}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('Read-only allowlist rejects write/network scripts, log.sh neutralizes CSV formulas, and activation-graph binds all roles', () => {
  // Write/network scripts MUST NOT be in read-only ALLOWLISTED_SCRIPTS
  assert.throws(() => runAllowlistedScript('brainmaxxing-extract', ['--help'], { cwd: ROOT }), /not in the allowlist/i);
  assert.throws(() => runAllowlistedScript('pstack-worktree-audit', ['--help'], { cwd: ROOT }), /not in the allowlist/i);

  // valueFlags double-flag shift & whitespace-padded flag bypasses MUST be rejected
  assert.throws(
    () => runAllowlistedScript('pstack-hygiene-gate', ['--max-prose-bytes', '--max-prose-bytes', '/etc'], { cwd: ROOT }),
    /escapes allowed workspace|sensitive/i
  );
  assert.throws(
    () => runAllowlistedScript('pstack-hygiene-gate', [' --max-prose-bytes ', '/etc'], { cwd: ROOT }),
    /Whitespace-padded|not allowlisted/i
  );

  // pstack-hygiene-gate is reverse-wired into all 4 owning roles in activation-graph
  const graph = buildActivationGraph(ROOT);
  for (const role of ['tester', 'code-reviewer', 'planner', 'docs-manager']) {
    const ag = graph.agents.find((a) => a.agent === role);
    assert.ok(ag && ag.scripts.includes('pstack-hygiene-gate'), `Expected ${role} to own pstack-hygiene-gate`);
  }

  // Test pstack show-me-your-work log.sh live (spreadsheet formula injection neutralization)
  const tmpLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-pstack-log-'));
  try {
    const tsv = path.join(tmpLogDir, 'decisions.tsv');
    const logSh = path.join(ROOT, 'workflows/harness-build/references/pstack/show-me-your-work/scripts/log.sh');
    const lr = spawnSync('bash', [logSh, tsv, 'verify', '=CMD()', 'formula test', 'exit 0', 'ok'], { encoding: 'utf8' });
    assert.equal(lr.status, 0, lr.stderr);
    const content = fs.readFileSync(tsv, 'utf8');
    assert.match(content, /'=CMD\(\)/);
  } finally {
    fs.rmSync(tmpLogDir, { recursive: true, force: true });
  }

  // CLI harness script list includes pstack-hygiene-gate
  const listRes = spawnSync(process.execPath, [HARNESS_BIN, 'script', 'list'], { encoding: 'utf8' });
  assert.equal(listRes.status, 0);
  assert.match(listRes.stdout, /pstack-hygiene-gate/);
});

test('Silent-Recon-Law auto-triggers on social URLs & silent-scan prompts across AGY/Claude/Codex without false positives', () => {
  // Triggers on checkpoint-risk social URLs & VI/EN silent-scan phrases
  for (const p of [
    'quét bài này https://www.facebook.com/harryha9x',
    'read https://x.com/poteto/status/123',
    'check m.facebook.com/posts/999',
    'quét ngầm đỡ dính checkpoint',
    'use silent recon on https://instagram.com/demo',
  ]) {
    const d = detectPromptDirectives(p);
    assert.equal(d.silentRecon, true, `Expected silentRecon=true for: ${p}`);
    assert.ok(d.lines.some((l) => l.includes('[Silent-Recon-Law]')));
  }

  // Zero false positives on non-social domains ending in x.com (dropbox.com, nginx.com) or normal code prompts
  for (const p of [
    'download spec from https://www.dropbox.com/s/abc',
    'check https://nginx.com/docs',
    'fix auth bug in src/login.ts',
  ]) {
    const d = detectPromptDirectives(p);
    assert.equal(d.silentRecon, false, `Expected silentRecon=false for: ${p}`);
  }

  // Live hook bridge verification across Antigravity PreInvocation & Claude UserPromptSubmit
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-silent-recon-'));
  try {
    const agy = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-silent-1',
      initialNumSteps: 0,
      lastUserInput: 'quét bài https://www.facebook.com/harryha9x giúp tôi',
      cwd: ROOT,
    }, { HARNESS_STATE_DIR: tmpState });
    assert.equal(agy.status, 0);
    const agyOut = JSON.parse(agy.stdout);
    const agyMsg = agyOut.injectSteps?.[0]?.systemMessage?.systemMessage || '';
    assert.match(agyMsg, /\[Silent-Recon-Law\]/);
    assert.match(agyMsg, /url-fetch-cascade\.mjs/);

    const claude = runBridge('claude', 'user-prompt', {
      prompt: 'quét bài https://www.facebook.com/harryha9x giúp tôi',
      cwd: ROOT,
    });
    assert.equal(claude.status, 0);
    const claudeOut = JSON.parse(claude.stdout);
    assert.match(claudeOut.hookSpecificOutput.additionalContext, /\[Silent-Recon-Law\]/);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('pstack-hygiene-gate detects PATTERN_FRAGMENTATION, memory learn escalates 2x+ unenforced lessons, and harness improve produces actionable plan', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-improve-repo-'));
  const tmpMem = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-improve-mem-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-improve-out-'));
  try {
    // 1. Fragmented package.json (3 HTTP clients + 2 form libraries; redux+@reduxjs/toolkit+zustand = 2 families -> OK)
    fs.writeFileSync(path.join(tmpRepo, 'package.json'), JSON.stringify({
      name: 'fragmented-demo',
      dependencies: {
        axios: '^1.0.0',
        got: '^14.0.0',
        ky: '^1.0.0',
        formik: '^2.4.0',
        'react-hook-form': '^7.50.0',
        redux: '^5.0.0',
        '@reduxjs/toolkit': '^2.0.0',
        zustand: '^4.5.0',
      },
    }, null, 2));

    const fragRes = spawnSync(process.execPath, [HYGIENE_GATE, tmpRepo, '--json', '--strict'], { encoding: 'utf8' });
    assert.equal(fragRes.status, 1);
    const fragJson = JSON.parse(fragRes.stdout);
    assert.equal(fragJson.byRule.PATTERN_FRAGMENTATION, 2);

    // Symlinked package.json MUST NOT be read outside root
    fs.unlinkSync(path.join(tmpRepo, 'package.json'));
    fs.writeFileSync(path.join(tmpOutside, 'pkg.json'), JSON.stringify({ dependencies: { axios: '1', got: '1', ky: '1' } }));
    fs.symlinkSync(path.join(tmpOutside, 'pkg.json'), path.join(tmpRepo, 'package.json'));
    const symRes = spawnSync(process.execPath, [HYGIENE_GATE, tmpRepo, '--json', '--strict'], { encoding: 'utf8' });
    assert.equal(symRes.status, 0);
    fs.unlinkSync(path.join(tmpRepo, 'package.json'));
    fs.writeFileSync(path.join(tmpRepo, 'package.json'), JSON.stringify({ dependencies: { axios: '1', 'react-hook-form': '7' } }));

    // 2. Lesson enforcement escalation on 2nd hit without enforcedBy + POSIX single-quote safety against $() injection
    const l1 = recordLesson({ trigger: 'repeated null crash $(whoami)', rule: 'validate schema on parser input' }, { memoryDir: tmpMem });
    assert.equal(l1.hits, 1);
    assert.equal(l1.needsEnforcement, false);

    const l2 = recordLesson({ trigger: 'repeated null crash $(whoami)', rule: 'validate schema on parser input' }, { memoryDir: tmpMem });
    assert.equal(l2.hits, 2);
    assert.equal(l2.needsEnforcement, true);

    // Capped caller (maxConfidence=3) MUST NOT spoof enforcedBy on higher-confidence lesson
    const highConf = recordLesson({
      trigger: 'protected production rule',
      rule: 'never drop table',
      confidence: 5,
    }, { memoryDir: tmpMem });
    assert.throws(
      () => recordLesson({
        trigger: highConf.trigger,
        rule: highConf.rule,
        enforcedBy: 'hook:spoofed',
      }, { memoryDir: tmpMem, maxConfidence: 3 }),
      /Refusing to overwrite higher-confidence lesson/
    );

    // Add 2x recurring Failure DNA (global) + 2x cross-repo Failure DNA (must be excluded) + 2x ephemeral (must be excluded)
    recordExperience({ title: 'npm test failed on race condition', detail: 'flaky lock', kind: 'failure-dna', scope: 'global' }, { memoryDir: tmpMem });
    recordExperience({ title: 'npm test failed on race condition', detail: 'flaky lock again', kind: 'failure-dna', scope: 'global' }, { memoryDir: tmpMem });
    recordExperience({ title: 'other-repo crash', detail: 'x', kind: 'failure-dna', scope: 'unrelated-repo-999' }, { memoryDir: tmpMem });
    recordExperience({ title: 'other-repo crash', detail: 'y', kind: 'failure-dna', scope: 'unrelated-repo-999' }, { memoryDir: tmpMem });
    recordExperience({ title: 'scratch crash', detail: 'x', kind: 'failure-dna', scope: 'global', ephemeral: true }, { memoryDir: tmpMem });
    recordExperience({ title: 'scratch crash', detail: 'y', kind: 'failure-dna', scope: 'global', ephemeral: true }, { memoryDir: tmpMem });

    // Append malformed `null` line in lessons.jsonl to confirm null-row resilience
    fs.appendFileSync(path.join(tmpMem, 'lessons.jsonl'), 'null\n');

    // 3. runDailyImprove surfaces repeated unenforced lesson (POSIX single-quoted) + scoped Failure DNA only
    const repDirty = runDailyImprove(tmpRepo, { memoryDir: tmpMem, strict: true });
    assert.equal(repDirty.ok, false);
    assert.equal(repDirty.enforcement.repeatedUnenforcedCount, 1);
    assert.equal(repDirty.recurringFailures.length, 1);
    const lessonAction = repDirty.actions.find((a) => a.source === `lesson:${l2.id}`);
    assert.ok(lessonAction && lessonAction.level === 'L2_TYPES_SCHEMA');
    assert.match(lessonAction.command, /^harness memory learn '[^']*'\s+'[^']*'\s+--enforced-by/);
    assert.ok(repDirty.actions.some((a) => a.source === 'failure-dna' && a.level === 'L4_TEST_HOOK'));

    // Providing enforcedBy clears repeatedUnenforced escalation AND MUST SURVIVE dreamMemory / --apply-dream (C-1 regression!)
    const l3 = recordLesson({
      trigger: 'repeated null crash $(whoami)',
      rule: 'validate schema on parser input',
      enforcedBy: 'test:parser-schema',
    }, { memoryDir: tmpMem });
    assert.equal(l3.needsEnforcement, false);
    assert.equal(l3.enforcedBy, 'test:parser-schema');

    const repAfterDream = runDailyImprove(tmpRepo, { memoryDir: tmpMem, applyDream: true });
    assert.equal(repAfterDream.appliedDream, true);
    assert.equal(repAfterDream.enforcement.repeatedUnenforcedCount, 0);
    // Consolidated failure-dna row has `resolutions: 2` after dream -> MUST STILL appear in recurringFailures (H-1 regression!)
    assert.equal(repAfterDream.recurringFailures.length, 1);
    assert.equal(repAfterDream.recurringFailures[0].count, 2);

    // Re-read post-dream on disk to verify enforcedBy was NOT wiped by dreamMemory
    const repPostDisk = runDailyImprove(tmpRepo, { memoryDir: tmpMem });
    assert.equal(repPostDisk.enforcement.repeatedUnenforcedCount, 0);
    const persistedLessons = fs.readFileSync(path.join(tmpMem, 'lessons.jsonl'), 'utf8');
    assert.match(persistedLessons, /"enforcedBy":"test:parser-schema"/);

    // 4. Live CLI smoke tests: --help, --json on real repo, and broad-root rejection
    const helpCli = spawnSync(process.execPath, [HARNESS_BIN, 'improve', '--help'], { encoding: 'utf8' });
    assert.equal(helpCli.status, 0);
    assert.match(helpCli.stdout, /Daily Continuous Improvement/);

    const realCli = spawnSync(process.execPath, [HARNESS_BIN, 'improve', ROOT, '--json'], { encoding: 'utf8' });
    assert.equal(realCli.status, 0, realCli.stderr);
    const parsedReal = JSON.parse(realCli.stdout);
    assert.equal(parsedReal.hygiene.totalFindings, 0);

    const badRoot = spawnSync(process.execPath, [HARNESS_BIN, 'improve', os.homedir()], { encoding: 'utf8' });
    assert.equal(badRoot.status, 2);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
    fs.rmSync(tmpMem, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
  }
});
