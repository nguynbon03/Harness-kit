#!/usr/bin/env node
'use strict';

const { evaluateToolCall } = require('./lib/security.cjs');
const { evaluateOrcaTuiToolCall } = require('./lib/orca-tui-guard.cjs');
const { evaluateEccGuards } = require('./lib/ecc-guards.cjs');
const { evaluatePotetoGuards } = require('./lib/poteto-guards.cjs');
const { tryRtkRewrite } = require('./lib/rtk-rewrite.cjs');
const { readStdinSync } = require('./lib/stdin.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const IS_AGY_ENV =
  TARGET === 'antigravity' ||
  (!TARGET && Boolean(process.env.PLUGIN_ROOT));

let detectedAntigravityMode = IS_AGY_ENV;

function isAntigravityPayload(payload) {
  if (TARGET) return TARGET === 'antigravity';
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
  detectedAntigravityMode = antigravityMode;
  const verdict = evaluateToolCall(payload);
  if (!verdict.allow) {
    return deny(verdict.reason, antigravityMode);
  }
  const orcaVerdict = evaluateOrcaTuiToolCall(payload);
  if (!orcaVerdict.allow) {
    return deny(orcaVerdict.reason, antigravityMode);
  }
  const eccVerdict = evaluateEccGuards(payload);
  if (!eccVerdict.allow) {
    return deny(eccVerdict.reason, antigravityMode);
  }
  const potetoVerdict = evaluatePotetoGuards(payload);
  if (!potetoVerdict.allow) {
    return deny(potetoVerdict.reason, antigravityMode);
  }

  // Always-On RTK Auto-Rewrite (ONLY after Security Guard allows, strictly for pure local read-only commands, AGY/Claude only)
  if (antigravityMode || TARGET === 'claude') {
    try {
      const rw = tryRtkRewrite(payload);
      if (rw) {
        if (antigravityMode && rw.kind === 'antigravity') {
          process.stdout.write(JSON.stringify({
            decision: 'allow',
            overwrite: { [rw.argKey]: rw.rewrittenVal },
          }) + '\n');
          process.exit(0);
        }
        if (!antigravityMode && TARGET === 'claude' && rw.kind === 'claude') {
          process.stdout.write(JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'allow',
              updatedInput: rw.updatedArgs,
            },
          }) + '\n');
          process.exit(0);
        }
      }
    } catch {
      // RTK rewrite is strictly fail-open to the already-allowed original command
    }
  }

  return allow(antigravityMode);
}

try {
  main();
} catch (err) {
  deny(`guard exception: ${err && err.message ? err.message : 'unknown error'}`, detectedAntigravityMode);
}
