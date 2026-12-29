#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { isVerificationCommand, recordReceipt } = require('./lib/receipts.cjs');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8').trim();
  } catch {
    return '';
  }
}

function main() {
  const raw = readStdin();
  if (!raw) return;

  const payload = JSON.parse(raw);
  const input = payload.tool_input || payload.toolInput || payload.input || {};
  const cmd = input.CommandLine || input.command || input.cmd || '';
  if (!isVerificationCommand(cmd)) return;

  const response = payload.tool_response || payload.toolResponse || payload.output || {};
  const exitCode =
    typeof response.exit_code === 'number' ? response.exit_code :
    typeof response.exitCode === 'number' ? response.exitCode :
    typeof payload.exit_code === 'number' ? payload.exit_code :
    (typeof response === 'string' && /exited with code 0/i.test(response) ? 0 : null);

  if (exitCode !== null) {
    recordReceipt({
      cwd: payload.cwd || process.cwd(),
      command: cmd,
      exitCode,
    });
  }
}

try {
  main();
} catch {
  // PostToolUse receipt logging is fail-open
}
process.exit(0);
