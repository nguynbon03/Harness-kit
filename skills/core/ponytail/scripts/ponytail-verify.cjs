#!/usr/bin/env node
/**
 * ponytail-verify.cjs — Shortcut-Debt & Root-Safe Code Gate.
 * Scans project code for undocumented `// shortcut:` or `# shortcut:` comments missing upgrade triggers.
 */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const rawArg = process.argv[2];
const target = path.resolve(rawArg || process.cwd());
const fsRoot = path.parse(target).root;
const homeDir = path.resolve(os.homedir());
const realHome = (() => { try { return fs.realpathSync(homeDir); } catch { return homeDir; } })();

if (!fs.existsSync(target)) {
  console.error(`PONYTAIL-GATE FAIL: Target path not found "${target}".`);
  process.exit(1);
}
const realTarget = (() => { try { return fs.realpathSync(target); } catch { return target; } })();
if (target === fsRoot || target === homeDir || realTarget === fsRoot || realTarget === realHome) {
  console.error(`PONYTAIL-GATE FAIL: Refusing to scan root/home directory "${target}". Pass an explicit project directory.`);
  process.exit(1);
}

const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '__pycache__', '.serena', 'graphify-out', '.venv']);
const skippedDirs = [];
const TRIGGER_RE = /\b(?:upgrade|when|khi|after|until|before|if|nếu)\b/i;

function walk(dir, out = [], depth = 0) {
  if (depth > 32) {
    skippedDirs.push(dir);
    return out;
  }
  let st;
  try {
    if (!fs.existsSync(dir)) return out;
    st = depth === 0 ? fs.statSync(dir) : fs.lstatSync(dir);
  } catch {
    skippedDirs.push(dir);
    return out;
  }
  if (st.isSymbolicLink()) return out;
  if (!st.isDirectory()) return [dir];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    skippedDirs.push(dir);
    return out;
  }
  for (const e of entries) {
    if (SKIP.has(e.name) || e.isSymbolicLink()) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out, depth + 1);
    else if (/\.(js|cjs|mjs|ts|tsx|py|php|go|rs|sh)$/.test(e.name)) out.push(full);
  }
  return out;
}

let failures = 0;
let shortcuts = 0;
const files = walk(realTarget);
for (const f of files) {
  const rel = path.relative(realTarget, f);
  let lines = [];
  try {
    lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  } catch {
    skippedDirs.push(f);
    continue;
  }
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/(?:\/\/|#)\s*shortcut:\s*(.+)$/i);
    if (m) {
      shortcuts += 1;
      if (!TRIGGER_RE.test(m[1])) {
        console.error(`  FAIL: ${rel}:${i + 1} shortcut missing upgrade trigger ("// shortcut: <limit>, upgrade when <condition>")`);
        failures += 1;
      }
    }
  }
}

if (skippedDirs.length > 0) {
  console.error(`  FAIL: skipped ${skippedDirs.length} unreadable path(s) (first: ${skippedDirs[0]})`);
  failures += 1;
}

console.log(`PONYTAIL-GATE (${path.basename(realTarget)}): scanned ${files.length} file(s), ${shortcuts} shortcut(s) -> ${failures === 0 ? 'PASS' : `FAIL (${failures})`}`);
process.exit(failures === 0 ? 0 : 1);
