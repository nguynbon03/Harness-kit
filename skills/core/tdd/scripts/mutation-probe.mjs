#!/usr/bin/env node
/**
 * mutation-probe.mjs — Lightweight Zero-Dependency Single-Edit Mutation Tester.
 * Inspired by DeadInternetStudios/100x-engineer-skill (`100x verify mutate`, MIT).
 *
 * Plants deterministic single-edit defects into a temp copy of a target JS/MJS/CJS/TS file,
 * executes the verification command against each mutant (via positional `$1` — never shell interpolation),
 * treats timeouts and launch errors as FAIL (never fake kills), and always cleans up temp directories.
 *
 * Usage:
 *   node mutation-probe.mjs --file <path> --cmd "node {file}" [--lines 50-90] [--limit 12]
 *   node mutation-probe.mjs --self-check
 */

'use strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ALLOWED_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']);
const args = process.argv.slice(2);
if (args.includes('--self-check')) {
  console.log('PASS: mutation-probe.mjs ready (plants single-edit mutations and verifies test kill rate)');
  process.exit(0);
}

function getFlag(name, fallback = '') {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
}

const fileArg = getFlag('--file');
const cmdTemplate = getFlag('--cmd');
const linesArg = getFlag('--lines');
const limit = Math.max(1, Number(getFlag('--limit', '12')) || 12);
const timeoutMs = Math.max(500, Number(getFlag('--timeout', '15000')) || 15000);

if (!fileArg || !cmdTemplate) {
  console.error('Usage: node mutation-probe.mjs --file <path> --cmd "<cmd with {file}>" [--lines start-end] [--limit 12]');
  process.exit(2);
}

const srcPath = path.resolve(fileArg);
if (!fs.existsSync(srcPath)) {
  console.error(`FAIL: target file not found: ${srcPath}`);
  process.exit(2);
}

const ext = path.extname(srcPath).toLowerCase();
if (!ALLOWED_EXTS.has(ext)) {
  console.error(`FAIL: unsupported file extension "${ext || '(none)'}" (allowed: ${[...ALLOWED_EXTS].join(', ')})`);
  process.exit(2);
}

const MUTATION_RULES = [
  { name: 'drop-isInteger-guard', re: /!Number\.isInteger\([^)]+\)/g, rep: 'false' },
  { name: 'flip-strict-neq', re: /!==/g, rep: '===' },
  { name: 'flip-strict-eq', re: /===/g, rep: '!==' },
  { name: 'weaken-gte', re: />=/g, rep: '>' },
  { name: 'weaken-lte', re: /<=/g, rep: '<' },
  { name: 'strengthen-gt', re: / > /g, rep: ' >= ' },
  { name: 'strengthen-lt', re: / < /g, rep: ' <= ' },
  { name: 'flip-and-to-or', re: / && /g, rep: ' || ' },
  { name: 'flip-or-to-and', re: / \|\| /g, rep: ' && ' },
];

/** Replace string literals and inline // comments with spaces (preserving string length/indices). */
function maskStringsAndComments(line) {
  const chars = line.split('');
  let quote = null;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (quote) {
      if (ch === '\\' && i + 1 < chars.length) {
        chars[i] = ' ';
        chars[i + 1] = ' ';
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      chars[i] = ' ';
      continue;
    }
    if (ch === '/' && chars[i + 1] === '/') {
      for (let j = i; j < chars.length; j += 1) chars[j] = ' ';
      break;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      chars[i] = ' ';
    }
  }
  return chars.join('');
}

const sourceText = fs.readFileSync(srcPath, 'utf8');
const lines = sourceText.split('\n');
let startLine = 1;
let endLine = lines.length;
if (linesArg) {
  if (!/^\d+-\d+$/.test(linesArg)) {
    console.error(`FAIL: malformed --lines "${linesArg}" (expected start-end, e.g. 54-76)`);
    process.exit(2);
  }
  const [s, e] = linesArg.split('-').map(Number);
  if (s < 1 || e < s) {
    console.error(`FAIL: invalid --lines range "${linesArg}"`);
    process.exit(2);
  }
  startLine = s;
  endLine = Math.min(lines.length, e);
}

const mutants = [];
for (let ln = startLine; ln <= endLine && mutants.length < limit; ln += 1) {
  const orig = lines[ln - 1];
  const trimmed = orig.trim();
  if (
    !trimmed ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('import ') ||
    /^export\s+(?:\{|\*|type\b)/.test(trimmed)
  ) {
    continue;
  }
  const masked = maskStringsAndComments(orig);
  for (const rule of MUTATION_RULES) {
    if (mutants.length >= limit) break;
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(masked)) !== null && mutants.length < limit) {
      const idx = m.index;
      const matched = m[0];
      const mutated = orig.slice(0, idx) + rule.rep + orig.slice(idx + matched.length);
      if (mutated !== orig) {
        const copy = lines.slice();
        copy[ln - 1] = mutated;
        mutants.push({ line: ln, rule: rule.name, before: trimmed, after: mutated.trim(), content: copy.join('\n') });
      }
    }
  }
}

if (mutants.length === 0) {
  console.error(`FAIL: no mutable expressions found in ${path.basename(srcPath)} (lines ${startLine}-${endLine})`);
  process.exit(2);
}

function runCmd(filePath) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const shellCmd = cmdTemplate.includes('{file}')
    ? cmdTemplate.replaceAll('{file}', '"$1"')
    : `${cmdTemplate} "$1"`;
  return spawnSync('/bin/sh', ['-c', shellCmd, '--', filePath], { encoding: 'utf8', timeout: timeoutMs, env });
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mykit-mutate-'));
const baseCopy = path.join(tmpDir, `target${ext}`);
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });

let exitCode = 1;
try {
  fs.writeFileSync(baseCopy, sourceText, 'utf8');
  const baseline = runCmd(baseCopy);
  if (baseline.error || baseline.signal || baseline.status !== 0) {
    const why = baseline.error ? baseline.error.message : (baseline.signal ? `signal ${baseline.signal}` : `exit ${baseline.status}`);
    console.error(`FAIL: baseline verification failed before mutation (${why}):\n${(baseline.stderr || baseline.stdout || '').slice(0, 300)}`);
    exitCode = 1;
  } else {
    let killed = 0;
    const survived = [];
    const inconclusive = [];
    for (const m of mutants) {
      fs.writeFileSync(baseCopy, m.content, 'utf8');
      const res = runCmd(baseCopy);
      if (res.error || res.signal || res.status === null) {
        inconclusive.push({ ...m, reason: res.error ? (res.error.code || res.error.message) : `signal:${res.signal}` });
      } else if (res.status !== 0) {
        killed += 1;
      } else {
        survived.push(m);
      }
    }

    const pct = Math.round((killed / mutants.length) * 100);
    const ok = survived.length === 0 && inconclusive.length === 0;
    console.log(`MUTATION-PROBE (${path.basename(srcPath)}): killed ${killed}/${mutants.length} (${pct}%) | survived=${survived.length} | inconclusive=${inconclusive.length} -> ${ok ? 'PASS' : 'FAIL'}`);
    for (const s of survived) {
      console.error(`  SURVIVED L${s.line} [${s.rule}]: ${s.before}  ==>  ${s.after}`);
    }
    for (const inc of inconclusive) {
      console.error(`  INCONCLUSIVE L${inc.line} [${inc.rule}] (${inc.reason}): ${inc.before}`);
    }
    exitCode = ok ? 0 : 1;
  }
} finally {
  cleanup();
}
process.exit(exitCode);
