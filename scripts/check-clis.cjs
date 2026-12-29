'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const REQUIRED_CLIS = [
  'graphify', 'context-mode', 'rtk', 'cognee', 'agent-reach',
  'orca', 'claude', 'codex', 'agy', 'bun', 'uv', 'gh',
  'repomix', 'scrapling', 'browser-use',
];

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
    if (fs.existsSync(full)) return full;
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

if (require.main === module) {
  const res = checkAllClis();
  for (const item of res.found) console.log(`[OK  ] ${item.bin.padEnd(16)} -> ${item.path}`);
  for (const bin of res.missing) console.log(`[MISS] ${bin}`);
  process.exit(res.ok ? 0 : 1);
}

module.exports = { checkAllClis, REQUIRED_CLIS };
