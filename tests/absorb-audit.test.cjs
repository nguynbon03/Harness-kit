'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  auditAbsorbManifest,
  auditUpstreamRepo,
  generateAbsorbReport,
  parseKeepReposFromMatrix,
  scanDanglingThinWrappers,
  compileGlobMatcher,
  globToRegExp,
  countFileLines,
} = require('../scripts/absorb-audit.cjs');
const { precheckAbsorbInput, formatAbsorbHookContext } = require('../scripts/absorb-precheck.cjs');
const { validateProviderUrl, redactUrls } = require('../hooks/notifications/lib/sender.cjs');

const ROOT = path.resolve(__dirname, '..');
const HARNESS_BIN = path.join(ROOT, 'bin', 'harness');
const MCP_BIN = path.join(ROOT, 'scripts', 'mcp-server.cjs');

function makeTempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-absorb-audit-'));
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'skills', 'core'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'docs', 'CHERRY_PICK_MATRIX.md'),
    [
      '# Test Matrix',
      '## A. KEEP — Test (1 Repository)',
      '| # | Repository | Target |',
      '|---:|---|---|',
      '| 1 | [`acme/demo-repo`](https://github.com/acme/demo-repo) | `workflows/harness-build/references/demo-skill/` |',
    ].join('\n') + '\n',
    'utf8'
  );
  const fullBody = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} verbatim skill instructions.`).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill', 'SKILL.md'), fullBody, 'utf8');
  return dir;
}

function writeManifest(dir, repos) {
  fs.writeFileSync(
    path.join(dir, 'docs', 'ABSORB_MANIFEST.json'),
    JSON.stringify({ schemaVersion: 1, updatedAt: '2026-12-29', repos }, null, 2) + '\n',
    'utf8'
  );
}

test('Real repository docs/ABSORB_MANIFEST.json passes 34/34 KEEP parity, upstreamMap & verbatim completeness audit', () => {
  const matrix = parseKeepReposFromMatrix(ROOT);
  assert.equal(matrix.ok, true);
  assert.equal(matrix.repos.length, 34);
  assert.equal(matrix.duplicates.length, 0);

  const res = auditAbsorbManifest(ROOT);
  assert.equal(res.ok, true, `Expected manifest audit PASS, got: ${res.errors.join('; ')}`);
  assert.equal(res.repoCount, 34);
  assert.equal(res.matrixKeepCount, 34);
  assert.ok(res.checkedFiles >= 320, `Expected >= 320 checked requiredFiles, got ${res.checkedFiles}`);
});

test('auditAbsorbManifest catches untracked/stale repos, broken upstreamMap, catch-all exclusions, broken symlinks, 0-byte files & root targets', () => {
  const dir = makeTempFixture();
  const outsideFile = path.join(os.tmpdir(), `hk-outside-${Date.now()}.md`);
  fs.writeFileSync(outsideFile, 'outside secret\n', 'utf8');
  try {
    // 1. Untracked KEEP repo -> FAIL
    writeManifest(dir, []);
    let res = auditAbsorbManifest(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('UNTRACKED_KEEP_REPO')));

    // 2. Truncated file, missing file, 0-byte file, catch-all exclusion, bad upstreamMap, stale repo -> FAIL
    fs.writeFileSync(path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill', 'empty.md'), '', 'utf8');
    writeManifest(dir, [
      {
        id: 1,
        repo: 'acme/demo-repo',
        canonicalKey: 'github.com/acme/demo-repo',
        localTargets: ['workflows/harness-build/references/demo-skill'],
        requiredFiles: [
          { path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 120 },
          { path: 'workflows/harness-build/references/demo-skill/empty.md', minLines: 1 },
          { path: 'workflows/harness-build/references/demo-skill/missing.py', minLines: 5 },
        ],
        upstreamMap: { 'skills/a/SKILL.md': 'workflows/harness-build/references/demo-skill/nonexistent.md' },
        excludedPatterns: [
          { pattern: '**', reason: 'Should be rejected as catch-all' },
          { pattern: 'bench/**', reason: 'short' },
        ],
      },
      {
        id: 2,
        repo: 'acme/stale-repo',
        canonicalKey: 'github.com/acme/stale-repo',
        localTargets: ['workflows/harness-build/references/demo-skill'],
        requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 10 }],
      },
    ]);
    res = auditAbsorbManifest(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('TRUNCATED file')));
    assert.ok(res.errors.some((e) => e.includes('0 bytes')));
    assert.ok(res.errors.some((e) => e.includes('requiredFile missing')));
    assert.ok(res.errors.some((e) => e.includes('broken upstreamMap target')));
    assert.ok(res.errors.some((e) => e.includes('forbidden catch-all exclusion')));
    assert.ok(res.errors.some((e) => e.includes('missing rationale')));
    assert.ok(res.errors.some((e) => e.includes('STALE_MANIFEST_REPO')));

    // 3. Path traversal, "." root target, symlink escape & broken symlink -> FAIL
    const escLink = path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill', 'escaped.md');
    const brokenLink = path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill', 'broken.md');
    fs.symlinkSync(outsideFile, escLink);
    fs.symlinkSync(path.join(dir, 'does-not-exist-target.md'), brokenLink);
    writeManifest(dir, [{
      id: 1,
      repo: 'acme/demo-repo',
      canonicalKey: 'github.com/acme/demo-repo',
      localTargets: ['.', '../etc'],
      requiredFiles: [
        { path: 'workflows/harness-build/references/demo-skill/escaped.md', minLines: 1 },
        { path: 'workflows/harness-build/references/demo-skill/broken.md', minLines: 1 },
      ],
      excludedPatterns: [],
    }]);
    res = auditAbsorbManifest(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('root/empty relative path')));
    assert.ok(res.errors.some((e) => e.includes('path traversal')));
    assert.ok(res.errors.some((e) => e.includes('symlink escapes repository root')));
    assert.ok(res.errors.some((e) => e.includes('broken symlink')));

    // 4. Clean valid manifest -> PASS (exact wc -l line counting = 60 lines)
    assert.equal(countFileLines(path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill', 'SKILL.md')).lines, 60);
    writeManifest(dir, [{
      id: 1,
      repo: 'acme/demo-repo',
      canonicalKey: 'github.com/acme/demo-repo',
      localTargets: ['workflows/harness-build/references/demo-skill'],
      requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 60 }],
      excludedPatterns: [{ pattern: 'skills/deprecated/**', reason: 'Deprecated upstream skill intentionally skipped' }],
    }]);
    res = auditAbsorbManifest(dir);
    assert.equal(res.ok, true, res.errors.join('; '));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outsideFile, { force: true });
  }
});

test('scanDanglingThinWrappers catches real dangling SKILL.md & reference wrappers without false positives', () => {
  const dir = makeTempFixture();
  try {
    fs.mkdirSync(path.join(dir, 'workflows', 'harness-demo', 'references'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'workflows', 'harness-demo', 'SKILL.md'),
      Array.from({ length: 24 }, (_, i) => `Line ${i + 1}`).join('\n') +
      '\nCall the Skill tool with "nonexistent-phantom-skill".\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'workflows', 'harness-demo', 'references', 'stub.md'),
      'Call the `Skill` tool with "another-missing-skill".\n',
      'utf8'
    );
    const errs = scanDanglingThinWrappers(dir);
    assert.ok(errs.some((e) => e.includes('nonexistent-phantom-skill')));
    assert.ok(errs.some((e) => e.includes('another-missing-skill')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auditUpstreamRepo enforces 1-to-1 matching, real exclusions, sensitive-child skip, empty-dir fail-closed & truncation checks', () => {
  const kitDir = makeTempFixture();
  const upDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-upstream-'));
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-empty-up-'));
  try {
    fs.mkdirSync(path.join(upDir, 'skills', 'demo-skill', 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(upDir, 'skills', 'deprecated-demo'), { recursive: true });
    fs.mkdirSync(path.join(upDir, 'skills', 'a'), { recursive: true });
    fs.mkdirSync(path.join(upDir, 'skills', 'b'), { recursive: true });
    fs.mkdirSync(path.join(upDir, '.omp', 'skills', 'hidden-gem'), { recursive: true });
    fs.mkdirSync(path.join(upDir, '.claude'), { recursive: true });

    const skillBody = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} verbatim skill instructions.`).join('\n') + '\n';
    const hiddenBody = Array.from({ length: 50 }, (_, i) => `Hidden prompt line ${i + 1}`).join('\n') + '\n';
    const scriptBody = Array.from({ length: 40 }, (_, i) => `print(${i})`).join('\n') + '\n';

    fs.writeFileSync(path.join(upDir, 'skills', 'demo-skill', 'SKILL.md'), skillBody, 'utf8');
    fs.writeFileSync(path.join(upDir, 'skills', 'demo-skill', 'scripts', 'check.py'), scriptBody, 'utf8');
    fs.writeFileSync(path.join(upDir, '.omp', 'skills', 'hidden-gem', 'SKILL.md'), hiddenBody, 'utf8');
    // Real reusable path excluded by manifest pattern (non-vacuous exclusion test!)
    fs.writeFileSync(path.join(upDir, 'skills', 'deprecated-demo', 'SKILL.md'), '# deprecated\n', 'utf8');
    // Sensitive file inside upstream .claude/ MUST be skipped (never demanded or read!)
    fs.writeFileSync(path.join(upDir, '.claude', 'secrets.json'), '{"secret":"fake"}\n', 'utf8');
    // Generic README.md in two distinct dirs to verify 1-to-1 claim & parent-match guard (C1)
    fs.writeFileSync(path.join(upDir, 'skills', 'a', 'README.md'), 'A readme\n', 'utf8');
    fs.writeFileSync(path.join(upDir, 'skills', 'b', 'README.md'), 'B readme\n', 'utf8');

    writeManifest(kitDir, [{
      id: 1,
      repo: 'acme/demo-repo',
      canonicalKey: 'github.com/acme/demo-repo',
      localTargets: ['workflows/harness-build/references/demo-skill'],
      requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 50 }],
      excludedPatterns: [{ pattern: 'skills/deprecated-demo/**', reason: 'Deprecated demo skill intentionally skipped' }],
    }]);

    // Empty upstream dir MUST fail closed (C2)
    const emptyRes = auditUpstreamRepo(emptyDir, 'acme/demo-repo', kitDir);
    assert.equal(emptyRes.ok, false);
    assert.ok(emptyRes.errors.some((e) => e.includes('EMPTY_UPSTREAM_SCAN')));

    // Dangerous roots ($HOME and /) MUST be rejected (H1)
    const homeRes = auditUpstreamRepo(os.homedir(), 'acme/demo-repo', kitDir);
    assert.equal(homeRes.ok, false);
    assert.ok(homeRes.errors.some((e) => /home directory/i.test(e)));
    const rootRes = auditUpstreamRepo('/', 'acme/demo-repo', kitDir);
    assert.equal(rootRes.ok, false);

    // Before copying script, hidden-gem, and a/b READMEs -> MUST catch all missing, skip .claude/secrets.json, and exclude deprecated-demo
    let res = auditUpstreamRepo(upDir, 'acme/demo-repo', kitDir);
    assert.equal(res.ok, false);
    assert.equal(res.excluded, 1, 'Expected skills/deprecated-demo/SKILL.md to be genuinely excluded');
    assert.ok(!res.missing.some((m) => m.upstreamPath.includes('secrets.json')), 'Sensitive file must never be requested');
    assert.ok(res.missing.some((m) => m.upstreamPath === 'skills/demo-skill/scripts/check.py'));
    assert.ok(res.missing.some((m) => m.upstreamPath === '.omp/skills/hidden-gem/SKILL.md'));

    // Copy a/README.md ONLY — b/README.md MUST STILL be flagged missing (1-to-1 claim guard C1!)
    fs.mkdirSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'a'), { recursive: true });
    fs.writeFileSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'a', 'README.md'), 'A readme\n', 'utf8');
    fs.mkdirSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'scripts', 'check.py'), scriptBody, 'utf8');
    fs.writeFileSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'hidden-gem.md'), 'Short\n'.repeat(5), 'utf8');

    res = auditUpstreamRepo(upDir, 'acme/demo-repo', kitDir);
    assert.equal(res.ok, false);
    assert.ok(res.missing.some((m) => m.upstreamPath === 'skills/b/README.md'), 'Unclaimed b/README.md must not piggyback on a/README.md');
    assert.equal(res.truncated.length, 1);
    assert.equal(res.truncated[0].upstreamPath, '.omp/skills/hidden-gem/SKILL.md');

    // Complete remaining verbatim files -> MUST PASS 100%
    fs.mkdirSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'b'), { recursive: true });
    fs.writeFileSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'b', 'README.md'), 'B readme\n', 'utf8');
    fs.writeFileSync(path.join(kitDir, 'workflows', 'harness-build', 'references', 'demo-skill', 'hidden-gem.md'), hiddenBody, 'utf8');

    res = auditUpstreamRepo(upDir, 'acme/demo-repo', kitDir);
    assert.equal(res.ok, true, res.errors.join('; '));
    assert.equal(res.matched, 5);
    assert.equal(res.excluded, 1);
    assert.equal(res.missing.length, 0);
    assert.equal(res.truncated.length, 0);
  } finally {
    fs.rmSync(kitDir, { recursive: true, force: true });
    fs.rmSync(upDir, { recursive: true, force: true });
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});

