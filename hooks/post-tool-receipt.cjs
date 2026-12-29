#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { isVerificationCommand, recordReceipt } = require('./lib/receipts.cjs');
const { recordCommandOutcome } = require('../scripts/memory-engine.cjs');

function readStdin() {
  if (process.stdin.isTTY) return '';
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
  const input =
    (payload.toolCall && payload.toolCall.args) ||
    payload.tool_input ||
    payload.toolInput ||
    payload.input ||
    {};
  const cmd = input.CommandLine || input.command || input.cmd || '';
  if (!isVerificationCommand(cmd)) return;

  const response = payload.tool_response || payload.toolResponse || payload.output || {};
  let exitCode =
    typeof response.exit_code === 'number' ? response.exit_code :
    typeof response.exitCode === 'number' ? response.exitCode :
    typeof payload.exit_code === 'number' ? payload.exit_code :
    typeof payload.exitCode === 'number' ? payload.exitCode :
    null;

  if (exitCode === null && typeof response === 'string') {
    const m = response.match(/exit(?:ed with)? code (-?\d+)/i);
    if (m) exitCode = Number(m[1]);
  }

  if (exitCode !== null && Number.isFinite(exitCode)) {
    const cwd = payload.cwd || (payload.toolCall && payload.toolCall.cwd) || process.cwd();
    recordReceipt({ cwd, command: cmd, exitCode });
    // Automatically track Failure DNA (fail -> resolved exit 0) with full secret redaction
    recordCommandOutcome({ cwd, command: cmd, exitCode });
  }
}

try {
  main();
} catch {
  // PostToolUse receipt & Failure DNA logging is fail-open
}
process.exit(0);
