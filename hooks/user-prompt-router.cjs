#!/usr/bin/env node
'use strict';

const { readStdinSync } = require('./lib/stdin.cjs');
const { routePrompt, formatCompactRouteHint } = require('../scripts/intent-router.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const IS_AGY_ENV = TARGET === 'antigravity' || (!TARGET && Boolean(process.env.PLUGIN_ROOT));

function main() {
  // Antigravity hooks.json does not consume UserPromptSubmit additionalContext — exit immediately at <1ms
  if (IS_AGY_ENV) {
    process.stdout.write('{}\n');
    return;
  }

  const { ok, raw } = readStdinSync();
  if (!ok || !raw) return;

  let payload = {};
  try {
    payload = JSON.parse(raw);
  } catch {
    return;
  }

  const prompt = String(
    payload.prompt ||
    payload.user_prompt ||
    payload.userPrompt ||
    payload.message ||
    ''
  ).trim();
  const cwd = (typeof payload.cwd === 'string' && payload.cwd) ? payload.cwd : process.cwd();
  if (!prompt) return;

  const routed = routePrompt(prompt, { cwd, vaultLimit: 2 });
  if (!routed.matched) return;

  const hint = formatCompactRouteHint(routed);
  if (!hint) return;

  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: hint,
    },
  }) + '\n');
}

try {
  main();
} catch {
  if (IS_AGY_ENV) process.stdout.write('{}\n');
}
process.exit(0);
