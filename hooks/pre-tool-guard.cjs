#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { evaluateToolCall } = require('./lib/security.cjs');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8').trim();
  } catch {
    return '';
  }
}

function isAntigravityPayload(payload) {
  return (
    process.env.HARNESS_BRIDGE_TARGET === 'antigravity' ||
    Boolean(payload && typeof payload === 'object' && payload.toolCall)
  );
}

function deny(reason, antigravityMode) {
  if (antigravityMode) {
    // Antigravity strict protojson deny response
    process.stdout.write(JSON.stringify({ decision: 'deny', reason: `[HarnessKit Security Guard] ${reason}` }) + '\n');
    process.exit(0);
  }
  process.stderr.write(`[HarnessKit Security Guard] BLOCKED: ${reason}\n`);
  process.exit(2);
}

function main() {
  const raw = readStdin();
  if (!raw) process.exit(0);

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    deny('invalid hook JSON payload', process.env.HARNESS_BRIDGE_TARGET === 'antigravity');
  }

  const antigravityMode = isAntigravityPayload(payload);
  const verdict = evaluateToolCall(payload);
  if (!verdict.allow) {
    deny(verdict.reason, antigravityMode);
  }
  process.exit(0);
}

main();
