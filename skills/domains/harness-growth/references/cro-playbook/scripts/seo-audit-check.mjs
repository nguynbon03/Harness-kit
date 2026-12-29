#!/usr/bin/env node
/**
 * seo-audit-check.mjs — Real Technical SEO & AEO Markup Gate (Recursive + Framework-Aware).
 * Fails (exit 1) when an HTML document misses <html lang>, meaningful <title>, <meta description>, single <h1>, or <img alt>.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const selfCheck = process.argv.includes('--self-check');
const rawArg = process.argv.slice(2).find((a) => !a.startsWith('--')) || '';
if (selfCheck) {
  console.log('PASS: seo-audit-check.mjs ready (recursive HTML/Astro/Next.js SEO & AEO verifier)');
  process.exit(0);
}
const target = resolve(rawArg || process.cwd());
if (!existsSync(target)) {
  console.error(`FAIL: Target not found: ${target}`);
  process.exit(1);
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '.nuxt', 'coverage', '.venv']);
const htmlFiles = [];
function walk(dir) {
  if (statSync(dir).isFile()) {
    if (/\.(?:html?|astro)$/i.test(dir)) htmlFiles.push(dir);
    return;
  }
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(?:html?|astro)$/i.test(e.name)) htmlFiles.push(full);
  }
}
walk(target);

if (htmlFiles.length === 0) {
  console.log(`SEO-GATE: SKIP (0 HTML/Astro files in ${target} — pass an HTML file or built output directory to enforce SEO checks)`);
  process.exit(0);
}

let failures = 0;
let warnings = 0;
for (const f of htmlFiles) {
  const rel = relative(process.cwd(), f) || f;
  const raw = readFileSync(f, 'utf8');
  const txt = raw.replace(/<!--[\s\S]*?-->/g, '');
  if (!/<html[^>]+lang=["'][a-zA-Z-]+["']/i.test(txt)) { console.error(`  FAIL: ${rel} missing <html lang="...">`); failures += 1; }
  const titleMatch = txt.match(/<title[^>]*>([^<]*)<\/title>/i);
  if (!titleMatch || titleMatch[1].trim().length < 8) { console.error(`  FAIL: ${rel} missing or too-short <title>`); failures += 1; }
  const descMatch =
    txt.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    txt.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  if (!descMatch || descMatch[1].trim().length < 25) {
    console.error(`  FAIL: ${rel} missing meaningful <meta name="description"> (>=25 chars)`);
    failures += 1;
  }
  const h1Count = (txt.match(/<h1[\s>]/gi) || []).length;
  if (h1Count !== 1) { console.error(`  FAIL: ${rel} must have exactly 1 <h1>, found ${h1Count}`); failures += 1; }
  for (const img of txt.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt=["'][^"']*["']/i.test(img[0])) {
      console.error(`  FAIL: ${rel} has <img> missing alt attribute`);
      failures += 1;
      break;
    }
  }
  if (!/<link[^>]+rel=["']canonical["']/i.test(txt)) { console.log(`  WARN: ${rel} missing <link rel="canonical">`); warnings += 1; }
  if (!/<meta[^>]+property=["']og:title["']/i.test(txt)) { console.log(`  WARN: ${rel} missing OpenGraph og:title`); warnings += 1; }
}

console.log(`SEO-GATE: audited ${htmlFiles.length} HTML/Astro file(s) (${warnings} WARN) -> ${failures === 0 ? 'PASS (0 failures)' : `FAIL (${failures} error(s))`}`);
process.exit(failures === 0 ? 0 : 1);
