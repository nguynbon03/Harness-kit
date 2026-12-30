#!/usr/bin/env node
/**
 * career-ops-check-syntax.mjs — Zero-dependency syntax linter for repository .mjs scripts.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] || join(__dirname, '..', '..', '..', '..'));
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.venv', '__pycache__']);

function collectMjsFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectMjsFiles(full, acc);
    else if (entry.isFile() && entry.name.endsWith('.mjs')) acc.push(full);
  }
  return acc;
}

const files = collectMjsFiles(root);
let failed = 0;
for (const file of files) {
  const r = spawnSync(process.execPath, ['--check', '--', file], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed += 1;
    console.error(`FAIL ${file.slice(root.length + 1)}: ${(r.stderr || '').trim()}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} file(s) failed syntax check.`);
  process.exit(1);
}
console.log(`PASS: ${files.length} .mjs files passed syntax check.`);
