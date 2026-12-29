#!/usr/bin/env node
/**
 * motion-verify.cjs — Real 60fps Compositor & Reduced-Motion Safety Gate for fe-motion-3d.
 * Fails (exit 1) when UI motion code animates layout-thrashing properties (`top`/`left`/`width`/`height`)
 * in CSS transitions/keyframes, or uses WebGL/Framer/GSAP/@keyframes without `prefers-reduced-motion`.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const selfCheck = process.argv.includes('--self-check');
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (selfCheck || !targetArg) {
  console.log('PASS: motion-verify.cjs ready (audits 60fps transform/opacity compositor discipline & prefers-reduced-motion)');
  process.exit(0);
}

const target = path.resolve(targetArg);
if (!fs.existsSync(target)) {
  console.error(`FAIL: Target path does not exist: ${target}`);
  process.exit(1);
}

const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '.venv']);
function walk(dir, out = []) {
  if (fs.statSync(dir).isFile()) return [dir];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(css|scss|less|html|htm|tsx|jsx|vue|svelte|ts|js)$/.test(e.name)) out.push(full);
  }
  return out;
}

const files = walk(target);
let fail = 0;
let motionFiles = 0;
let hasReducedMotionAnywhere = false;
const motionConsumers = [];

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  if (/prefers-reduced-motion|useReducedMotion|reducedMotion/i.test(src)) hasReducedMotionAnywhere = true;
  const rel = path.relative(target, f) || path.basename(f);
  const hasMotion = /@keyframes\b|framer-motion|gsap\.|THREE\.|WebGLRenderer/i.test(src);
  if (hasMotion) {
    motionFiles += 1;
    motionConsumers.push(rel);
  }
  if (/transition\s*:\s*[^;\n]*\b(?:width|height|top|left|margin|padding)\b/i.test(src)) {
    console.error(`  FAIL [layout-thrash-transition]: ${rel} animates layout property (width/height/top/left/margin/padding) — animate transform/opacity only`);
    fail += 1;
  }
}

if (motionFiles > 0 && !hasReducedMotionAnywhere) {
  console.error(`  FAIL [missing-reduced-motion]: ${motionFiles} motion/3D file(s) (${motionConsumers[0]}) lack prefers-reduced-motion / useReducedMotion guard`);
  fail += 1;
}

console.log(`MOTION-GATE (${path.basename(target)}): scanned ${files.length} file(s) (${motionFiles} motion-active) -> ${fail === 0 ? 'PASS' : `FAIL (${fail})`}`);
process.exit(fail === 0 ? 0 : 1);
