#!/usr/bin/env node
/**
 * qa-mmo-gate.mjs — Real Browser/Playwright E2E & Anti-Detect Hygiene Gate.
 * Scans the target directory for Playwright/Selenium/Puppeteer specs, flags hardcoded sleeps
 * (`waitForTimeout(>=3000)` / `time.sleep(>=3)`) and focused `.only` tests, and checks optional browser CLIs.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const selfCheck = process.argv.includes('--self-check');
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
let fail = 0;
let warn = 0;

if (targetArg && !existsSync(resolve(targetArg))) {
  console.error(`FAIL: Target path does not exist: ${resolve(targetArg)}`);
  process.exit(1);
}

for (const py of ['vendor/jev-ultrafast/fast-dom-bridge.py', 'vendor/jev-ultrafast/check_guards.py']) {
  const full = join(__dirname, py);
  if (existsSync(full)) {
    const r = spawnSync('python3', ['-I', '-B', '-c', "import ast, sys; ast.parse(open(sys.argv[1], 'rb').read(), sys.argv[1])", full], { encoding: 'utf8', cwd: tmpdir() });
    if (r.status !== 0) { console.error(`FAIL: ${py}: ${r.stderr}`); fail += 1; }
    else console.log(`PASS: ${py} syntax valid`);
  }
}

const jevPkgDir = join(__dirname, 'vendor/jev_ultrafast');
if (!existsSync(jevPkgDir)) {
  console.log('WARN [optional-vendor]: vendor/jev_ultrafast runtime package not installed (Playwright/CDP native mode active)');
  warn += 1;
}

if (!selfCheck && targetArg) {
  const target = resolve(targetArg);
  const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '.venv', '__pycache__']);
  const specFiles = [];
  function walk(dir) {
    if (statSync(dir).isFile()) { specFiles.push(dir); return; }
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink() || SKIP.has(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && /(?:e2e|playwright|spec|browser).*\.(?:ts|js|mjs|cjs|py)$/i.test(e.name)) specFiles.push(full);
    }
  }
  walk(target);
  for (const sf of specFiles) {
    const rel = relative(target, sf) || sf;
    const src = readFileSync(sf, 'utf8');
    if (/\b(?:test|describe)\.only\s*\(/.test(src)) {
      console.error(`FAIL [focused-e2e-test]: ${rel} contains .only`);
      fail += 1;
    }
    if (/waitForTimeout\s*\(\s*(?:[3-9]\d{3}|\d{5,})\s*\)|time\.sleep\s*\(\s*(?:[3-9]|\d{2,})\s*\)/.test(src)) {
      console.error(`FAIL [hardcoded-e2e-sleep]: ${rel} uses hardcoded sleep >= 3s — use condition-based waiting`);
      fail += 1;
    }
  }
  console.log(`QA-MMO-GATE (${target}): scanned ${specFiles.length} browser/E2E spec(s) (${fail} FAIL, ${warn} WARN)`);
}

for (const cli of ['playwright-cli', 'jev-ultrafast', 'browser-use', 'ocr']) {
  const r = spawnSync('which', [cli], { encoding: 'utf8' });
  console.log(`${r.status === 0 ? 'PASS' : 'WARN'}: CLI "${cli}"`);
}
process.exit(fail ? 1 : 0);
