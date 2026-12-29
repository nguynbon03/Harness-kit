#!/usr/bin/env node
/**
 * Harness Kit Zero-Dependency Stdio MCP Server (`harness mcp`)
 *
 * Exposes 8 coarse-grained typed tools over newline-delimited JSON-RPC 2.0 stdio:
 *   1. harness_route          — deterministic prompt -> /harness:* + specialist + Vault matches
 *   2. harness_gate           — execute real deterministic domain gates (gitleaks, ast-grep, osv-scanner, etc.)
 *   3. harness_vault_search   — search 317+ curated YouTube/GitHub lessons & instincts in lesson-everyday
 *   4. harness_memory_recall  — recall cross-harness Auto-Memory lessons, Failure DNA & handoffs
 *   5. harness_memory_learn   — record a verified durable lesson into Auto-Memory
 *   6. harness_script_list    — list allowlisted bundled operational scripts
 *   7. harness_script_run     — safely run an allowlisted bundled script (execFileSync, realpath contained)
 *   8. harness_receipt_status — inspect signed HMAC verification receipts & dirty edit status
 *
 * Security invariants:
 * - stdout is strictly pure JSON-RPC 2.0 frames (zero stray console.log).
 * - MAX_FRAME_BYTES = 1 MiB (oversized lines rejected cleanly with -32600).
 * - Batch JSON-RPC arrays rejected (-32600).
 * - Path params validated against isSensitivePath (.env*, ~/.ssh/**, keys blocked).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const pkg = require('../package.json');
const { routePrompt } = require('./intent-router.cjs');
const { runGate, listScripts, runAllowlistedScript } = require('./gate-runner.cjs');
const { searchVault } = require('./lesson-vault.cjs');
const { recallMemory, recordLesson, deriveProjectScope } = require('./memory-engine.cjs');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const { readRecentReceipts, verifyReceipt } = require('../hooks/lib/receipts.cjs');

const MAX_FRAME_BYTES = 1024 * 1024;
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-03-26', '2024-11-05'];

const TOOLS = [
  {
    name: 'harness_route',
    description: 'Deterministic prompt router returning matched /harness:* workflow/domain, owning specialist agent, runnable gate/scripts, and matching Lesson-Everyday YouTube Vault & Auto-Memory lessons.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'User request or task prompt (Vietnamese or English).' },
        cwd: { type: 'string', description: 'Optional repository working directory.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'harness_gate',
    description: 'Run deterministic verification gates (security: gitleaks + ast-grep + osv-scanner + OWASP; or be, db, devops, growth, mmo, data, ai, progress, all) and return structured PASS/FAIL JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          enum: ['security', 'be', 'payment', 'db', 'devops', 'growth', 'mmo', 'data', 'ai', 'progress', 'all'],
          description: 'Target domain gate suite to execute.',
        },
        target_dir: { type: 'string', description: 'Target project directory to scan (defaults to cwd).' },
        deep: { type: 'boolean', description: 'Enable optional deeper scanners (e.g. semgrep) when installed.' },
      },
      required: ['domain'],
      additionalProperties: false,
    },
  },
  {
    name: 'harness_vault_search',
    description: 'Search the connected Lesson-Everyday YouTube & GitHub Vault (317+ curated real-world lessons & 158 instincts) with Vietnamese/English diacritic-insensitive matching.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Topic, problem, or technology keywords to search.' },
        domain: { type: 'string', description: 'Optional domain filter (fe, be, db, devops, security, mmo, growth, data, ai).' },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Max lessons to return (default 8).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'harness_memory_recall',
    description: 'Recall persistent cross-harness Auto-Memory lessons, recent Failure DNA, active repo handoff, and matching Vault lessons.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (empty string returns top lessons & handoff).' },
        cwd: { type: 'string', description: 'Optional repo directory for scoped handoff recall.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'harness_memory_learn',
    description: 'Persist a verified, secret-redacted behavioral lesson into cross-harness Auto-Memory.',
    inputSchema: {
      type: 'object',
      properties: {
        trigger: { type: 'string', description: 'Situation or error signature when this lesson applies.' },
        rule: { type: 'string', description: 'Actionable engineering rule or verified fix.' },
        scope: { type: 'string', enum: ['global', 'project'], description: 'global (default) or project.' },
        consequence: { type: 'string', description: 'Optional brief reason why this rule matters.' },
        confidence: { type: 'integer', minimum: 1, maximum: 5, description: 'Confidence score 1-5 (default 4).' },
        cwd: { type: 'string', description: 'Repo path used when scope is project.' },
      },
      required: ['trigger', 'rule'],
      additionalProperties: false,
    },
  },
  {
    name: 'harness_script_list',
    description: 'List allowlisted executable scripts bundled inside Harness Kit (optionally filtered by domain).',
    inputSchema: {
      type: 'object',
      properties: {
        domain: { type: 'string', description: 'Optional domain filter (fe, be, db, devops, security, mmo, growth, data, research, review, init, plan).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'harness_script_run',
    description: 'Execute an allowlisted bundled Harness Kit script safely via execFileSync (no shell interpolation, realpath contained).',
    inputSchema: {
      type: 'object',
      properties: {
        script_id: { type: 'string', description: 'Exact script ID from harness_script_list.' },
        args: { type: 'array', items: { type: 'string' }, description: 'Argument array passed to the script.' },
        cwd: { type: 'string', description: 'Optional working directory.' },
      },
      required: ['script_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'harness_receipt_status',
    description: 'Inspect verified HMAC-SHA256 verification receipts recorded by PostToolUse for a repository.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Repository directory to filter receipts (defaults to cwd).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max recent receipts to inspect (default 10).' },
      },
      additionalProperties: false,
    },
  },
];

function sendFrame(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  sendFrame({ jsonrpc: '2.0', id: id ?? null, error: err });
}

function assertSafePathArg(val, label) {
  if (val === undefined || val === null || val === '') return;
  if (typeof val !== 'string') throw Object.assign(new Error(`${label} must be a string`), { rpcCode: -32602 });
  const hit = isSensitivePath(val);
  if (hit) {
    throw Object.assign(new Error(`Blocked sensitive path in ${label}: ${hit}`), { rpcCode: -32602 });
  }
}

function handleToolCall(name, args = {}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw Object.assign(new Error('arguments must be a JSON object'), { rpcCode: -32602 });
  }

  switch (name) {
    case 'harness_route': {
      if (typeof args.prompt !== 'string' || !args.prompt.trim()) {
        throw Object.assign(new Error('prompt must be a non-empty string'), { rpcCode: -32602 });
      }
      assertSafePathArg(args.cwd, 'cwd');
      return routePrompt(args.prompt, { cwd: args.cwd || process.cwd() });
    }
    case 'harness_gate': {
      if (typeof args.domain !== 'string' || !args.domain.trim()) {
        throw Object.assign(new Error('domain must be a string'), { rpcCode: -32602 });
      }
      assertSafePathArg(args.target_dir, 'target_dir');
      return runGate(args.domain, args.target_dir || process.cwd(), { deep: Boolean(args.deep) });
    }
    case 'harness_vault_search': {
      if (typeof args.query !== 'string') {
        throw Object.assign(new Error('query must be a string'), { rpcCode: -32602 });
      }
      const limit = Math.max(1, Math.min(20, Number(args.limit) || 8));
      return searchVault(args.query, { domain: args.domain || undefined, limit });
    }
    case 'harness_memory_recall': {
      assertSafePathArg(args.cwd, 'cwd');
      return recallMemory(typeof args.query === 'string' ? args.query : '', { cwd: args.cwd || process.cwd() });
    }
    case 'harness_memory_learn': {
      if (typeof args.trigger !== 'string' || !args.trigger.trim() || typeof args.rule !== 'string' || !args.rule.trim()) {
        throw Object.assign(new Error('trigger and rule must be non-empty strings'), { rpcCode: -32602 });
      }
      assertSafePathArg(args.cwd, 'cwd');
      const scope = args.scope === 'project' ? deriveProjectScope(args.cwd || process.cwd()) : 'global';
      return recordLesson({
        trigger: args.trigger,
        rule: args.rule,
        scope,
        consequence: typeof args.consequence === 'string' ? args.consequence : '',
        confidence: Number(args.confidence) || 4,
        source: 'harness-mcp',
      });
    }
    case 'harness_script_list': {
      return { scripts: listScripts(typeof args.domain === 'string' ? args.domain : '') };
    }
    case 'harness_script_run': {
      if (typeof args.script_id !== 'string' || !args.script_id.trim()) {
        throw Object.assign(new Error('script_id must be a non-empty string'), { rpcCode: -32602 });
      }
      assertSafePathArg(args.cwd, 'cwd');
      const rawArgs = Array.isArray(args.args) ? args.args : [];
      for (const a of rawArgs) assertSafePathArg(String(a), 'args');
      return runAllowlistedScript(args.script_id, rawArgs, { cwd: args.cwd || process.cwd() });
    }
    case 'harness_receipt_status': {
      assertSafePathArg(args.cwd, 'cwd');
      const targetCwd = path.resolve(args.cwd || process.cwd());
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 10));
      const all = readRecentReceipts({ limit: 100 });
      const matched = all
        .filter((r) => !r.cwd || path.resolve(r.cwd) === targetCwd || targetCwd.startsWith(path.resolve(r.cwd) + path.sep))
        .slice(-limit)
        .map((r) => ({
          ts: r.ts,
          cwd: r.cwd,
          command: r.command,
          exitCode: r.exitCode,
          verified: verifyReceipt(r),
        }));
      const lastPass = [...matched].reverse().find((r) => r.verified && r.exitCode === 0) || null;
      return {
        cwd: targetCwd,
        totalMatched: matched.length,
        hasValidPass: Boolean(lastPass),
        lastPass,
        receipts: matched,
      };
    }
    default:
      throw Object.assign(new Error(`Unknown tool: ${name}`), { rpcCode: -32602 });
  }
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    sendError(null, -32600, 'Invalid Request: batch arrays and non-object frames are not supported');
    return;
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined;

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return;
  }

  if (method === 'initialize') {
    const clientVer = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(clientVer) ? clientVer : SUPPORTED_PROTOCOL_VERSIONS[0];
    sendFrame({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'harness-kit', version: pkg.version },
      },
    });
    return;
  }

  if (method === 'ping') {
    if (!isNotification) sendFrame({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    sendFrame({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    const toolName = params && params.name;
    const toolArgs = (params && params.arguments) || {};
    try {
      const payload = handleToolCall(toolName, toolArgs);
      sendFrame({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          isError: Boolean(payload && payload.ok === false),
        },
      });
    } catch (err) {
      if (err && typeof err.rpcCode === 'number') {
        sendError(id, err.rpcCode, err.message);
      } else {
        sendFrame({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err.message || String(err) }) }],
            isError: true,
          },
        });
      }
    }
    return;
  }

  if (!isNotification) {
    sendError(id, -32601, `Method not found: ${String(method || '')}`);
  }
}

function startServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line || !line.trim()) return;
    if (Buffer.byteLength(line, 'utf8') > MAX_FRAME_BYTES) {
      sendError(null, -32600, `Frame exceeds ${MAX_FRAME_BYTES} byte safety cap`);
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      sendError(null, -32700, 'Parse error');
      return;
    }
    handleMessage(parsed);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { TOOLS, handleToolCall, handleMessage };
