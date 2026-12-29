#!/usr/bin/env node
/**
 * media-memory-gate.mjs — Real Media-Studio, CapCut Draft & HyperFrames Safety Gate.
 * Verifies bundled Python/JS engines, runs capcut-hyperframes-guard.mjs on target projects when
 * CapCut drafts or HyperFrames compositions exist, and executes guard unit tests cleanly.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SUBPROCESS_TIMEOUT_MS = 30_000;
const selfCheck = process.argv.includes('--self-check');
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
let fail = 0;

if (targetArg && !selfCheck && !existsSync(resolve(targetArg))) {
  console.error(`FAIL: Target path does not exist: ${resolve(targetArg)}`);
  process.exit(1);
}

for (const py of ['vendor/ffmpeg/silence.py', 'vendor/ffmpeg/sync.py', 'vendor/ffmpeg/waveform.py', 'vendor/bridgespeak/speak.py']) {
  const full = join(__dirname, py);
  if (existsSync(full)) {
    const r = spawnSync(
      'python3',
      ['-I', '-B', '-c', "import ast, sys\nwith open(sys.argv[1], 'rb') as f:\n    ast.parse(f.read(), sys.argv[1])", full],
      { encoding: 'utf8', timeout: SUBPROCESS_TIMEOUT_MS, cwd: tmpdir() }
    );
    if (r.status !== 0 || r.error) {
      fail += 1;
      console.error(`FAIL: ${py} syntax check failed: ${r.error?.message || r.stderr || r.stdout}`);
    } else {
      console.log(`PASS: ${py} syntax ok`);
    }
  }
}

const guardScript = join(__dirname, 'capcut-hyperframes-guard.mjs');
if (!existsSync(guardScript)) {
  fail += 1;
  console.error('FAIL: missing required capcut-hyperframes-guard.mjs');
} else {
  const g = spawnSync(process.execPath, [guardScript, '--self-check'], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT_MS,
  });
  if (g.status !== 0 || g.error) {
    fail += 1;
    console.error(`FAIL: capcut-hyperframes-guard.mjs --self-check failed: ${g.error?.message || g.stderr || g.stdout}`);
  } else {
    console.log(g.stdout.trim());
  }

  // If caller passed a target directory/file containing CapCut draft JSON or HyperFrames composition, audit it for real
  if (targetArg && !selfCheck) {
    const targetPath = resolve(targetArg);
    const isDir = statSync(targetPath).isDirectory();
    const entries = isDir ? readdirSync(targetPath) : [targetPath];
    const hasCapCut = entries.some((e) => /draft_content\.json|draft_info\.json/i.test(e));
    const hasHyperFrames = entries.some((e) => /composition\.html|hyperframes\.json/i.test(e));
    if (hasCapCut) {
      const capTarget = isDir ? targetPath : dirname(targetPath);
      const r = spawnSync(process.execPath, [guardScript, '--capcut', capTarget], { encoding: 'utf8', timeout: SUBPROCESS_TIMEOUT_MS });
      if (r.status !== 0 || r.error) { fail += 1; console.error(`FAIL [capcut-guard]: ${(r.error?.message || r.stderr || r.stdout || 'unknown error').trim()}`); }
      else console.log(`PASS [capcut-guard]: ${capTarget}`);
    }
    if (hasHyperFrames) {
      const hfTarget = isDir ? targetPath : dirname(targetPath);
      const r = spawnSync(process.execPath, [guardScript, '--hyperframes', hfTarget], { encoding: 'utf8', timeout: SUBPROCESS_TIMEOUT_MS });
      if (r.status !== 0 || r.error) { fail += 1; console.error(`FAIL [hyperframes-guard]: ${(r.error?.message || r.stderr || r.stdout || 'unknown error').trim()}`); }
      else console.log(`PASS [hyperframes-guard]: ${hfTarget}`);
    }
  }
}

const guardTest = join(__dirname, '__tests__', 'capcut-hyperframes-guard.test.mjs');
if (existsSync(guardTest)) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.NODE_TEST_CONTEXT;
  const t = spawnSync(process.execPath, ['--test', guardTest], {
    env: cleanEnv,
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT_MS,
  });
  if (t.status !== 0 || t.error) {
    fail += 1;
    console.error(`FAIL: capcut-hyperframes-guard.test.mjs failed:\n${t.error?.message || t.stderr || t.stdout}`);
  } else {
    console.log('PASS: capcut-hyperframes-guard.test.mjs unit suite ok');
  }
}

const ff = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8', timeout: 5_000 });
console.log(`${ff.status === 0 && !ff.error ? 'PASS' : 'WARN'}: CLI "ffmpeg"`);
process.exit(fail ? 1 : 0);
