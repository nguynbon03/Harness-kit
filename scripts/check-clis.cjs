'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const REQUIRED_CLIS = [
  'graphify', 'context-mode', 'rtk', 'cognee', 'agent-reach',
  'orca', 'claude', 'codex', 'agy', 'bun', 'uv', 'gh',
  'repomix', 'scrapling', 'browser-use',
  'colab', 'gitnexus', 'omp', 'playwright',
];

const DETERMINISTIC_SCANNERS = ['gitleaks', 'ast-grep', 'osv-scanner'];
const OPTIONAL_SCANNERS = ['semgrep'];

function findBin(bin) {
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const dirs = [...new Set([
    ...pathDirs,
    path.join(os.homedir(), '.local', 'bin'),
    path.join(os.homedir(), '.bun', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ])];
  for (const d of dirs) {
    const full = path.join(d, bin);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      if (process.platform !== 'win32') fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch {}
  }
  return null;
}

function checkAllClis() {
  const found = [];
  const missing = [];
  for (const bin of REQUIRED_CLIS) {
    const loc = findBin(bin);
    if (loc) found.push({ bin, path: loc });
    else missing.push(bin);
  }
  return { ok: missing.length === 0, total: REQUIRED_CLIS.length, found, missing };
}

function checkScanners() {
  const found = [];
  const missing = [];
  const optional = [];
  for (const bin of DETERMINISTIC_SCANNERS) {
    const loc = findBin(bin);
    if (loc) found.push({ bin, path: loc });
    else missing.push(bin);
  }
  for (const bin of OPTIONAL_SCANNERS) {
    const loc = findBin(bin);
    if (loc) optional.push({ bin, path: loc });
  }
  return { ok: missing.length === 0, total: DETERMINISTIC_SCANNERS.length, found, missing, optional };
}

if (require.main === module) {
  const res = checkAllClis();
  for (const item of res.found) console.log(`[OK  ] ${item.bin.padEnd(16)} -> ${item.path}`);
  for (const bin of res.missing) console.log(`[MISS] ${bin}`);
  const sc = checkScanners();
  for (const item of sc.found) console.log(`[SCAN] ${item.bin.padEnd(16)} -> ${item.path}`);
  for (const bin of sc.missing) console.log(`[MISS] ${bin}`);
  process.exit(res.ok && sc.ok ? 0 : 1);
}

module.exports = {
  findBin,
  checkAllClis,
  checkScanners,
  REQUIRED_CLIS,
  DETERMINISTIC_SCANNERS,
  OPTIONAL_SCANNERS,
};
