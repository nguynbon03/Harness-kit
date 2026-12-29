'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');
const { evaluateEccGuards } = require('../hooks/lib/ecc-guards.cjs');
const { runGate, runAllowlistedScript } = require('../scripts/gate-runner.cjs');

function runBridge(target, mode, payload, envExtra = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, HARNESS_ALLOW_NO_VERIFY: '', HARNESS_ALLOW_CONFIG_EDIT: '', ...envExtra },
    timeout: 6000,
  });
}

test('ECC PreToolUse block-no-verify guard blocks bypasses across AGY/Claude/Codex/MCP without false-blocking safe reads or commit messages', () => {
  const blockedCmds = [
    'git commit -m "wip" --no-verify',
    'git commit -an -m "wip"',
    'git push --no-verify origin main',
    'git -c core.hooksPath=/dev/null commit -m "bypass"',
    'git config core.hooksPath /dev/null && git commit -m "bypass"',
    'git -C /tmp/repo config --global core.hooksPath /dev/null',
    'git config --unset core.hooksPath',
    'git config set core.hooksPath /dev/null',
    'GIT_CONFIG_GLOBAL=/tmp/nohooks.cfg git commit -m "bypass"',
    'export GIT_CONFIG_SYSTEM=/dev/null && git commit -m "bypass"',
    'env GIT_CONFIG_GLOBAL=/tmp/nohooks.cfg git commit -m "bypass"',
    "env -S'GIT_CONFIG_GLOBAL=/tmp/nohooks.cfg git commit -m x'",
    "env -iS'git config core.hooksPath /dev/null'",
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m "bypass"',
    'echo "git commit --no-verify -m x" | sh',
  ];
  for (const cmd of blockedCmds) {
    for (const rawCmd of [cmd, JSON.stringify(cmd)]) {
      const agy = runBridge('antigravity', 'pre-tool', {
        toolCall: { name: 'run_command', args: { CommandLine: rawCmd } },
      });
      assert.equal(agy.status, 0);
      assert.equal(JSON.parse(agy.stdout).decision, 'deny', `AGY must deny: ${rawCmd}`);
    }

    const claude = runBridge('claude', 'pre-tool', {
      tool_name: 'Bash',
      tool_input: { command: cmd },
    });
    assert.equal(claude.status, 2, `Claude must exit 2 for: ${cmd}`);
  }

  // Codex exec_command, shell_command, plain-string rawArgs, argv arrays, MCP ctx_execute/ctx_batch_execute, dash/ksh & omitted tool_name
  const extraBlockedPayloads = [
    { tool_name: 'exec_command', tool_input: { cmd: 'git commit --no-verify -m x' } },
    { tool_name: 'shell_command', tool_input: { command: 'git commit --no-verify -m x' } },
    { tool_name: 'Bash', tool_input: 'git commit --no-verify -m x' },
    { tool_name: 'shell', tool_input: { command: ['bash', '-l', '-c', 'git commit --no-verify -m x'] } },
    { tool_name: 'shell', tool_input: { command: ['env', 'bash', '-c', 'git commit --no-verify -m x'] } },
    { tool_name: 'shell', tool_input: { command: ['git', 'commit', '-m', 'fix #123', '--no-verify'] } },
    { tool_name: 'shell', tool_input: { command: ['git', 'commit', '-m', 'a; b', '--no-verify'] } },
    { tool_name: 'mcp__context-mode__ctx_execute', tool_input: { language: 'shell', code: 'git commit --no-verify -m x' } },
    { tool_name: 'ctx_execute', tool_input: { language: 'dash', code: 'git commit --no-verify -m x' } },
    { tool_name: 'ctx_execute', tool_input: { language: 'ksh', code: 'git commit --no-verify -m x' } },
    { tool_name: 'ctx_execute', tool_input: { language: 'javascript', code: "require('child_process').execFileSync('git',['commit','--no-verify'])" } },
    { tool_name: 'ctx_batch_execute', tool_input: { commands: [{ command: 'git commit --no-verify -m x' }] } },
    { tool_input: { command: 'git commit --no-verify -m x' } },
    { tool_input: { commands: [{ command: 'git commit --no-verify -m x' }] } },
    { tool_input: { language: 'shell', code: 'git commit --no-verify -m x' } },
    { tool_name: 'Bash', tool_input: JSON.stringify({ command: 'git commit --no-verify -m x' }) },
    { tool_name: 'Bash', tool_input: { CommandLine: '', command: 'git commit --no-verify -m x' } },
    { toolCall: { name: 'run_command', args: { CommandLine: JSON.stringify('echo ok\ngit commit --no-verify -m x') } } },
    // Fail-closed on command-count padding (H-R3-2)
    { tool_name: 'Bash', tool_input: { command: `${Array(520).fill('true').join('; ')}; git config core.hooksPath /dev/null` } },
    // Fail-closed on deep nesting exceeding MAX_PARSE_DEPTH (H-R3-2)
    { tool_name: 'Bash', tool_input: { command: `sh -c "sh -c 'sh -c \\"sh -c \\\\\\"sh -c \\\\\\\\\\\\\\"sh -c \\\\\\\\\\\\\\\\\\\\\\\\\\\\\\"sh -c true\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\"\\\\\\\\\\\\\\"\\\\\\"\\"'"` } },
  ];
  for (const p of extraBlockedPayloads) {
    assert.equal(evaluateEccGuards(p).allow, false, `Must deny payload: ${JSON.stringify(p)}`);
  }

  // Legitimate reads, linters, grep/echo, commit messages & read-only JS ctx_execute MUST be allowed (R2-H2 / L-R2-1)
  const allowedPayloads = [
    { tool_name: 'Bash', tool_input: { command: 'git commit -m "document --no-verify guard"' } },
    { tool_name: 'Bash', tool_input: { command: 'git commit -m "fix: block git config core.hooksPath bypass"' } },
    { tool_name: 'Bash', tool_input: { command: 'git commit -m "fix: block GIT_CONFIG_GLOBAL= bypass"' } },
    { tool_name: 'Bash', tool_input: { command: 'git config --get core.hooksPath' } },
    { tool_name: 'Bash', tool_input: { command: 'git config --show-origin core.hooksPath' } },
    { tool_name: 'Bash', tool_input: { command: 'git config get core.hooksPath' } },
    { tool_name: 'Bash', tool_input: { command: 'git config core.hooksPath' } },
    { tool_name: 'Bash', tool_input: { command: 'grep -rn "GIT_CONFIG_GLOBAL=" hooks/' } },
    { tool_name: 'Bash', tool_input: { command: 'echo "Do not use GIT_CONFIG_GLOBAL=/dev/null"' } },
    { tool_name: 'ctx_execute', tool_input: { language: 'javascript', code: 'const msg = "git commit --no-verify"; console.log(msg);' } },
    { toolCall: { name: 'run_command', args: { CommandLine: JSON.stringify('git commit -m "feat(ecc): wire block-no-verify.js (blocks git commit --no-verify)"') } } },
    { toolCall: { name: 'run_command', args: { CommandLine: JSON.stringify('echo "git commit --no-verify"') } } },
    { toolCall: { name: 'run_command', args: { CommandLine: JSON.stringify('grep -rn "git commit --no-verify" tests/') } } },
    { tool_name: 'shell', tool_input: { command: ['git', 'commit', '-m', 'document --no-verify guard'] } },
  ];
  for (const p of allowedPayloads) {
    assert.equal(evaluateEccGuards(p).allow, true, `False-positive deny on safe payload: ${JSON.stringify(p)}`);
  }
});

