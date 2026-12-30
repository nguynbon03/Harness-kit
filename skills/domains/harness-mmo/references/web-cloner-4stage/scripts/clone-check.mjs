#!/usr/bin/env node
/**
 * clone-check.mjs — Deterministic anti-fabrication gate for web-cloner-4stage.
 * In clone target projects (containing UI code), enforces presence of real captured evidence
 * (screenshots, DOM spec, or visual artifacts) before declaring clone completion.
 */
import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(__dirname, '..');
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const isSelfCheck = process.argv.includes('--self-check') || !targetArg;

const requiredRefs = [
  join(skillRoot, 'references', 'inspection-guide.md'),
  join(skillRoot, 'references', 'framer-and-motion.md'),
];
for (const refPath of requiredRefs) {
  if (!existsSync(refPath)) {
    console.error(`FAIL: Missing web-cloner-4stage reference: ${refPath}`);
    process.exit(1);
  }
}

if (isSelfCheck || resolve(targetArg).endsWith('/hooks')) {
  console.log('PASS: clone-check 4-stage references and fail-closed evidence gate ready.');
  process.exit(0);
}

const targetDir = resolve(targetArg);
if (!existsSync(targetDir)) {
  console.error(`FAIL: Target path does not exist: ${targetDir}`);
  process.exit(1);
}

const uiMarkers = ['index.html', 'app/page.tsx', 'src/app/page.tsx', 'src/App.tsx', 'src/App.jsx', 'src/App.vue', 'src/index.html', 'pages/index.tsx', 'src/routes/+page.svelte', 'src/pages/index.astro'];
const hasUiProject = uiMarkers.some((m) => existsSync(join(targetDir, m)));
if (!hasUiProject) {
  console.log(`PASS: clone-check scanned ${targetDir} (no UI clone root detected).`);
  process.exit(0);
}

function dirHasRealEvidence(dirPath, depth = 0) {
  if (depth > 4 || !existsSync(dirPath)) return false;
  let lst;
  try { lst = lstatSync(dirPath); } catch { return false; }
  if (lst.isSymbolicLink()) return false;
  if (lst.isFile()) return lst.size > 10;
  if (!lst.isDirectory()) return false;
  const entries = readdirSync(dirPath, { withFileTypes: true });
  for (const e of entries) {
    if (e.isSymbolicLink() || e.name.startsWith('.')) continue;
    const full = join(dirPath, e.name);
    try {
      if (e.isFile() && /\.(png|jpe?g|webp|json|md)$/i.test(e.name) && statSync(full).size > 10) return true;
      if (e.isDirectory() && dirHasRealEvidence(full, depth + 1)) return true;
    } catch { /* ignore */ }
  }
  return false;
}

const evidenceMarkers = ['evidence', 'screenshots', 'clone-spec.json', 'public/evidence', 'assets/evidence'];
const hasEvidenceDir = evidenceMarkers.some((m) => dirHasRealEvidence(join(targetDir, m)));

function findImageEvidence(dir, depth = 0) {
  if (!existsSync(dir) || depth > 3) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.next') continue;
    const full = join(dir, entry.name);
    try {
      if (entry.isDirectory() && findImageEvidence(full, depth + 1)) return true;
      if (entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name) && /(source|reference|evidence|capture|screen|desktop|mobile)/i.test(full)) {
        return true;
      }
    } catch (_err) {
      void _err;
    }
  }
  return false;
}

if (!hasEvidenceDir && !findImageEvidence(targetDir)) {
  console.error('FAIL: Anti-fabrication gate triggered — UI clone project lacks captured source evidence (evidence/, screenshots/, or clone-spec.json). Do NOT fabricate UI from memory.');
  process.exit(1);
}

console.log(`PASS: clone-check verified captured source evidence in ${targetDir}`);
process.exit(0);
