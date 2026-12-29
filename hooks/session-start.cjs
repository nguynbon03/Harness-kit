#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..');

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
  const packs = loadEnabledPacks();
  const packLabel = packs.length > 0 ? packs.join(', ') : 'none (core only)';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';
  const bootstrap = loadBootstrapSkill();

  const header = `[HarnessKit v2.1] Auto-Pipeline Active | Workflows: /init /research /grill /spec /plan /build /fix /review /ship /retro | Packs: ${packLabel} | Tools: ${toolsLabel}`;
  const msg = bootstrap ? `${header}\n\n${bootstrap}` : header;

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
