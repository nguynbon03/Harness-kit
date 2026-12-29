#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const brandsDir = [
  path.join(__dirname, '..', 'references', 'design-md'),
  path.join(__dirname, '..', 'design-md'),
].find((d) => fs.existsSync(d));

const ARCHETYPES = {
  'swiss-tech': {
    label: 'Swiss Technical Architectural Grid (itsdd.vn / Vercel / Linear style)',
    brands: ['vercel', 'linear.app', 'hashicorp', 'resend'],
    signature: '1px architectural grid hairlines + [01]/[02] monospace index + oversized tight-tracking display H1 + live metric/telemetry bars',
  },
  'obsidian-dev': {
    label: 'Obsidian Developer Studio (agentkit.best / TOSE / Raycast style)',
    brands: ['raycast', 'cursor', 'warp', 'supabase', 'x.ai'],
    signature: 'Deep #09090b canvas + crisp white clamp() headline + ice-blue mono kicker + interactive terminal/diagram artifact',
  },
  'editorial-proof': {
    label: 'Editorial B2B & Proof Magazine (vibery.app / Stripe / TheVerge style)',
    brands: ['stripe', 'theverge', 'wired', 'mercury', 'wise'],
    signature: 'Asymmetric 1.35fr:0.65fr editorial split + giant tabular proof numbers (+145%, 37ms) + 30-bar status/benchmark chart (zero 3-equal-card rows)',
  },
  'tactile-craft': {
    label: 'Tactile Sensory Craft (cook.vibery.app / Apple / Oura / Airbnb style)',
    brands: ['apple', 'oura', 'airbnb', 'claude', 'framer'],
    signature: 'Tinted organic canvas + display/serif contrast + 1 deliberate Signature Move (3-layer depth hero or interactive preview)',
  },
  'dense-workspace': {
    label: 'High-Density Keyboard Workspace (Linear / PostHog / Superhuman style)',
    brands: ['linear.app', 'posthog', 'superhuman', 'sentry', 'clickhouse'],
    signature: 'Compact 13-14px tabular density + split master-detail pane + command bar (no bloated marketing padding)',
  },
};

const available = brandsDir
  ? fs.readdirSync(brandsDir).filter((x) => !x.startsWith('.')).sort()
  : [];

const arg1 = (process.argv[2] || '').toLowerCase();
if (!arg1 || arg1 === 'list' || arg1 === '--list') {
  console.log(`Available (${available.length}) brand DESIGN.md presets in skills/fe-design-system/references/design-md/:`);
  console.log(available.join(', '));
  console.log('\n5 Anti-Boring Visual Archetypes (--archetypes):');
  for (const [k, v] of Object.entries(ARCHETYPES)) {
    console.log(`  - ${k.padEnd(18)}: ${v.label} -> [${v.brands.join(', ')}]`);
  }
  process.exit(0);
}

if (arg1 === '--archetypes' || arg1 === 'archetypes') {
  console.log(JSON.stringify(ARCHETYPES, null, 2));
  process.exit(0);
}

if (arg1 === 'verify' || arg1 === '--verify') {
  const target = path.resolve(process.argv[3] || path.join(process.cwd(), 'DESIGN.md'));
  const designFile = fs.existsSync(target) && fs.statSync(target).isDirectory() ? path.join(target, 'DESIGN.md') : target;
  if (!fs.existsSync(designFile)) {
    console.error(`FAIL [design-md-missing]: ${designFile} not found`);
    process.exit(1);
  }
  const content = fs.readFileSync(designFile, 'utf8').trim();
  if (content.length < 40) {
    console.error(`FAIL [design-md-empty]: ${designFile} is too short (<40 chars)`);
    process.exit(1);
  }
  console.log(`PASS: Verified existing ${designFile} (${content.split('\n').length} lines, non-destructive)`);
  process.exit(0);
}

const forceOverwrite = process.argv.includes('--force');
const dest = process.argv.slice(3).find((a) => !a.startsWith('--')) || path.join(process.cwd(), 'DESIGN.md');
const src = brandsDir ? path.join(brandsDir, arg1, 'DESIGN.md') : '';
if (!src || !fs.existsSync(src)) {
  console.error(`Brand "${arg1}" not found. Run with "list" to view all ${available.length} available brands.`);
  process.exit(1);
}
if (fs.existsSync(dest) && !forceOverwrite) {
  const existing = fs.readFileSync(dest, 'utf8').trim();
  if (existing.length >= 40) {
    console.log(`PASS: Preserved existing customized ${dest} (${existing.split('\n').length} lines; pass --force to overwrite with ${arg1})`);
    process.exit(0);
  }
}
fs.copyFileSync(src, dest);
console.log(`Copied ${arg1}/DESIGN.md (${available.length} presets available) -> ${dest}`);
