#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getEnabledPacks } = require('../scripts/pack-manager.cjs');

const ROOT = path.resolve(__dirname, '..');

function detectPowerTools() {
  const candidates = ['graphify', 'context-mode', 'rtk', 'cognee', 'agent-reach'];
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

function loadBootstrapSkill() {
  try {
    const p = path.join(ROOT, 'skills', 'core', 'using-harness', 'SKILL.md');
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    }
  } catch {}
  return '';
}

function main() {
  const packs = getEnabledPacks();
  const packLabel = packs.length > 0 ? packs.join(', ') : 'none (core only)';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';
  const bootstrap = loadBootstrapSkill();

  const header = `[HarnessKit v2.2] Auto-Pipeline Active | Workflows: /init /research /grill /spec /plan /build /fix /review /ship /retro | Packs: ${packLabel} | Tools: ${toolsLabel}`;
  const msg = bootstrap ? `${header}\n\n${bootstrap}` : header;

  // Check explicit bridge target FIRST to prevent cross-harness env leakage (e.g. Claude spawning Codex)
  const target = process.env.HARNESS_BRIDGE_TARGET || '';
  if (target === 'claude' || target === 'codex') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  } else if (target === 'antigravity' || (!target && !process.env.CLAUDE_PLUGIN_ROOT)) {
    // Antigravity strict protojson schema for SessionStart
    process.stdout.write(JSON.stringify({
      injectSteps: [{ systemMessage: { systemMessage: msg } }],
    }) + '\n');
  } else {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  }
}

try {
  main();
} catch {
  // SessionStart must never block startup
}
process.exit(0);
