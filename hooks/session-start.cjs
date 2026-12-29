#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getEnabledDomains } = require('../scripts/pack-manager.cjs');
const { buildSessionMemoryDigest } = require('../scripts/memory-engine.cjs');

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

function readPayloadCwd() {
  if (process.stdin.isTTY) return process.cwd();
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    if (!raw) return process.cwd();
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed.cwd === 'string' && parsed.cwd) ? parsed.cwd : process.cwd();
  } catch {
    return process.cwd();
  }
}

function loadAutoMemoryDigest(cwd) {
  try {
    return buildSessionMemoryDigest(cwd);
  } catch {
    return '';
  }
}

function detectProjectAccelerators(cwd) {
  const hints = [];
  try {
    if (fs.existsSync(path.join(cwd, 'graphify-out', 'graph.json'))) {
      hints.push('graphify-out/graph.json READY (query via graphify MCP first)');
    }
    if (fs.existsSync(path.join(cwd, '.serena'))) {
      hints.push('.serena/ READY (activate_project via serena MCP for exact LSP symbols)');
    }
  } catch {}
  return hints;
}

function main() {
  const cwd = readPayloadCwd();
  const domains = getEnabledDomains();
  const domainLabel = domains.length > 0 ? domains.map((d) => `/harness:${d}`).join(' ') : 'none';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';
  const bootstrap = loadBootstrapSkill();
  const memoryDigest = loadAutoMemoryDigest(cwd);
  const projHints = detectProjectAccelerators(cwd);
  const mcpLine = `Auto-Active MCPs: graphify (AST code graph), serena (LSP symbols), context-mode (FTS5 compression), github, playwright.${projHints.length ? ' Detected in workspace: ' + projHints.join(' | ') + '.' : ' Use graphify/serena automatically on unfamiliar repos without waiting to be asked.'}`;

  const header = `[HarnessKit v4.4] Auto-Pipeline, Autonomous Execution, Auto-Memory, Lesson-Everyday Vault & Core MCPs Active | Workflows: /harness:init /harness:research /harness:grill /harness:spec /harness:plan /harness:build /harness:fix /harness:review /harness:ship /harness:retro /harness:absorb | Domains: ${domainLabel} | Tools: ${toolsLabel}`;
  const msg = [header, mcpLine, memoryDigest, bootstrap].filter(Boolean).join('\n\n');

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