test('Linear-time glob matcher handles brace expansion, empty alts, ReDoS patterns & strict CLI/MCP flags', () => {
  const re = globToRegExp('skills/.curated/{figma*,notion*,linear}/**');
  assert.equal(re.test('skills/.curated/figma-implement/SKILL.md'), true);
  assert.equal(re.test('skills/.curated/linear/references/api.md'), true);
  assert.equal(re.test('skills/.curated/security-best-practices/SKILL.md'), false);

  // Empty brace alternative & ./ prefix
  const emptyAlt = compileGlobMatcher('./foo{,.bak}');
  assert.equal(emptyAlt.test('foo'), true);
  assert.equal(emptyAlt.test('foo.bak'), true);
  assert.equal(emptyAlt.test('foo.txt'), false);

  // Pathological ReDoS pattern completes in < 20ms (linear DP!)
  const t0 = Date.now();
  const redos = compileGlobMatcher('**/**/**/**/**/**/**/**/z');
  assert.equal(redos.test('a/'.repeat(60) + 'nomatch'), false);
  assert.ok(Date.now() - t0 < 50, 'Glob matcher took too long on pathological input');

  // Notification webhook SSRF allowlist & URL redaction
  assert.equal(validateProviderUrl('discord', 'https://discord.com/api/webhooks/123/abc').ok, true);
  assert.equal(validateProviderUrl('discord', 'http://127.0.0.1:8080/internal').ok, false);
  assert.equal(validateProviderUrl('slack', 'https://evil.example/services/123').ok, false);
  assert.equal(validateProviderUrl('telegram', 'https://api.telegram.org/bot12345:AbCd_12/sendMessage').ok, true);
  assert.equal(validateProviderUrl('telegram', 'https://api.telegram.org/botbad/sendMessage').ok, false);
  assert.equal(redactUrls('Failed https://api.telegram.org/bot123:secret/sendMessage'), 'Failed [REDACTED_URL]');

  // CLI strict flag validation (--upstream=..., --repo alone, unknown flag)
  const badFlag = spawnSync(process.execPath, [HARNESS_BIN, 'absorb-audit', '--repo', 'obra/superpowers'], { encoding: 'utf8' });
  assert.notEqual(badFlag.status, 0, '--repo without --upstream MUST fail closed');
  const eqFlag = spawnSync(process.execPath, [HARNESS_BIN, 'absorb-audit', '--upstream=/nonexistent-dir-xyz', '--repo=obra/superpowers'], { encoding: 'utf8' });
  assert.notEqual(eqFlag.status, 0, '--upstream=<missing> MUST fail closed instead of falling back to Mode 1');
  const unknownFlag = spawnSync(process.execPath, [HARNESS_BIN, 'absorb-audit', '--upstrem', '/tmp'], { encoding: 'utf8' });
  assert.notEqual(unknownFlag.status, 0, 'Unknown flag typo MUST fail closed');

  // CLI offline smoke test
  const cliRes = spawnSync(process.execPath, [HARNESS_BIN, 'absorb-audit', '--json'], { encoding: 'utf8' });
  assert.equal(cliRes.status, 0, cliRes.stderr);
  const parsed = JSON.parse(cliRes.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.repoCount, 34);

  // MCP tool #10 smoke test + strict validation + sensitive path & $HOME rejection
  const frames = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'harness_absorb_audit', arguments: {} } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'harness_absorb_audit', arguments: { upstream_dir: '/Users/demo/.ssh', repo: 'acme/x' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'harness_absorb_audit', arguments: { repo: 'obra/superpowers' } } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'harness_absorb_audit', arguments: { upstreamDir: '/tmp', repo: 'obra/superpowers' } } },
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'harness_absorb_audit', arguments: { upstream_dir: os.homedir(), repo: 'obra/superpowers' } } },
  ].map((f) => JSON.stringify(f)).join('\n') + '\n';
  const mcpRes = spawnSync(process.execPath, [MCP_BIN], { input: frames, encoding: 'utf8', timeout: 15_000 });
  assert.equal(mcpRes.status, 0, mcpRes.stderr);
  const out = mcpRes.stdout.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const auditPayload = JSON.parse(out[1].result.content[0].text);
  assert.equal(auditPayload.ok, true);
  assert.equal(auditPayload.repoCount, 34);
  assert.equal(out[2].error.code, -32602);
  assert.match(out[2].error.message, /Blocked sensitive path/);
  assert.equal(out[3].error.code, -32602);
  assert.equal(out[4].error.code, -32602);
  const homePayload = JSON.parse(out[5].result.content[0].text);
  assert.equal(homePayload.ok, false);
  assert.equal(homePayload.upstreamDir, undefined, 'MCP redactPaths must omit raw host path');
});

