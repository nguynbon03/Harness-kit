#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getEnabledDomains } = require('../scripts/pack-manager.cjs');
const { buildSessionMemoryDigest } = require('../scripts/memory-engine.cjs');
const { getCoreMcpSpecs } = require('../scripts/mcp-sync.cjs');
const { readStdinSync } = require('./lib/stdin.cjs');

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
    const skillDir = path.join(ROOT, 'skills', 'core', 'using-harness');
    const p = path.join(skillDir, 'SKILL.md');
    if (fs.existsSync(p)) {
      let body = fs.readFileSync(p, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
      // Rewrite markdown links relative to skills/core/using-harness/ (e.g. references/NAME-MAP.md)
      body = body.replace(/\]\((?!https?:|\/|#|file:)([^)\s]+)\)/g, (m, rel) => {
        const abs = path.resolve(skillDir, rel);
        return fs.existsSync(abs) ? `](${abs})` : m;
      });
      // Rewrite inline code paths relative to skillDir (references/...) or ROOT (workflows/..., skills/domains/...)
      body = body.replace(/`(references\/[^`]+)`/g, (m, rel) => {
        const abs = path.resolve(skillDir, rel);
        return fs.existsSync(abs) ? `\`${abs}\`` : m;
      });
      body = body.replace(/`((?:workflows|skills)\/[^`]+)`/g, (m, rel) => {
        const abs = path.resolve(ROOT, rel);
        return fs.existsSync(abs) ? `\`${abs}\`` : m;
      });
      return body;
    }
  } catch {}
  return '';
}

function readPayloadCwd() {
  const { ok, raw } = readStdinSync();
  if (!ok || !raw) return process.cwd();
  try {
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed.cwd === 'string' && parsed.cwd) ? parsed.cwd : process.cwd();
  } catch {
    return process.cwd();
  }
}

function loadAutoMemoryDigest(cwd, maxChars) {
  try {
    return buildSessionMemoryDigest(cwd, maxChars ? { maxChars } : undefined);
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

function emitOutput(msg) {
  const target = process.env.HARNESS_BRIDGE_TARGET || '';
  if (target === 'claude' || target === 'codex') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  } else if (target === 'antigravity' || (!target && !process.env.CLAUDE_PLUGIN_ROOT)) {
    process.stdout.write(JSON.stringify(
      msg ? { injectSteps: [{ systemMessage: { systemMessage: msg } }] } : {}
    ) + '\n');
  } else {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: msg,
      },
    }) + '\n');
  }
}

function main() {
  const cwd = readPayloadCwd();
  const target = process.env.HARNESS_BRIDGE_TARGET || 'antigravity';
  const domains = getEnabledDomains();
  const domainLabel = domains.length > 0 ? domains.map((d) => `/harness:${d}`).join(' ') : 'none';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';
  const bootstrap = loadBootstrapSkill();
  const projHints = detectProjectAccelerators(cwd);

  const coreSpecs = getCoreMcpSpecs(target);
  const mcpLabels = {
    harness: 'harness (gate/route/vault/memory/scripts)',
    graphify: 'graphify (AST code graph)',
    serena: 'serena (LSP symbols)',
    'context-mode': 'context-mode (FTS5 compression)',
  };
  const activeCore = Object.keys(coreSpecs).map((k) => mcpLabels[k] || k);
  const mcpSummary = activeCore.length > 0 ? activeCore.join(', ') : 'none detected locally';
  const mcpLine = `Auto-Active MCPs: ${mcpSummary}.${projHints.length ? ' Detected in workspace: ' + projHints.join(' | ') + '.' : ' Use graphify/serena automatically on unfamiliar repos without waiting to be asked.'}`;

  const header = `[HarnessKit v5.0] Executable Runtime (harness MCP, gate/ast-grep/gitleaks/osv-scanner, Stop HMAC Gate, Doom-Loop Breaker), Zero-Mock/Exit-0 Proof, Auto Builder!=Breaker Audit Loop, 5-Angle Consultant, Deep-Ref Fan-Out, Auto-Memory & Vault Active | Workflows: /harness:init /harness:research /harness:grill /harness:spec /harness:plan /harness:build /harness:fix /harness:review /harness:ship /harness:retro /harness:absorb | Domains: ${domainLabel} | Tools: ${toolsLabel}`;
  // Guarantee total SessionStart payload stays safely under Claude Code's 10,000-char context cap
  const MAX_SESSION_START_CHARS = 9500;
  const fixedChars = header.length + mcpLine.length + bootstrap.length + 6;
  const digestBudget = Math.max(400, Math.min(3200, MAX_SESSION_START_CHARS - fixedChars));
  let memoryDigest = loadAutoMemoryDigest(cwd, digestBudget);
  const maxDigestChars = Math.max(200, MAX_SESSION_START_CHARS - fixedChars);
  if (memoryDigest.length > maxDigestChars) {
    memoryDigest = memoryDigest.slice(0, maxDigestChars - 18).trimEnd() + '\n...(truncated)';
  }
  const msg = [header, mcpLine, memoryDigest, bootstrap].filter(Boolean).join('\n\n');
  emitOutput(msg);
}

try {
  main();
} catch {
  // SessionStart must never block startup and must still emit valid JSON for Antigravity
  emitOutput('');
}
process.exit(0);
