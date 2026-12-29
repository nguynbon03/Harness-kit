#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const STATE_DIR = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
const CONFIG_PATH = path.join(STATE_DIR, 'config.json');

function loadEnabledPacks() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return Array.isArray(cfg.enabledPacks) ? cfg.enabledPacks : [];
    }
  } catch {}
  return [];
}

function main() {
  const packs = loadEnabledPacks();
  const packLabel = packs.length > 0 ? packs.join(', ') : 'none (core only)';
  const msg = `[HarnessKit v1.0] 8 workflows (/research /grill /plan /build /fix /review /ship /retro) · 7 core skills · 6 agents · Active packs: ${packLabel} · \`harness doctor\``;

  if (process.env.CLAUDE_PLUGIN_ROOT || process.env.HARNESS_BRIDGE_TARGET === 'claude') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  } else {
    process.stdout.write(msg + '\n');
  }
}

try {
  main();
} catch {
  // SessionStart must never block startup
}
process.exit(0);