test('Pass-2 adversarial regressions: catch-all bypasses, ALL_UPSTREAM_EXCLUDED, viaMap claim, 3-pass specificity & multi-brace globs', () => {
  // 1. Comma-less brace followed by real brace group + mid-segment globstar_dir check
  const multiBrace = compileGlobMatcher('dir/{single}/file.{js,ts}');
  assert.equal(multiBrace.test('dir/{single}/file.js'), true);
  assert.equal(multiBrace.test('dir/{single}/file.ts'), true);
  assert.equal(multiBrace.test('dir/{single}/file.py'), false);
  const midSeg = compileGlobMatcher('foo**/bar');
  assert.equal(midSeg.test('foobar'), false);
  assert.equal(midSeg.test('foo/bar'), true);

  // 2. Catch-all exclusion variants (**/**, ***, {**,a}, **/*/**, **/*.*) rejected in BOTH Mode 1 & Mode 2
  const dir = makeTempFixture();
  const upDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-adv-up-'));
  try {
    fs.mkdirSync(path.join(upDir, 'skills', 'demo-skill'), { recursive: true });
    fs.writeFileSync(path.join(upDir, 'skills', 'demo-skill', 'SKILL.md'), 'line\n'.repeat(60), 'utf8');

    for (const sneaky of ['**/**', '***', '{**,a}', '**/*/**', '**/*.*']) {
      writeManifest(dir, [{
        id: 1,
        repo: 'acme/demo-repo',
        canonicalKey: 'github.com/acme/demo-repo',
        localTargets: ['workflows/harness-build/references/demo-skill'],
        requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 50 }],
        excludedPatterns: [{ pattern: sneaky, reason: 'Sneaky catch-all attempt' }],
      }]);
      const m1 = auditAbsorbManifest(dir);
      assert.equal(m1.ok, false, `Mode 1 MUST reject sneaky catch-all "${sneaky}"`);
      const m2 = auditUpstreamRepo(upDir, 'https://github.com/acme/demo-repo/', dir);
      assert.equal(m2.ok, false, `Mode 2 MUST reject sneaky catch-all "${sneaky}"`);
    }

    // 3. 100%-excluded vacuous PASS -> MUST FAIL with ALL_UPSTREAM_EXCLUDED
    writeManifest(dir, [{
      id: 1,
      repo: 'acme/demo-repo',
      canonicalKey: 'github.com/acme/demo-repo',
      localTargets: ['workflows/harness-build/references/demo-skill'],
      requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 50 }],
      excludedPatterns: [{ pattern: 'skills/demo-skill/**', reason: 'Excludes the only upstream skill' }],
    }]);
    const allExcl = auditUpstreamRepo(upDir, 'acme/demo-repo', dir);
    assert.equal(allExcl.ok, false);
    assert.ok(allExcl.errors.some((e) => e.includes('ALL_UPSTREAM_EXCLUDED')));

    // 4. viaMap unconditionally claims target so unmapped clone cannot double-claim it
    fs.mkdirSync(path.join(upDir, 'skills', 'mapped'), { recursive: true });
    fs.mkdirSync(path.join(upDir, 'skills', 'unabsorbed-clone'), { recursive: true });
    fs.writeFileSync(path.join(upDir, 'skills', 'mapped', 'SKILL.md'), 'mapped\n'.repeat(40), 'utf8');
    fs.writeFileSync(path.join(upDir, 'skills', 'unabsorbed-clone', 'mapped-full.md'), 'clone\n'.repeat(40), 'utf8');
    fs.writeFileSync(path.join(dir, 'workflows', 'harness-build', 'references', 'demo-skill', 'mapped-full.md'), 'mapped\n'.repeat(40), 'utf8');

    writeManifest(dir, [{
      id: 1,
      repo: 'acme/demo-repo',
      canonicalKey: 'github.com/acme/demo-repo',
      localTargets: ['workflows/harness-build/references/demo-skill'],
      requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/SKILL.md', minLines: 50 }],
      upstreamMap: { 'skills/mapped/SKILL.md': 'workflows/harness-build/references/demo-skill/mapped-full.md' },
      excludedPatterns: [],
    }]);
    const dupClaim = auditUpstreamRepo(upDir, 'acme/demo-repo', dir);
    assert.equal(dupClaim.ok, false);
    assert.ok(dupClaim.missing.some((m) => m.upstreamPath === 'skills/unabsorbed-clone/mapped-full.md'));

    // 5. 3-pass specificity prevents root SKILL.md & colliding basenames from stealing parent-matched targets
    const upSpec = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-spec-up-'));
    const kitSpec = makeTempFixture();
    try {
      fs.writeFileSync(path.join(upSpec, 'SKILL.md'), 'root\n'.repeat(50), 'utf8');
      fs.mkdirSync(path.join(upSpec, 'skills', 'alpha'), { recursive: true });
      fs.writeFileSync(path.join(upSpec, 'skills', 'alpha', 'SKILL.md'), 'alpha\n'.repeat(50), 'utf8');
      fs.mkdirSync(path.join(upSpec, 'skills', '000'), { recursive: true });
      fs.mkdirSync(path.join(upSpec, 'skills', 'aaa'), { recursive: true });
      fs.writeFileSync(path.join(upSpec, 'skills', '000', 'helper.py'), 'x=1\n'.repeat(40), 'utf8');
      fs.writeFileSync(path.join(upSpec, 'skills', 'aaa', 'helper.py'), 'y=2\n'.repeat(200), 'utf8');

      const base = path.join(kitSpec, 'workflows', 'harness-build', 'references', 'demo-skill');
      fs.mkdirSync(path.join(base, 'alpha'), { recursive: true });
      fs.mkdirSync(path.join(base, 'root-pkg'), { recursive: true });
      fs.mkdirSync(path.join(base, 'aaa'), { recursive: true });
      fs.mkdirSync(path.join(base, 'zzz'), { recursive: true });
      fs.rmSync(path.join(base, 'SKILL.md'));
      fs.writeFileSync(path.join(base, 'alpha', 'SKILL.md'), 'alpha\n'.repeat(50), 'utf8');
      fs.writeFileSync(path.join(base, 'root-pkg', 'SKILL.md'), 'root\n'.repeat(50), 'utf8');
      fs.writeFileSync(path.join(base, 'aaa', 'helper.py'), 'y=2\n'.repeat(200), 'utf8');
      fs.writeFileSync(path.join(base, 'zzz', 'helper.py'), 'x=1\n'.repeat(40), 'utf8');

      writeManifest(kitSpec, [{
        id: 1,
        repo: 'acme/demo-repo',
        canonicalKey: 'github.com/acme/demo-repo',
        localTargets: ['workflows/harness-build/references/demo-skill'],
        requiredFiles: [{ path: 'workflows/harness-build/references/demo-skill/root-pkg/SKILL.md', minLines: 40 }],
        excludedPatterns: [],
      }]);
      const specRes = auditUpstreamRepo(upSpec, 'https://github.com/acme/demo-repo/', kitSpec);
      assert.equal(specRes.ok, true, `Expected 3-pass specificity match PASS, got: ${specRes.errors.join('; ')}`);
      assert.equal(specRes.matched, 4);
    } finally {
      fs.rmSync(upSpec, { recursive: true, force: true });
      fs.rmSync(kitSpec, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(upDir, { recursive: true, force: true });
  }
});

