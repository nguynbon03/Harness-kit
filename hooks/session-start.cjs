#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getEnabledDomains } = require('../scripts/pack-manager.cjs');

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
  const domains = getEnabledDomains();
  const domainLabel = domains.length > 0 ? domains.map((d) => `/harness:${d}`).join(' ') : 'none';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';
  const bootstrap = loadBootstrapSkill();

  const header = `[HarnessKit v4.1] Auto-Pipeline & Autonomous Execution Active | Workflows: /harness:init /harness:research /harness:grill /harness:spec /harness:plan /harness:build /harness:fix /harness:review /harness:ship /harness:retro /harness:absorb | Domains: ${domainLabel} | Tools: ${toolsLabel}`;
  const msg = bootstrap ? `${header}\n\n${bootstrap}` : header;

  const target = process.env.HARNESS_BRIDGE_TARGET || '';
  if (target === 'claude' || target === 'codex') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  } else if (target === 'antigravity' || (!target && !process.env.CLAUDE_PLUGIN_ROOT)) {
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
