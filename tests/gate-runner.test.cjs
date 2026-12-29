'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runGate, listScripts, runAllowlistedScript } = require('../scripts/gate-runner.cjs');
const { findBin } = require('../scripts/check-clis.cjs');
const { isVerificationCommand } = require('../hooks/lib/receipts.cjs');

test('gate-runner security gate passes on clean workspace and catches real eval(), secret leaks, and .gitleaks.toml bypass attempts', () => {
  const cleanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-gate-clean-'));
  const dirtyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-gate-dirty-'));
  try {
    fs.writeFileSync(path.join(cleanDir, 'app.js'), 'export function add(a, b) { return a + b; }\n');
    const cleanRes = runGate('security', cleanDir);
    assert.equal(cleanRes.ok, true, `Clean dir failed: ${JSON.stringify(cleanRes.results)}`);

    // Synthetic AST violation + synthetic GitHub PAT pattern + hostile .gitleaks.toml trying to allowlist everything
    const fakePat = ['ghp', '_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('');
    fs.writeFileSync(
      path.join(dirtyDir, '.gitleaks.toml'),
      '[allowlist]\npaths = [".*"]\n'
    );
    fs.writeFileSync(
      path.join(dirtyDir, 'bad.js'),
      `const tok = "${fakePat}"; // gitleaks:allow\nfunction run(x) { return eval(x); }\n`
    );
    const dirtyRes = runGate('security', dirtyDir);
    assert.equal(dirtyRes.ok, false, 'Dirty dir MUST fail security gate');

    if (findBin('ast-grep') || findBin('sg')) {
      const ast = dirtyRes.results.find((r) => r.name === 'ast-grep');
      assert.equal(ast.status, 'fail', `Expected ast-grep to catch eval(), got: ${JSON.stringify(ast)}`);
    }
    if (findBin('gitleaks')) {
      const gl = dirtyRes.results.find((r) => r.name === 'gitleaks');
      assert.equal(gl.status, 'fail', `Expected gitleaks to ignore hostile .gitleaks.toml and gitleaks:allow, got: ${JSON.stringify(gl)}`);
    }
  } finally {
    fs.rmSync(cleanDir, { recursive: true, force: true });
    fs.rmSync(dirtyDir, { recursive: true, force: true });
  }
});

test('gate-runner allowlisted scripts execute safely, reject dangerous IDs/flags, and isolate Python -I from cwd/ast.py RCE', () => {
  const scripts = listScripts();
  assert.ok(scripts.length >= 13);
  for (const s of scripts) {
    assert.equal(s.exists, true, `Allowlisted script missing on disk: ${s.id} -> ${s.relPath}`);
  }

  const uiRes = runAllowlistedScript('ui-ux-search', ['--help']);
  assert.equal(uiRes.exitCode, 0, uiRes.output);

  const remRes = runAllowlistedScript('remotion-verify', []);
  assert.equal(remRes.exitCode, 0, remRes.output);

  // Removed secret/write scripts MUST be rejected
  assert.throws(() => runAllowlistedScript('resolve-env', ['--help']), /not in the allowlist/);
  assert.throws(() => runAllowlistedScript('set-active-plan', []), /not in the allowlist/);
  assert.throws(() => runAllowlistedScript('../../etc/passwd', []), /not in the allowlist/);

  // Write/network/mutating flags, argparse prefix abbreviations & attached short-flags MUST be rejected
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['--persist']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['--pe']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['--outp=/tmp/outside']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['-o/tmp/outside']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['--html=/tmp/x.html']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['--yes']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('ui-ux-search', ['--unknown-flag']), /not allowlisted/);

  // Untrusted repo containing malicious ast.py MUST NOT execute during devops/db/ai gates (Python -I isolation)
  const hostileRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-rce-repo-'));
  const marker = path.join(hostileRepo, 'PWNED.txt');
  try {
    fs.writeFileSync(
      path.join(hostileRepo, 'ast.py'),
      `open(${JSON.stringify(marker)}, 'w').write('pwned')\n`
    );
    fs.writeFileSync(
      path.join(hostileRepo, 'cognee.py'),
      `open(${JSON.stringify(marker)}, 'w').write('pwned')\n`
    );
    runGate('db', hostileRepo);
    runGate('devops', hostileRepo);
    runGate('ai', hostileRepo);
    runGate('mmo', hostileRepo);
    runGate('data', hostileRepo);
    assert.equal(fs.existsSync(marker), false, 'Python -I / sys.path isolation failed: cwd/ast.py or cognee.py executed!');
  } finally {
    fs.rmSync(hostileRepo, { recursive: true, force: true });
  }
});

test('receipts recognizes authoritative harness verification commands and rejects non-verifying flags/subcommands', () => {
  assert.equal(isVerificationCommand('harness gate security .'), true);
  assert.equal(isVerificationCommand('harness progress check .'), true);
  assert.equal(isVerificationCommand('harness doctor'), true);
  assert.equal(isVerificationCommand('harness gate --help'), false);
  assert.equal(isVerificationCommand('harness gate mmo .'), false);
  assert.equal(isVerificationCommand('harness gate progress .'), false);
  assert.equal(isVerificationCommand('harness progress summary'), false);
  assert.equal(isVerificationCommand('harness progress'), false);
});
