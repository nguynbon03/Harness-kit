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

test('gate-runner allowlisted scripts execute safely, reject dangerous IDs/flags/subcommands, and isolate Python -I from cwd/ast.py RCE', () => {
  const scripts = listScripts();
  assert.equal(scripts.length, 36, `Expected 36 allowlisted scripts, got ${scripts.length}`);
  for (const s of scripts) {
    assert.equal(s.exists, true, `Allowlisted script missing on disk: ${s.id} -> ${s.relPath}`);
  }

  const uiRes = runAllowlistedScript('ui-ux-search', ['--help']);
  assert.equal(uiRes.exitCode, 0, uiRes.output);

  const remRes = runAllowlistedScript('remotion-verify', []);
  assert.equal(remRes.exitCode, 0, remRes.output);

  const presetsRes = runAllowlistedScript('design-md-presets', ['--list']);
  assert.equal(presetsRes.exitCode, 0, presetsRes.output);

  const maskaraRes = runAllowlistedScript('factory-maskara-scan', ['--self-check']);
  assert.equal(maskaraRes.exitCode, 0, maskaraRes.output);

  // Removed secret/write/RCE scripts MUST be rejected
  assert.throws(() => runAllowlistedScript('resolve-env', ['--help']), /not in the allowlist/);
  assert.throws(() => runAllowlistedScript('set-active-plan', []), /not in the allowlist/);
  assert.throws(() => runAllowlistedScript('unslop-gate-status', []), /not in the allowlist/);
  assert.throws(() => runAllowlistedScript('../../etc/passwd', []), /not in the allowlist/);

  // Positional write subcommands & expanded mutating/network flags MUST be blocked
  assert.throws(() => runAllowlistedScript('design-md-presets', ['vercel']), /Blocked subcommand/);
  assert.throws(() => runAllowlistedScript('design-md-presets', ['--list', '--force']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('factory-maskara-scan', ['redact', 'a.txt']), /Blocked subcommand/);
  assert.throws(() => runAllowlistedScript('unslop-text', ['apply', 'a.md']), /Blocked subcommand/);
  assert.throws(() => runAllowlistedScript('unslop-text', ['begin', 'a.md']), /Blocked subcommand/);
  assert.throws(() => runAllowlistedScript('sloplint', ['--before']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('sloplint', ['--render']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('sloplint', ['--url=http://127.0.0.1']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('cf-validate-findings', ['--unsafe-open']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('session-metrics-read', ['--compare-run']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('session-metrics-read', ['--refresh-pricing']), /Blocked write\/network flag/);
  assert.throws(() => runAllowlistedScript('harness2-provenance', ['extra']), /Too many arguments/);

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

test('gate-runner fe domain gate passes clean FE, catches layout-thrash motion, and skips non-FE backend repos cleanly', () => {
  const cleanFe = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-fe-clean-'));
  const dirtyFe = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-fe-dirty-'));
  const backendOnly = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-fe-be-'));
  try {
    fs.writeFileSync(
      path.join(cleanFe, 'index.html'),
      '<!doctype html><html lang="en"><head><title>App</title></head><body><main><h1>Order Book</h1><button type="button">Submit</button></main></body></html>\n'
    );
    fs.writeFileSync(
      path.join(cleanFe, 'styles.css'),
      [
        ':root { --focus-ring: #0f172a; }',
        'html, body { overflow-x: clip; }',
        '.btn { transition: transform 150ms ease, opacity 150ms ease; }',
        '.btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }',
        '@media (prefers-reduced-motion: reduce) { .btn { transition: none; } }',
      ].join('\n') + '\n'
    );
    fs.writeFileSync(
      path.join(cleanFe, 'DESIGN.md'),
      '# Design System\n\nIntentional Swiss technical grid typography and spacing tokens for production UI.\n'
    );
    const cleanRes = runGate('fe', cleanFe);
    assert.equal(cleanRes.ok, true, `Clean FE failed: ${JSON.stringify(cleanRes.results)}`);
    assert.equal(cleanRes.results.find((r) => r.name === 'sloplint').status, 'pass');
    assert.equal(cleanRes.results.find((r) => r.name === 'motion-verify').status, 'pass');
    assert.equal(cleanRes.results.find((r) => r.name === 'design-md-verify').status, 'pass');

    fs.writeFileSync(
      path.join(dirtyFe, 'bad.css'),
      '.box { transition: width 300ms ease; }\n@keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }\n'
    );
    const dirtyRes = runGate('fe', dirtyFe);
    assert.equal(dirtyRes.ok, false, 'Layout-thrash CSS + missing focus-visible/reduced-motion MUST fail FE gate');
    assert.equal(dirtyRes.results.find((r) => r.name === 'sloplint').status, 'fail');
    assert.equal(dirtyRes.results.find((r) => r.name === 'motion-verify').status, 'fail');

    fs.writeFileSync(path.join(backendOnly, 'worker.py'), 'def main():\n    return 42\n');
    const beRes = runGate('fe', backendOnly);
    assert.equal(beRes.ok, true, `Backend-only dir must not false-fail FE gate: ${JSON.stringify(beRes.results)}`);
    assert.equal(beRes.results.find((r) => r.name === 'sloplint').status, 'skip');
    assert.equal(beRes.results.find((r) => r.name === 'design-md-verify').status, 'skip');
  } finally {
    fs.rmSync(cleanFe, { recursive: true, force: true });
    fs.rmSync(dirtyFe, { recursive: true, force: true });
    fs.rmSync(backendOnly, { recursive: true, force: true });
  }
});

test('receipts recognizes authoritative harness verification commands and rejects non-verifying flags/subcommands', () => {
  assert.equal(isVerificationCommand('harness gate security .'), true);
  assert.equal(isVerificationCommand('harness gate fe .'), false);
  assert.equal(isVerificationCommand('harness progress check .'), true);
  assert.equal(isVerificationCommand('harness doctor'), true);
  assert.equal(isVerificationCommand('harness gate --help'), false);
  assert.equal(isVerificationCommand('harness gate mmo .'), false);
  assert.equal(isVerificationCommand('harness gate progress .'), false);
  assert.equal(isVerificationCommand('harness progress summary'), false);
  assert.equal(isVerificationCommand('harness progress'), false);
});
