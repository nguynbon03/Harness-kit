#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getEnabledDomains, getModes } = require('../scripts/pack-manager.cjs');
const { buildSessionMemoryDigest } = require('../scripts/memory-engine.cjs');
const { getCoreMcpSpecs } = require('../scripts/mcp-sync.cjs');
const { readStdinSync } = require('./lib/stdin.cjs');

const ROOT = path.resolve(__dirname, '..');

function isExecutableRegularFile(fullPath) {
  try {
    const st = fs.statSync(fullPath);
    if (!st.isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(fullPath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function detectPowerTools() {
  const candidates = ['graphify', 'gitnexus', 'context-mode', 'rtk', 'cognee-mac', 'cognee', 'agent-reach'];
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter((d) => d && path.isAbsolute(d));
  const searchDirs = [...new Set([
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...pathDirs,
  ])];
  return candidates.filter((bin) =>
    searchDirs.some((d) => isExecutableRegularFile(path.join(d, bin)))
  );
}

function loadBootstrapSkill() {
  try {
    const skillDir = path.join(ROOT, 'skills', 'core', 'using-harness');
    const p = path.join(skillDir, 'SKILL.md');
    if (fs.existsSync(p)) {
      let body = fs.readFileSync(p, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
      body = body.replace(/\]\((?!https?:|\/|#|file:)([^)\s]+)\)/g, (m, rel) => {
        const abs = path.resolve(skillDir, rel);
        return fs.existsSync(abs) ? `](${abs})` : m;
      });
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
      hints.push('graphify-out/graph.json READY');
    }
    if (fs.existsSync(path.join(cwd, '.serena'))) {
      hints.push('.serena/ READY');
    }
    if (fs.existsSync(path.join(cwd, '.gitnexus'))) {
      hints.push('.gitnexus/ READY');
    }
  } catch {}
  return hints;
}

function buildAlwaysOnModesLine(modes, tools) {
  const parts = [];
  const hasCogneeMac = tools.includes('cognee-mac');
  parts.push(`RTK auto-rewrite=${modes.rtkAuto ? 'ON (60-90% CLI token cut)' : 'OFF'}`);
  if (modes.ponytail !== 'off') {
    parts.push(`Ponytail=${modes.ponytail} (inspect callers first, 6-step YAGNI minimal complete code — never cut security/edge cases/tests)`);
  }
  if (modes.caveman !== 'off') {
    const detail = modes.caveman === 'lite'
      ? 'answer first, zero filler/greetings/recaps, keep clean grammar & 100% code/paths/negations verbatim'
      : `follow caveman ${modes.caveman} mode (break back to full prose for security/irreversible/persisted code & docs)`;
    parts.push(`Caveman=${modes.caveman} (${detail})`);
  }
  if (hasCogneeMac) {
    parts.push(`Cognee-Mac GraphRAG=${modes.cogneeSync ? 'READY (`harness memory learn/recall --graph` or `cognee-mac remember|recall`, 0MB idle RAM)' : 'STANDBY'}`);
  }
  return `Always-On Accelerators (toggle via \`harness mode\`): ${parts.join(' | ')}. Navigation rule: use \`serena\` (get_symbols_overview/find_symbol), \`graphify\`/\`gitnexus\` (query_graph/impact), and \`context-mode\` (ctx_execute/ctx_search) BEFORE reading whole large files.`;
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
  const modes = getModes();
  const domainLabel = domains.length > 0 ? domains.map((d) => `/harness:${d}`).join(' ') : 'none';
  const tools = detectPowerTools();
  const toolsLabel = tools.length > 0 ? tools.join(', ') : 'none';
  const bootstrap = loadBootstrapSkill();
  const projHints = detectProjectAccelerators(cwd);

  const coreSpecs = getCoreMcpSpecs(target);
  const mcpLabels = {
    harness: 'harness (gate/route/absorb/vault/memory/scripts)',
    graphify: 'graphify (AST code graph)',
    serena: 'serena (LSP symbols)',
    gitnexus: 'gitnexus (call-graph/impact)',
    'context-mode': 'context-mode (FTS5 compression)',
  };
  const activeCore = Object.keys(coreSpecs).map((k) => mcpLabels[k] || k);
  const mcpSummary = activeCore.length > 0 ? activeCore.join(', ') : 'none detected locally';
  const mcpLine = `Auto-Active MCPs: ${mcpSummary}.${projHints.length ? ' Detected in workspace: ' + projHints.join(' | ') + '.' : ' Use serena/graphify/gitnexus/context-mode automatically on unfamiliar repos without waiting to be asked.'}`;
  const modesLine = buildAlwaysOnModesLine(modes, tools);

  const header = `[HarnessKit v5.0] Executable Runtime (harness MCP, PreInvocation Absorb Hook, RTK Auto-Rewrite, gate/ast-grep/gitleaks/osv-scanner, Stop HMAC Gate, Doom-Loop Breaker), Zero-Mock/Exit-0 Proof, Auto Builder!=Breaker Audit Loop, 5-Angle Consultant, Deep-Ref Fan-Out, Auto-Memory & Vault Active | Workflows: /harness:init /harness:research /harness:grill /harness:spec /harness:plan /harness:build /harness:fix /harness:review /harness:ship /harness:retro /harness:absorb | Domains: ${domainLabel} | Tools: ${toolsLabel}`;

  // Guarantee total SessionStart payload ALWAYS stays strictly <= 9,500 chars across all targets
  const MAX_SESSION_START_CHARS = 9500;
  const fixedChars = header.length + mcpLine.length + modesLine.length + bootstrap.length + 10;
  const availForDigest = Math.max(0, MAX_SESSION_START_CHARS - fixedChars);
  let memoryDigest = availForDigest >= 80
    ? loadAutoMemoryDigest(cwd, Math.min(2800, availForDigest))
    : '';
  if (memoryDigest.length > availForDigest) {
    memoryDigest = availForDigest > 24
      ? memoryDigest.slice(0, availForDigest - 18).trimEnd() + '\n...(truncated)'
      : '';
  }
  let msg = [header, mcpLine, modesLine, memoryDigest, bootstrap].filter(Boolean).join('\n\n');
  if (msg.length > MAX_SESSION_START_CHARS) {
    msg = msg.slice(0, MAX_SESSION_START_CHARS - 18).trimEnd() + '\n...(truncated)';
  }
  emitOutput(msg);
}

try {
  main();
} catch {
  emitOutput('');
}
process.exit(0);
