#!/usr/bin/env node
/**
 * clone-check.mjs — Deterministic anti-fabrication gate for web-cloner-4stage.
 * In clone target projects (containing UI code), enforces presence of real captured evidence
 * (screenshots, DOM spec, or visual artifacts) before declaring clone completion.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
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

function dirHasRealEvidence(dirPath) {
  if (!existsSync(dirPath)) return false;
  const st = statSync(dirPath);
  if (st.isFile()) return st.size > 10;
  const entries = readdirSync(dirPath);
  for (const e of entries) {
    if (e.startsWith('.')) continue;
    const full = join(dirPath, e);
    try {
      const est = statSync(full);
      if (est.isFile() && /\.(png|jpe?g|webp|json|md)$/i.test(e) && est.size > 10) return true;
      if (est.isDirectory() && dirHasRealEvidence(full)) return true;
    } catch { /* ignore */ }
  }
  return false;
}

const evidenceMarkers = ['evidence', 'screenshots', 'clone-spec.json', 'public/evidence', 'assets/evidence'];
const hasEvidenceDir = evidenceMarkers.some((m) => dirHasRealEvidence(join(targetDir, m)));

function findImageEvidence(dir, depth = 0) {
  if (!existsSync(dir) || depth > 3) return false;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git' || entry === '.next') continue;
    const full = join(dir, entry);
    try {
      const st = statSync(full);
      if (st.isDirectory() && findImageEvidence(full, depth + 1)) return true;
      if (st.isFile() && /\.(png|jpe?g|webp)$/i.test(entry) && /(source|reference|evidence|capture|screen|desktop|mobile)/i.test(full)) {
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
