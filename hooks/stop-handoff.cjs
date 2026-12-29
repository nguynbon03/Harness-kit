#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { readStdinSync } = require('./lib/stdin.cjs');
const { resolveStateDir } = require('../scripts/pack-manager.cjs');
const { saveHandoff, isEphemeralCwd, writeFileAtomic } = require('../scripts/memory-engine.cjs');
const { resolvePending } = require('./lib/exit-code.cjs');

const TARGET = process.env.HARNESS_BRIDGE_TARGET || '';
const IS_AGY_ENV = TARGET === 'antigravity' || (!TARGET && Boolean(process.env.PLUGIN_ROOT));

function readPayload() {
  const { ok, raw } = readStdinSync();
  if (!ok || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function main() {
  const payload = readPayload();
  const event = payload.hookEventName || payload.hook_event_name || process.env.HARNESS_HOOK_EVENT || 'Stop';
  const cwd = (typeof payload.cwd === 'string' && payload.cwd) ? payload.cwd : process.cwd();
  const isAgy = IS_AGY_ENV || Boolean(payload.conversationId);

  // Flush any deferred Antigravity verification receipts at end of turn
  if (isAgy) {
    resolvePending();
  }

  // Persist cross-harness handoff snapshot on Stop/PreCompact (ephemeral empty scratch dirs are skipped automatically)
  saveHandoff({ cwd, event });

  if (event === 'PreCompact' && !isEphemeralCwd(cwd)) {
    const stateDir = resolveStateDir();
    const snapPath = path.join(stateDir, 'last-compact.json');
    writeFileAtomic(snapPath, JSON.stringify({
      ts: new Date().toISOString(),
      cwd: path.resolve(cwd),
    }, null, 2) + '\n', 0o600);
  }

  if (isAgy) {
    process.stdout.write('{"decision":""}\n');
  }
}

try {
  main();
} catch {
  if (IS_AGY_ENV) {
    process.stdout.write('{"decision":""}\n');
  }
}
process.exit(0);
