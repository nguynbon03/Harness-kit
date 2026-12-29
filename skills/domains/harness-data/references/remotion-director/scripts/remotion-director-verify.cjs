#!/usr/bin/env node
/**
 * remotion-director-verify.cjs — Real Remotion Composition Purity & Frame-Sync Gate.
 * Fails (exit 1) if Remotion scene files use non-deterministic `Math.random()` or CSS `transition:` instead of `useCurrentFrame()`.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const target = path.resolve(process.argv[2] || process.cwd());
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build']);
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  if (!fs.statSync(dir).isDirectory()) return [dir];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(tsx|jsx|ts|js)$/.test(e.name)) out.push(full);
  }
  return out;
}

let failures = 0;
let remotionFiles = 0;
for (const f of walk(target)) {
  const src = fs.readFileSync(f, 'utf8');
  if (!/from\s+['"]@?remotion(?:\/[^'"]+)?['"]/.test(src)) continue;
  remotionFiles += 1;
  const rel = path.relative(target, f);
  if (/\bMath\.random\s*\(/.test(src)) {
    console.error(`  FAIL: ${rel} uses non-deterministic Math.random() inside Remotion composition (use random(seed))`);
    failures += 1;
  }
  if (/\bDate\.now\s*\(/.test(src)) {
    console.error(`  FAIL: ${rel} uses non-deterministic Date.now() inside Remotion composition (drive timing via useCurrentFrame)`);
    failures += 1;
  }
  if (/transition\s*:\s*['"`][^'"`]+['"`]|\bclassName\s*=\s*['"`][^'"`]*\btransition(?:-[a-z]+)?\b/.test(src)) {
    console.error(`  FAIL: ${rel} uses CSS/Tailwind transition inside Remotion scene (drive animations via useCurrentFrame/spring)`);
    failures += 1;
  }
}

console.log(`[remotion-director-verify] Scanned ${remotionFiles} Remotion scene(s) -> ${failures === 0 ? 'PASS' : `FAIL (${failures})`}`);
process.exit(failures === 0 ? 0 : 1);