test('harness absorb-audit --report --smoke produces Before-vs-After diff, grouped inventory & live script proof, and Universal Absorb hook mandates it', () => {
  const rep = generateAbsorbReport('affaan-m/ECC', ROOT, { base: '3797d7b', smoke: true });
  assert.equal(rep.ok, true, `Expected --report --smoke PASS, got: ${(rep.errors || []).join('; ')}`);
  assert.equal(rep.repo, 'affaan-m/ECC');
  assert.equal(rep.totalAbsorbedFiles, 179);
  assert.ok(rep.layers.length >= 12, `Expected >= 12 grouped layers, got ${rep.layers.length}`);
  assert.ok(rep.gitDiff && rep.gitDiff.addedFiles >= 179);
  assert.ok(rep.smokeResults.length >= 4, `Expected >= 4 live smoke scripts, got ${rep.smokeResults.length}`);
  assert.ok(rep.smokeResults.every((s) => s.ok && s.exitCode === 0));

  // Reject unsafe git --base argument injection
  const badBase = generateAbsorbReport('affaan-m/ECC', ROOT, { base: '--exec=sh' });
  assert.equal(badBase.ok, false);
  assert.match(badBase.errors[0], /Invalid --base/);

  // Permanent Universal Absorb hook must mandate README.md cartography + --report --smoke within 1500c
  const pre = precheckAbsorbInput('học repo https://github.com/example/brand-new-kit');
  const ctx = formatAbsorbHookContext(pre);
  assert.ok(ctx.length > 0 && ctx.length <= 1500, `Hook context length out of budget: ${ctx.length}`);
  assert.match(ctx, /README\.md/);
  assert.match(ctx, /--report <slug> --smoke/);
});
