#!/usr/bin/env node
'use strict';

const { evaluateToolCall } = require('./lib/security.cjs');
const { readStdinSync } = require('./lib/stdin.cjs');

const IS_AGY_ENV =
  process.env.HARNESS_BRIDGE_TARGET === 'antigravity' ||
  (!process.env.HARNESS_BRIDGE_TARGET && Boolean(process.env.PLUGIN_ROOT));

function isAntigravityPayload(payload) {
  return IS_AGY_ENV || Boolean(payload && typeof payload === 'object' && payload.toolCall);
}

function allow(antigravityMode) {
  if (antigravityMode) {
    // Emit empty JSON object (not explicit "allow", which could bypass normal user prompts)
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

function deny(reason, antigravityMode) {
  if (antigravityMode) {
    process.stdout.write(JSON.stringify({ decision: 'deny', reason: `[HarnessKit Security Guard] ${reason}` }) + '\n');
    process.exit(0);
  }
  process.stderr.write(`[HarnessKit Security Guard] BLOCKED: ${reason}\n`);
  process.exit(2);
}

function main() {
  const { ok, raw, error } = readStdinSync();
  if (!ok) {
    return deny(`unreadable hook stdin (${error || 'io-error'})`, IS_AGY_ENV);
  }
  if (!raw) {
    return process.env.HARNESS_BRIDGE_TARGET
      ? deny('empty hook payload', IS_AGY_ENV)
      : allow(IS_AGY_ENV);
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return deny('invalid hook JSON payload', IS_AGY_ENV);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return deny('non-object hook JSON payload', IS_AGY_ENV);
  }

  const antigravityMode = isAntigravityPayload(payload);
  const verdict = evaluateToolCall(payload);
  if (!verdict.allow) {
    return deny(verdict.reason, antigravityMode);
  }
  return allow(antigravityMode);
}

try {
  main();
} catch (err) {
  deny(`guard exception: ${err && err.message ? err.message : 'unknown error'}`, IS_AGY_ENV);
}
