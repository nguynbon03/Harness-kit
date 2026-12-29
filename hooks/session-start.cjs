#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function loadEnabledPacks() {
  const stateDir = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
  const cfgPath = path.join(stateDir, 'config.json');
  try {
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return Array.isArray(cfg.enabledPacks) ? cfg.enabledPacks : [];
    }
  } catch {}
  return [];
}

function detectPowerTools() {
  const candidates = ['graphify', 'context-mode', 'rtk', 'cognee'];
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const searchDirs = [...new Set([
    ...pathDirs,
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ])];
  return candidates.filter((bin) =>
    searchDirs.some((d) => fs.existsSync(path.join(d, bin)))
  );
}

function main() {
  const packs = loadEnabledPacks();
  const packLabel = packs.length > 0 ? packs.join(', ') : 'none (core only)';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';

  const msg = [
    `[HarnessKit v1.1] Auto-Pipeline Active (no slash required): Research (+cited URLs) -> Grill/Spec (4 flows, zero happy-path) -> Plan -> TDD+Ponytail Build -> Multi-Layer Review -> Ship -> Retro.`,
    `Workflows: /research /grill /spec /plan /build /fix /review /ship /retro | Core skills: 12 | Agents: 6 | Packs: ${packLabel} | Power-tools: ${toolsLabel} | \`harness doctor\``,
  ].join('\n');

  const target = process.env.HARNESS_BRIDGE_TARGET || '';
  if (process.env.CLAUDE_PLUGIN_ROOT || target === 'claude') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  } else if (target === 'codex') {
    process.stdout.write(JSON.stringify({ additionalContext: msg }) + '\n');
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
