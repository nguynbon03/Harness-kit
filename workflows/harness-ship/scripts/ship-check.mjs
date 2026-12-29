#!/usr/bin/env node
/**
 * ship-check.mjs — Real Pre-Ship Release Gate (gstack /ship style).
 * Fails (exit 1) on merge conflict markers, tracked `.env` files, `debugger;` statements, or `.only` test leaks.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const prIdx = process.argv.indexOf('--pr-body');
if (prIdx !== -1) {
  const prFile = process.argv[prIdx + 1];
  if (!prFile || !existsSync(resolve(prFile))) {
    console.error('FAIL: --pr-body requires an existing Markdown file');
    process.exit(1);
  }
  const rawBody = readFileSync(resolve(prFile), 'utf8');
  let fence = null;
  const body = rawBody.split(/\r?\n/).filter((ln) => {
    const m = ln.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!fence) {
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) { fence = { ch: m[1][0], len: m[1].length }; return false; }
      return true;
    }
    if (m && m[1][0] === fence.ch && m[1].length >= fence.len && m[2].trim() === '') fence = null;
    return false;
  }).join('\n');
  let prFailures = 0;
  if (!/^##\s+Summary\b/im.test(body)) { console.error('FAIL: PR body missing "## Summary"'); prFailures += 1; }
  const evSec = `\n${body}`.split(/\r?\n##\s+/).find((s) => /^Evidence\b/i.test(s)) || '';
  const hasBeforeAfterProse = /\*\*Before:\*\*/i.test(evSec) && /\*\*After:\*\*/i.test(evSec);
  const tblMatch = evSec.match(/^\|\s*Before\s*\|\s*After\s*\|[ \t]*\r?\n\|[ \t:-]+\|[ \t:-]+\|[ \t]*\r?\n(\|[^\n]+\|)/im);
  const dataCells = tblMatch ? tblMatch[1].split('|').slice(1, -1) : [];
  const hasBeforeAfterTable = dataCells.length >= 2 && dataCells.every((c) => /[A-Za-z0-9\u00C0-\u1EF9]/.test(c) && !/^[ \t:-]+$/.test(c));
  if (!evSec || (!hasBeforeAfterProse && !hasBeforeAfterTable)) {
    console.error('FAIL: PR body "## Evidence" must include "**Before:**"/"**After:**" or a populated "| Before | After |" table');
    prFailures += 1;
  }
  if (!/\*\*Door:\*\*\s*(?:one-way|two-way)\b/i.test(body)) {
    console.error('FAIL: PR body missing "**Door:** one-way" or "**Door:** two-way"');
    prFailures += 1;
  }
  if (!/\*\*Blast Radius:\*\*\s*\S+/i.test(body)) {
    console.error('FAIL: PR body missing "**Blast Radius:** <scope>"');
    prFailures += 1;
  }
  console.log(`SHIP-GATE --pr-body (${prFile}): blockers=${prFailures} -> ${prFailures === 0 ? 'PASS' : 'FAIL'}`);
  process.exit(prFailures === 0 ? 0 : 1);
}

const target = resolve(process.argv[2] || process.cwd());
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '__pycache__']);
let failures = 0;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  if (!statSync(dir).isDirectory()) return [dir];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(js|cjs|mjs|ts|tsx|jsx|php|py|vue|svelte)$/.test(e.name)) out.push(full);
  }
  return out;
}

const onlyRe = new RegExp(`\\b(?:it|test|describe)\\.${'only'}\\s*\\(`);
for (const f of walk(target)) {
  const rel = relative(target, f);
  const src = readFileSync(f, 'utf8');
  if (/^(?:<{7}|={7}|>{7})\s/m.test(src)) {
    console.error(`  FAIL: ${rel} contains unresolved git merge conflict marker`);
    failures += 1;
  }
  if (/^\s*debugger\s*;/m.test(src)) {
    console.error(`  FAIL: ${rel} contains stray debugger; statement`);
    failures += 1;
  }
  if (/\.(test|spec)\./.test(f) && onlyRe.test(src)) {
    console.error(`  FAIL: ${rel} contains focused .only test`);
    failures += 1;
  }
}

const gitTrackedEnv = spawnSync('git', ['-C', target, 'ls-files', '.env', '.env.local', '.env.production'], { encoding: 'utf8' });
if (gitTrackedEnv.status === 0 && (gitTrackedEnv.stdout || '').trim()) {
  console.error(`  FAIL: Secret env file is tracked in git: ${gitTrackedEnv.stdout.trim()}`);
  failures += 1;
}

const gitStatus = spawnSync('git', ['-C', target, 'status', '--short'], { encoding: 'utf8' });
const dirtyCount = gitStatus.status === 0 ? (gitStatus.stdout || '').trim().split('\n').filter(Boolean).length : 0;
console.log(`SHIP-GATE (${target}): dirtyFiles=${dirtyCount} | blockers=${failures} -> ${failures === 0 ? 'PASS' : 'FAIL'}`);
process.exit(failures === 0 ? 0 : 1);