test('ECC PreToolUse config-protection blocks symlink/subdir/MCP/shell mutations while allowing read-only commands, 2>&1, backups, bootstrap & opt-out', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-cfg-'));
  try {
    const existingEslint = path.join(tmp, '.eslintrc.json');
    const subDir = path.join(tmp, 'packages', 'web');
    fs.mkdirSync(subDir, { recursive: true });
    const subEslint = path.join(subDir, '.eslintrc.js');
    const eslintMjs = path.join(tmp, 'eslint.config.mjs');
    const biomeExisting = path.join(tmp, 'biome.json');
    const symlinkAlias = path.join(tmp, 'alias.js');
    const newPrettier = path.join(tmp, '.prettierrc');
    fs.writeFileSync(existingEslint, '{"rules":{"no-eval":"error"}}\n');
    fs.writeFileSync(subEslint, 'module.exports = { rules: {} };\n');
    fs.writeFileSync(eslintMjs, 'export default [];\n');
    fs.writeFileSync(biomeExisting, '{}\n');
    fs.symlinkSync(existingEslint, symlinkAlias);

    // Editing EXISTING .eslintrc.json via AGY, Claude, Codex apply_patch, MCP-prefixed edit tool, quoted Cwd, MultiEdit, symlink alias, or subdir/abs shell mutation MUST deny
    const agyDeny = runBridge('antigravity', 'pre-tool', {
      cwd: tmp,
      toolCall: { name: 'edit_file', args: { Path: JSON.stringify(existingEslint) } },
    });
    assert.equal(agyDeny.status, 0);
    const agyJson = JSON.parse(agyDeny.stdout);
    assert.equal(agyJson.decision, 'deny');
    assert.equal(agyJson.reason.includes('HARNESS_ALLOW_CONFIG_EDIT'), false, 'Deny reason must not leak bypass env var to agent');

    const claudeDeny = runBridge('claude', 'pre-tool', {
      cwd: tmp,
      tool_name: 'Edit',
      tool_input: { file_path: '.eslintrc.json' },
    });
    assert.equal(claudeDeny.status, 2);

    const codexDeny = runBridge('codex', 'pre-tool', {
      cwd: tmp,
      tool_name: 'apply_patch',
      tool_input: { input: '*** Begin Patch\n*** Update File: .eslintrc.json\n@@\n-a\n+b\n*** End Patch' },
    });
    assert.equal(codexDeny.status, 2);

    for (const bypassPayload of [
      { cwd: tmp, tool_name: 'Edit', tool_input: { file_path: symlinkAlias } },
      { toolCall: { name: 'edit_file', args: { Cwd: tmp, Path: '.eslintrc.json' } } },
      { toolCall: { name: 'edit_file', args: { Cwd: JSON.stringify(tmp), Path: '.eslintrc.json' } } },
      { cwd: tmp, tool_name: 'mcp__serena__replace_content', tool_input: { file_path: '.eslintrc.json' } },
      { cwd: tmp, tool_name: 'serena:replace_in_files', tool_input: { path: 'packages/web/.eslintrc.js' } },
      { tool_name: 'MultiEdit', tool_input: { edits: [{ file_path: JSON.stringify(existingEslint) }] } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'echo "{}" > .eslintrc.json' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'echo "{}" >& .eslintrc.json' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'echo "{}" > alias.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'rm .eslintrc.json' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'rm packages/web/.eslintrc.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'cd packages/web && rm .eslintrc.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: "cd packages/web && sh -c 'rm .eslintrc.js'" } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: "(cd packages/web && echo '{}' > .eslintrc.js)" } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'git -C packages/web rm .eslintrc.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'env -C packages/web rm .eslintrc.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: "env -C packages/web sh -c 'echo \"{}\" > .eslintrc.js'" } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'env --chdir=packages/web rm .eslintrc.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: `sed -i '' 's/error/off/' ${subEslint}` } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'cp /tmp/weak.json packages/web/.eslintrc.js' } },
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'mv .eslintrc.json .eslintrc.json.bak' } },
    ]) {
      assert.equal(evaluateEccGuards(bypassPayload).allow, false, `Config protection bypass: ${JSON.stringify(bypassPayload)}`);
    }

    // Ordinary read-only commands, linters with 2>&1 / 2>/dev/null, diffs, backups & chained commands MUST be allowed (R2-H1)
    for (const safeCmd of [
      'npx eslint -c eslint.config.mjs src/ 2>&1',
      'cat .eslintrc.json 2>&1',
      'cat .eslintrc.json 2>&-',
      'cat .eslintrc.json 2>/dev/null',
      'cd packages/web && cat .eslintrc.js 2>&1',
      'grep -n "rules" .eslintrc.json 2>/dev/null',
      'ls -la biome.json 2>&1',
      'git diff .eslintrc.json > /tmp/lint.diff',
      'cp .eslintrc.json /tmp/backup-eslint.json',
      'rm -rf dist && cat .eslintrc.json',
      'sed "s/a/b/" .eslintrc.json',
      'perl -ne "print" .eslintrc.json',
    ]) {
      assert.equal(
        evaluateEccGuards({ cwd: tmp, tool_name: 'Bash', tool_input: { command: safeCmd } }).allow,
        true,
        `False-positive config-protection deny on safe command: ${safeCmd}`
      );
    }

    // First-time creation of .prettierrc (ENOENT) MUST be allowed
    const firstCreate = runBridge('claude', 'pre-tool', {
      cwd: tmp,
      tool_name: 'Write',
      tool_input: { file_path: newPrettier },
    });
    assert.equal(firstCreate.status, 0);

    // Explicit host opt-out HARNESS_ALLOW_CONFIG_EDIT=1 allows legitimate config maintenance
    const optOut = runBridge('claude', 'pre-tool', {
      cwd: tmp,
      tool_name: 'Edit',
      tool_input: { file_path: existingEslint },
    }, { HARNESS_ALLOW_CONFIG_EDIT: '1' });
    assert.equal(optOut.status, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ECC security IOC scanner, GHA workflow security gate, and allowlisted scripts scan target cwd cleanly & enforce workspace/symlink containment', () => {
  const cleanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-gate-clean-'));
  const badIocDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-ioc-bad-'));
  const badWfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-wf-bad-'));
  const stdCiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-wf-std-'));
  const unicodeBadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-uni-bad-'));
  const fileWfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecc-wf-file-'));
  try {
    fs.writeFileSync(path.join(cleanDir, 'package.json'), '{"name":"clean-app","dependencies":{"zod":"^3.23.0"}}\n');
    const secClean = runGate('security', cleanDir);
    assert.equal(secClean.results.find((r) => r.name === 'supply-chain-ioc').status, 'pass');

    const devClean = runGate('devops', cleanDir);
    assert.equal(devClean.results.find((r) => r.name === 'gha-workflow-security').status, 'skip');

    // Non-directory .github/workflows regular file skips cleanly without ENOTDIR (R2-L1)
    fs.mkdirSync(path.join(fileWfDir, '.github'), { recursive: true });
    fs.writeFileSync(path.join(fileWfDir, '.github', 'workflows'), 'not a dir\n');
    const fileWfRes = runGate('devops', fileWfDir);
    assert.equal(fileWfRes.results.find((r) => r.name === 'gha-workflow-security').status, 'skip');

    // Standard textbook GitHub Actions CI (actions/cache + npm ci + npm test) MUST PASS default devops gate (CR-H4)
    fs.mkdirSync(path.join(stdCiDir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(
      path.join(stdCiDir, '.github', 'workflows', 'ci.yml'),
      [
        'name: CI',
        'on: [push, pull_request]',
        'permissions:',
        '  contents: read',
        'jobs:',
        '  test:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@v4',
        '      - uses: actions/cache@v4',
        '      - run: npm ci && npm test',
      ].join('\n') + '\n'
    );
    const stdCiRes = runGate('devops', stdCiDir);
    assert.equal(stdCiRes.ok, true, `Standard CI should pass default devops gate: ${JSON.stringify(stdCiRes.results)}`);
    assert.equal(stdCiRes.results.find((r) => r.name === 'gha-workflow-security').status, 'pass');

    // Compromised package in package-lock.json MUST fail BOTH `harness gate security` AND default-cwd `runAllowlistedScript('ecc-ioc-scan')`
    fs.writeFileSync(
      path.join(badIocDir, 'package-lock.json'),
      JSON.stringify({
        name: 'victim',
        lockfileVersion: 3,
        packages: {
          'node_modules/@mistralai/mistralai': { version: '2.2.2' },
        },
      })
    );
    const secBad = runGate('security', badIocDir);
    assert.equal(secBad.ok, false);
    assert.equal(secBad.results.find((r) => r.name === 'supply-chain-ioc').status, 'fail');
    const iocDefault = runAllowlistedScript('ecc-ioc-scan', [], { cwd: badIocDir });
    assert.notEqual(iocDefault.exitCode, 0, 'ecc-ioc-scan with no args MUST scan safeCwd and catch IOC');

    // Unsafe GitHub Actions pull_request_target checkout MUST fail BOTH `harness gate devops` AND `runAllowlistedScript('ecc-workflow-security')`
    const wfSub = path.join(badWfDir, '.github', 'workflows');
    fs.mkdirSync(wfSub, { recursive: true });
    fs.writeFileSync(
      path.join(wfSub, 'pr.yml'),
      [
        'name: PR',
        'on: pull_request_target',
        'permissions:',
        '  contents: write',
        'jobs:',
        '  test:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@v4',
        '        with:',
        '          ref: ${{ github.event.pull_request.head.sha }}',
      ].join('\n') + '\n'
    );
    const devBad = runGate('devops', badWfDir);
    assert.equal(devBad.ok, false);
    assert.equal(devBad.results.find((r) => r.name === 'gha-workflow-security').status, 'fail');
    const wfScriptRes = runAllowlistedScript('ecc-workflow-security', [], { cwd: badWfDir });
    assert.notEqual(wfScriptRes.exitCode, 0, 'ecc-workflow-security via script runner MUST scan safeCwd/.github/workflows');

    // Symlinked workflow file inside .github/workflows escaping safeCwd MUST be blocked (M-R2-2b)
    fs.symlinkSync('/etc/hosts', path.join(wfSub, 'escape.yml'));
    assert.throws(
      () => runAllowlistedScript('ecc-workflow-security', [], { cwd: badWfDir }),
      /Refusing symlinked workflow file escaping target directory/
    );

    // `ecc-unicode-safety` MUST scan safeCwd (catch hidden Bidi in bad dir, pass on clean dir)
    fs.writeFileSync(path.join(unicodeBadDir, 'poison.js'), 'const x = "ok\u202Eevil";\n');
    assert.notEqual(runAllowlistedScript('ecc-unicode-safety', [], { cwd: unicodeBadDir }).exitCode, 0);
    assert.equal(runAllowlistedScript('ecc-unicode-safety', [], { cwd: cleanDir }).exitCode, 0);

    // Flag-order bypass (`--module` before `--root`) + symlinked `--module` escape MUST be blocked (M-R2-2a)
    const subDocs = path.join(cleanDir, 'sub');
    fs.mkdirSync(subDocs, { recursive: true });
    fs.symlinkSync(badIocDir, path.join(subDocs, 'outside-link'));
    assert.throws(
      () => runAllowlistedScript('ecc-docs-audit', ['--module', 'outside-link', '--root', subDocs], { cwd: cleanDir }),
      /symlink target escapes target root/
    );

    // Allowlisted read-only scripts MUST block --home, --write, broad --root / or ~, and escaping --root / --module (SEC-H4)
    assert.throws(() => runAllowlistedScript('ecc-ioc-scan', ['--home'], { cwd: cleanDir }), /not allowlisted/);
    assert.throws(() => runAllowlistedScript('ecc-ioc-scan', ['--root', os.homedir()], { cwd: cleanDir }), /Refusing broad root\/HOME|escapes allowed workspace/);
    assert.throws(() => runAllowlistedScript('ecc-ioc-scan', ['--root', '/'], { cwd: cleanDir }), /Refusing broad root\/HOME|escapes allowed workspace/);
    assert.throws(() => runAllowlistedScript('ecc-ioc-scan', ['--root', badIocDir], { cwd: cleanDir }), /escapes allowed workspace/);
    assert.throws(() => runAllowlistedScript('ecc-docs-audit', ['--root', os.homedir(), '--module', '.config/gh'], { cwd: cleanDir }), /Refusing broad root\/HOME|escapes allowed workspace/);
    assert.throws(() => runAllowlistedScript('ecc-docs-audit', ['--module', '../../etc'], { cwd: cleanDir }), /relative subpath inside workspace/);
    assert.throws(() => runAllowlistedScript('ecc-unicode-safety', ['--write'], { cwd: cleanDir }), /Too many arguments|Blocked write\/network flag/);
    assert.equal(runAllowlistedScript('ecc-docs-audit', ['--help'], { cwd: cleanDir }).exitCode, 0);
  } finally {
    fs.rmSync(cleanDir, { recursive: true, force: true });
    fs.rmSync(badIocDir, { recursive: true, force: true });
    fs.rmSync(badWfDir, { recursive: true, force: true });
    fs.rmSync(stdCiDir, { recursive: true, force: true });
    fs.rmSync(unicodeBadDir, { recursive: true, force: true });
    fs.rmSync(fileWfDir, { recursive: true, force: true });
  }
});
