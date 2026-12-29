#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const skillRoot = path.resolve(__dirname, '..', '..', '..');
const catalogPath = path.join(skillRoot, 'references', 'react-bits-catalog.json');
const candidateDirs = [
  path.join(os.homedir(), '.gemini', 'config', 'skills-vendor', 'react-bits', 'references', 'ts-tailwind'),
  path.join(skillRoot, 'references', 'ts-tailwind'),
];
const liveDir = candidateDirs.find((d) => fs.existsSync(d));
const query = (process.argv[2] || '').toLowerCase().replace(/^<.*>$/, '');

function walk(dir, list = []) {
  if (!fs.existsSync(dir)) return list;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, list);
    else if (/\.(tsx|ts|jsx|js|css)$/i.test(entry.name)) list.push(path.relative(dir, full));
  }
  return list;
}

let all = [];
let sourceLabel = '';
if (liveDir) {
  all = walk(liveDir).sort();
  sourceLabel = liveDir;
} else if (fs.existsSync(catalogPath)) {
  const parsed = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  all = Array.isArray(parsed.components) ? parsed.components : [];
  sourceLabel = 'references/react-bits-catalog.json';
}

const matches = query ? all.filter((f) => f.toLowerCase().includes(query)) : all;
console.log(`Found ${matches.length} React Bits component files (total: ${all.length} | source: ${path.basename(sourceLabel)}):`);
matches.slice(0, 30).forEach((m) => {
  console.log(' - ' + m);
});
if (all.length === 0) process.exit(1);
