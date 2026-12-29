'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runGate, listScripts, runAllowlistedScript } = require('../scripts/gate-runner.cjs');
const { findBin } = require('../scripts/check-clis.cjs');
const { isVerificationCommand } = require('../hooks/lib/receipts.cjs');

test('gate-runner security gate passes on clean workspace and catches real eval() + secret leaks', () => {
  const cleanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-gate-clean-'));
  const dirtyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-gate-dirty-'));
  try {
    fs.writeFileSync(path.join(cleanDir, 'app.js'), 'export function add(a, b) { return a + b; }\n');
    const cleanRes = runGate('security', cleanDir);
    assert.equal(cleanRes.ok, true, `Clean dir failed: ${JSON.stringify(cleanRes.results)}`);

    // Synthetic AST violation + synthetic GitHub PAT pattern (constructed dynamically so test file itself stays clean)
    const fakePat = ['ghp', '_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('');
    fs.writeFileSync(
      path.join(dirtyDir, 'bad.js'),
      `const tok = "${fakePat}";\nfunction run(x) { return eval(x); }\n`
    );
    const dirtyRes = runGate('security', dirtyDir);
    assert.equal(dirtyRes.ok, false, 'Dirty dir MUST fail security gate');

    if (findBin('ast-grep') || findBin('sg')) {
      const ast = dirtyRes.results.find((r) => r.name === 'ast-grep');
      assert.equal(ast.status, 'fail', `Expected ast-grep to catch eval(), got: ${JSON.stringify(ast)}`);
    }
    if (findBin('gitleaks')) {
      const gl = dirtyRes.results.find((r) => r.name === 'gitleaks');
      assert.equal(gl.status, 'fail', `Expected gitleaks to catch synthetic token, got: ${JSON.stringify(gl)}`);
    }
  } finally {
    fs.rmSync(cleanDir, { recursive: true, force: true });
    fs.rmSync(dirtyDir, { recursive: true, force: true });
  }
});

test('gate-runner allowlisted scripts execute safely and reject unknown IDs', () => {
  const scripts = listScripts();
  assert.ok(scripts.length >= 15);
  for (const s of scripts) {
    assert.equal(s.exists, true, `Allowlisted script missing on disk: ${s.id} -> ${s.relPath}`);
  }

  const envRes = runAllowlistedScript('resolve-env', ['--help']);
  assert.equal(envRes.exitCode, 0, envRes.output);

  const remRes = runAllowlistedScript('remotion-verify', []);
  assert.equal(remRes.exitCode, 0, remRes.output);

  assert.throws(() => runAllowlistedScript('../../etc/passwd', []), /not in the allowlist/);
});

test('receipts recognizes harness gate & harness progress as authoritative verification commands', () => {
  assert.equal(isVerificationCommand('harness gate security .'), true);
  assert.equal(isVerificationCommand('harness progress check .'), true);
});
