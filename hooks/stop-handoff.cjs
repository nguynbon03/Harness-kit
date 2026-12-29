#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

function main() {
  const event = process.env.HARNESS_HOOK_EVENT || 'Stop';
  if (event === 'PreCompact') {
    const stateDir = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
    if (!fs.existsSync(stateDir)) fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const snapPath = path.join(stateDir, 'last-compact.json');
    const tmp = `${snapPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, JSON.stringify({
      ts: new Date().toISOString(),
      cwd: process.cwd(),
    }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, snapPath);
  }
}

try {
  main();
} catch {
  // Never trap Stop/PreCompact in a failure loop
}
process.exit(0);
