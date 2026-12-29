#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const STATE_DIR = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');

function main() {
  const event = process.env.HARNESS_HOOK_EVENT || 'Stop';
  if (event === 'PreCompact') {
    if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    const snapPath = path.join(STATE_DIR, 'last-compact.json');
    fs.writeFileSync(snapPath, JSON.stringify({
      ts: new Date().toISOString(),
      cwd: process.cwd(),
    }, null, 2) + '\n', { mode: 0o600 });
  }
}

try {
  main();
} catch {
  // Never trap Stop/PreCompact in a failure loop
}
process.exit(0);
