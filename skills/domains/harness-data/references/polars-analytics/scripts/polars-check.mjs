#!/usr/bin/env node
/**
 * polars-check.mjs — Real Polars / DataFrame Anti-Loop & Lazy-Pushdown Auditor.
 * Fails (exit 1) if Python analytics scripts use slow row-by-row `.iterrows()` or `.apply(..., axis=1)`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const target = resolve(process.argv[2] || process.cwd());
const SKIP = new Set(['.git', 'node_modules', 'vendor', '__pycache__', '.venv']);
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  if (!statSync(dir).isDirectory()) return target.endsWith('.py') ? [target] : [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink() || SKIP.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.isFile() && e.name.endsWith('.py')) out.push(full);
  }
  return out;
}

const pyFiles = walk(target);
let failures = 0;
for (const f of pyFiles) {
  const rel = relative(target, f) || f;
  const src = readFileSync(f, 'utf8');
  if (/\.iterrows\s*\(/.test(src)) {
    console.error(`  FAIL: ${rel} uses slow Python row loop .iterrows() — replace with vectorized Polars expressions`);
    failures += 1;
  }
  if (/\.apply\s*\([^)]*axis\s*=\s*1/.test(src)) {
    console.error(`  FAIL: ${rel} uses slow row-wise .apply(axis=1) — replace with pl.when().then()`);
    failures += 1;
  }
}

console.log(`POLARS-GATE (${target}): scanned ${pyFiles.length} .py file(s) -> ${failures === 0 ? 'PASS' : `FAIL (${failures})`}`);
process.exit(failures === 0 ? 0 : 1);
