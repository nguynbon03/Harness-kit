#!/usr/bin/env node
/**
 * Harness Kit Zero-Dependency Stdio MCP Server (`harness mcp`)
 *
 * Exposes 13 coarse-grained typed tools over newline-delimited JSON-RPC 2.0 stdio:
 *   1. harness_route          — deterministic prompt -> /harness:* + specialist + Vault matches
 *   2. harness_gate           — execute real deterministic domain gates (gitleaks, ast-grep, osv-scanner, sloplint, etc.)
 *   3. harness_vault_search   — search 317+ curated YouTube/GitHub lessons & instincts in lesson-everyday
 *   4. harness_memory_recall  — recall cross-harness Auto-Memory lessons, Failure DNA & handoffs
 *   5. harness_memory_learn   — record a verified project-scoped lesson (c<=3) into Auto-Memory
 *   6. harness_script_list    — list allowlisted bundled operational scripts
 *   7. harness_script_run     — safely run an allowlisted bundled script (execFileSync, realpath contained)
 *   8. harness_receipt_status — inspect signed HMAC verification receipts, dirty edits & optional activation telemetry
 *   9. harness_absorb_check   — deduplicate repos/posts/videos/links against CHERRY_PICK_MATRIX & infer 9-domain targets
 *  10. harness_absorb_audit   — verify 100% verbatim completeness against ABSORB_MANIFEST.json (or diff cloned upstream repo)
 *  11. harness_inventory      — compute 100% live disk inventory (workflows/domains/skills/agents/MCP/CLIs/KEEP repos) & zero-drift check
 *  12. harness_explain        — inspect the live Active 7-Layer Execution Graph (command / KEEP repo / specialist / zero-orphan audit)
 *  13. harness_audit_diff     — diff-driven audit orchestrator: auto-run matching read-only scanners + verified playbooks/lenses + Case Brief
 *
 * Security invariants:
 * - stdout is strictly pure JSON-RPC 2.0 frames (zero stray console.log).
 * - MAX_FRAME_BYTES = 1 MiB enforced BEFORE newline buffering (no OOM DoS).
 * - Batch JSON-RPC arrays rejected (-32600).
 * - Path params & --flag=value/comma args validated against isSensitivePath (.env*, ~/.ssh/**, keys blocked).
 */
'use strict';

const path = require('node:path');

const pkg = require('../package.json');
const { routePrompt } = require('./intent-router.cjs');
const { precheckAbsorbInput } = require('./absorb-precheck.cjs');
const { auditAbsorbManifest, auditUpstreamRepo } = require('./absorb-audit.cjs');
const { collectInventory, checkReadmeDrift } = require('./inventory.cjs');
const { auditActivationGraph, resolveExplainTarget } = require('./activation-graph.cjs');
const { runAuditDiff } = require('./audit-diff.cjs');
const { runGate, listScripts, runAllowlistedScript } = require('./gate-runner.cjs');
const { DOMAIN_TOPIC_MAP, searchVault, checkVaultDuplicate, auditVaultDuplicates } = require('./lesson-vault.cjs');
const { recallMemory, recordLesson, deriveProjectScope } = require('./memory-engine.cjs');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const { readRecentReceipts, verifyReceipt, recordReceipt } = require('../hooks/lib/receipts.cjs');
const { recordActivation, summarizeTelemetry } = require('../hooks/lib/activation-telemetry.cjs');
const {
  resolveCanonicalRepoRoot,
  recordVerifyOutcome,
  getTurnStateStatus,
} = require('../hooks/lib/turn-state.cjs');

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
    description: 'Run deterministic verification gates (security: gitleaks + ast-grep + osv-scanner + OWASP; fe: sloplint + motion-verify + design-md; or be, db, devops, growth, mmo, data, ai, progress, all), record signed HMAC receipt, and return structured PASS/FAIL JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          enum: ['security', 'fe', 'be', 'payment', 'db', 'devops', 'growth', 'mmo', 'data', 'ai', 'progress', 'all'],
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
    description: 'Search the connected Lesson-Everyday YouTube & GitHub Vault (317+ curated real-world lessons & 158 instincts) with Vietnamese/English matching, or audit/check duplicates via mode="check-dup"|"dedup".',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Topic, problem, or title keywords (required for mode="search"; optional title for mode="check-dup").' },
        domain: { type: 'string', description: 'Optional domain filter (fe, be, db, devops, security, mmo, growth, data, ai).' },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Max lessons to return (default 8).' },
        mode: { type: 'string', enum: ['search', 'check-dup', 'dedup'], description: 'Operation mode: "search" (default), "check-dup", or "dedup".' },
        url: { type: 'string', description: 'Source URL to check for exact/multi-part duplicates when mode="check-dup".' },
        keywords: { type: 'string', description: 'Optional comma-separated keywords when mode="check-dup".' },
        threshold: { type: 'number', minimum: 0.1, maximum: 0.99, description: 'Optional similarity threshold (0.1-0.99) for "check-dup" or "dedup".' },
      },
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
    description: 'Persist a verified, secret-redacted project-scoped lesson (confidence capped <= 3 via MCP) into cross-harness Auto-Memory.',
    inputSchema: {
      type: 'object',
      properties: {
        trigger: { type: 'string', description: 'Situation or error signature when this lesson applies.' },
        rule: { type: 'string', description: 'Actionable engineering rule or verified fix.' },
        scope: { type: 'string', enum: ['project'], description: 'Always project-scoped via MCP (global rules require explicit CLI).' },
        consequence: { type: 'string', description: 'Optional brief reason why this rule matters.' },
        confidence: { type: 'integer', minimum: 1, maximum: 3, description: 'Confidence score 1-3 (default 3, capped at 3 via MCP).' },
        cwd: { type: 'string', description: 'Repo path used for project scope.' },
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
    description: 'Execute an allowlisted bundled Harness Kit script safely via execFileSync (no shell interpolation, realpath contained, sensitive paths & write flags blocked).',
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
    description: 'Inspect verified HMAC-SHA256 verification receipts, dirty edited-file status, and optional activation telemetry summary for a repository.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Repository directory to filter receipts (defaults to cwd).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max recent receipts to inspect (default 10).' },
        include_telemetry: { type: 'boolean', description: 'When true, attach activation telemetry summary (gate compliance, specialist dispatches, unused roles).' },
        days: { type: 'integer', minimum: 1, maximum: 90, description: 'Lookback window in days when include_telemetry is true (default 7).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'harness_absorb_check',
    description: 'Pre-check GitHub/GitLab repos, X/Reddit/YouTube/blog URLs against docs/CHERRY_PICK_MATRIX.md, detect duplicates vs net-new sources, and infer target /harness:<domain> merge placement & owning specialist.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Prompt text or newline/space-separated URLs to pre-check for Universal Absorb.' },
      },
      required: ['input'],
      additionalProperties: false,
    },
  },
  {
    name: 'harness_absorb_audit',
    description: 'Audit 100% verbatim absorption completeness against docs/ABSORB_MANIFEST.json & docs/CHERRY_PICK_MATRIX.md (zero missing, truncated, or stub files), or diff a shallow-cloned upstream repo directory.',
    inputSchema: {
      type: 'object',
      properties: {
        upstream_dir: { type: 'string', description: 'Optional path to a cloned upstream repo directory for live upstream diff checking.' },
        repo: { type: 'string', description: 'Repository slug (owner/name) required when upstream_dir is provided.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'harness_inventory',
    description: 'Compute 100% live disk inventory of Harness Kit (workflows, domains, core skills, agents, MCP tools, CLIs, KEEP repos) and optionally verify zero hardcoded/drifted metrics in README.md and docs.',
    inputSchema: {
      type: 'object',
      properties: {
        check_drift: { type: 'boolean', description: 'When true, run fail-closed drift verification against README.md & CHERRY_PICK_MATRIX.md.' },
        format: { type: 'string', enum: ['summary', 'full'], description: 'Return compact totals summary (default) or full per-command breakdown.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'harness_explain',
    description: 'Inspect the live Active 7-Layer Execution Graph mapping any /harness:* command, KEEP repo, or specialist agent across hooks, gates, scripts, and CLIs, or verify zero orphan KEEP repos.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Optional /harness:* command, KEEP repo slug/id, or specialist agent name.' },
        kind: { type: 'string', enum: ['auto', 'command', 'repo', 'agent', 'summary', 'orphans'], description: 'Lookup mode (default auto).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'harness_audit_diff',
    description: 'Deterministic diff-driven audit orchestrator: inspects git diff/working tree, executes all matching allowlisted read-only scanners, selects verified-on-disk playbooks/lenses per verifier (code-reviewer, security-auditor, ui-qa), and emits a ready Case Brief.',
    inputSchema: {
      type: 'object',
      properties: {
        target_dir: { type: 'string', description: 'Target repository directory (defaults to cwd).' },
        base: { type: 'string', description: 'Optional git base ref (e.g. HEAD~1, main) to diff against.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Optional explicit relative file list to audit instead of git diff.' },
        plan_only: { type: 'boolean', description: 'When true, compute risk tier, scanners & playbooks without executing scanner subprocesses.' },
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

function assertSafePathArg(val, label, baseCwd = '') {
  if (val === undefined || val === null || val === '') return;
  if (typeof val !== 'string') throw Object.assign(new Error(`${label} must be a string`), { rpcCode: -32602 });

  const candidates = new Set([val]);
  const eqIdx = val.indexOf('=');
  if (eqIdx >= 0) {
    const rhs = val.slice(eqIdx + 1).trim();
    if (rhs) {
      candidates.add(rhs);
      for (const seg of rhs.split(',')) {
        if (seg.trim()) candidates.add(seg.trim());
      }
    }
  }
  if (val.includes(',')) {
    for (const seg of val.split(',')) {
      if (seg.trim()) candidates.add(seg.trim());
    }
  }

  for (const cand of candidates) {
    const hit = isSensitivePath(cand, baseCwd);
    if (hit) {
      throw Object.assign(new Error(`Blocked sensitive path in ${label}: ${hit}`), { rpcCode: -32602 });
    }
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
      const res = runGate(args.domain, args.target_dir || process.cwd(), { deep: Boolean(args.deep) });
      // Only full-repo audits on non-vacuous Stop-Gate domains can clear the Stop Verification Gate
      // (`fe` only clears its own Shift-Left domain state, never bypassing full-repo test/security Stop Gate)
      const STOP_GATE_DOMAINS = new Set(['security', 'be', 'payment', 'db', 'devops', 'ai', 'all']);
      const canonicalRoot = res && res.targetDir ? resolveCanonicalRepoRoot(res.targetDir) : '';
      const fullRepo = Boolean(res && res.targetDir && res.targetDir === canonicalRoot);
      if (res && res.targetDir && STOP_GATE_DOMAINS.has(res.domain) && (res.passed > 0 || res.failed > 0)) {
        const cmdLabel = `harness gate ${res.domain}`;
        const exitCode = res.ok ? 0 : 1;
        try {
          recordReceipt({ cwd: res.targetDir, command: cmdLabel, exitCode, harness: 'harness-mcp', fullRepo });
          if (fullRepo || exitCode !== 0) {
            recordVerifyOutcome(res.targetDir, cmdLabel, exitCode, { fullRepo });
          }
        } catch {}
      } else if (res && res.targetDir && res.domain === 'fe' && res.ok && fullRepo) {
        const nonVacuousFe = Array.isArray(res.results) && res.results.some((r) => r.name === 'sloplint' && r.status === 'pass');
        if (nonVacuousFe) {
          try {
            recordVerifyOutcome(res.targetDir, 'harness gate fe .', 0, { clearsTurnState: false, fullRepo: true });
          } catch {}
        }
      }
      if (res && res.targetDir) {
        try {
          recordActivation({
            op: 'gate_run',
            harness: 'harness-mcp',
            repo: deriveProjectScope(res.targetDir),
            attrs: { domain: res.domain, exitCode: res.ok ? 0 : 1, fullRepo },
          });
        } catch {}
      }
      return res;
    }
    case 'harness_vault_search': {
      const allowedKeys = new Set(['query', 'domain', 'limit', 'mode', 'url', 'keywords', 'threshold']);
      for (const k of Object.keys(args)) {
        if (!allowedKeys.has(k)) {
          throw Object.assign(new Error(`Unknown argument "${k}" for harness_vault_search`), { rpcCode: -32602 });
        }
      }
      const mode = args.mode === undefined ? 'search' : args.mode;
      if (mode !== 'search' && mode !== 'check-dup' && mode !== 'dedup') {
        throw Object.assign(new Error('mode must be "search", "check-dup", or "dedup"'), { rpcCode: -32602 });
      }
      if (args.query !== undefined) {
        if (typeof args.query !== 'string') {
          throw Object.assign(new Error('query must be a string'), { rpcCode: -32602 });
        }
        if (args.query.length > 2000) {
          throw Object.assign(new Error('query exceeds maximum length of 2000 characters'), { rpcCode: -32602 });
        }
      }
      let normalizedDomain;
      if (args.domain !== undefined) {
        if (typeof args.domain !== 'string') {
          throw Object.assign(new Error('domain must be a string'), { rpcCode: -32602 });
        }
        if (args.domain.length > 64) {
          throw Object.assign(new Error('domain exceeds maximum length of 64 characters'), { rpcCode: -32602 });
        }
        const domKey = args.domain.toLowerCase();
        if (!Object.hasOwn(DOMAIN_TOPIC_MAP, domKey)) {
          throw Object.assign(
            new Error(`Invalid domain. Must be one of: ${Object.keys(DOMAIN_TOPIC_MAP).join(', ')}`),
            { rpcCode: -32602 }
          );
        }
        normalizedDomain = domKey;
      }
      if (args.url !== undefined) {
        if (typeof args.url !== 'string') {
          throw Object.assign(new Error('url must be a string'), { rpcCode: -32602 });
        }
        if (args.url.length > 2048) {
          throw Object.assign(new Error('url exceeds maximum length of 2048 characters'), { rpcCode: -32602 });
        }
      }
      if (args.keywords !== undefined) {
        if (typeof args.keywords !== 'string') {
          throw Object.assign(new Error('keywords must be a string'), { rpcCode: -32602 });
        }
        if (args.keywords.length > 1000) {
          throw Object.assign(new Error('keywords exceeds maximum length of 1000 characters'), { rpcCode: -32602 });
        }
      }
      let limit = 8;
      if (args.limit !== undefined) {
        if (typeof args.limit !== 'number' || !Number.isInteger(args.limit) || args.limit < 1 || args.limit > 20) {
          throw Object.assign(new Error('limit must be an integer between 1 and 20'), { rpcCode: -32602 });
        }
        limit = args.limit;
      }
      let threshold;
      if (args.threshold !== undefined) {
        if (typeof args.threshold !== 'number' || !Number.isFinite(args.threshold) || args.threshold < 0.1 || args.threshold > 0.99) {
          throw Object.assign(new Error('threshold must be a number between 0.1 and 0.99'), { rpcCode: -32602 });
        }
        threshold = args.threshold;
      }
      if (mode === 'dedup') {
        return auditVaultDuplicates({ threshold });
      }
      if (mode === 'check-dup') {
        const rawUrl = String(args.url || '').trim();
        const rawQuery = String(args.query || '').trim();
        if (!rawUrl && !rawQuery) {
          throw Object.assign(new Error('url or query must be a non-empty string when mode="check-dup"'), { rpcCode: -32602 });
        }
        const queryIsHttp = /^https?:\/\//i.test(rawQuery);
        return checkVaultDuplicate(
          {
            url: rawUrl || (queryIsHttp ? rawQuery : ''),
            title: rawUrl ? rawQuery : (queryIsHttp ? '' : rawQuery),
            keywords: String(args.keywords || ''),
          },
          { threshold }
        );
      }
      if (typeof args.query !== 'string') {
        throw Object.assign(new Error('query must be a string'), { rpcCode: -32602 });
      }
      return searchVault(args.query, { domain: normalizedDomain, limit });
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
      // MCP tool calls are untrusted relative to explicit human CLI: always scope to project and cap confidence <= 3
      const scope = deriveProjectScope(args.cwd || process.cwd());
      const confidence = Math.min(3, Math.max(1, Number(args.confidence) || 3));
      return recordLesson(
        {
          trigger: args.trigger,
          rule: args.rule,
          scope,
          consequence: typeof args.consequence === 'string' ? args.consequence : '',
          confidence,
          source: 'harness-mcp',
        },
        { maxConfidence: 3 }
      );
    }
    case 'harness_script_list': {
      return { scripts: listScripts(typeof args.domain === 'string' ? args.domain : '') };
    }
    case 'harness_script_run': {
      if (typeof args.script_id !== 'string' || !args.script_id.trim()) {
        throw Object.assign(new Error('script_id must be a non-empty string'), { rpcCode: -32602 });
      }
      assertSafePathArg(args.cwd, 'cwd');
      if (args.args !== undefined && !Array.isArray(args.args)) {
        throw Object.assign(new Error('args must be an array of strings'), { rpcCode: -32602 });
      }
      const effectiveCwd = args.cwd || process.cwd();
      const rawArgs = Array.isArray(args.args) ? args.args : [];
      for (const a of rawArgs) assertSafePathArg(String(a), 'args', effectiveCwd);
      const runRes = runAllowlistedScript(args.script_id, rawArgs, { cwd: effectiveCwd });
      try {
        recordActivation({
          op: 'script_run',
          harness: 'harness-mcp',
          repo: deriveProjectScope(effectiveCwd),
          attrs: { scriptId: args.script_id, exitCode: runRes.exitCode },
        });
      } catch {}
      return runRes;
    }
    case 'harness_receipt_status': {
      assertSafePathArg(args.cwd, 'cwd');
      const targetCwd = path.resolve(args.cwd || process.cwd());
      const repoRoot = resolveCanonicalRepoRoot(targetCwd);
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 10));
      const all = readRecentReceipts({ limit: 150 });
      const rootCache = new Map();
      const cachedRoot = (dir) => {
        if (!rootCache.has(dir)) rootCache.set(dir, resolveCanonicalRepoRoot(dir));
        return rootCache.get(dir);
      };
      const matched = all
        .filter((r) => r && r.cwd && cachedRoot(r.cwd) === repoRoot)
        .slice(-limit)
        .map((r) => ({
          ts: r.ts,
          cwd: r.cwd,
          command: r.command,
          exitCode: r.exitCode,
          fullRepo: r.fullRepo !== false,
          verified: verifyReceipt(r),
        }));
      const lastPass = [...matched].reverse().find((r) => r.verified && r.exitCode === 0 && r.fullRepo) || null;
      const turnStatus = getTurnStateStatus(targetCwd);
      const lastPassTs = lastPass ? Date.parse(lastPass.ts || '') : 0;
      const hasValidPass = Boolean(lastPass && Number.isFinite(lastPassTs) && lastPassTs >= turnStatus.lastEditTs);
      const dirtyEditedFiles = turnStatus.lastEditTs > lastPassTs ? turnStatus.editedFiles : [];
      const payload = {
        cwd: targetCwd,
        repoRoot,
        totalMatched: matched.length,
        hasValidPass,
        lastPass,
        lastEditTs: turnStatus.lastEditTs,
        dirtyEditedFiles,
        receipts: matched,
      };
      if (args.include_telemetry === true) {
        const days = Math.max(1, Math.min(90, Number(args.days) || 7));
        payload.telemetry = summarizeTelemetry({ days, repo: deriveProjectScope(repoRoot) });
      }
      return payload;
    }
    case 'harness_absorb_check': {
      if (typeof args.input !== 'string' || !args.input.trim()) {
        throw Object.assign(new Error('input must be a non-empty string'), { rpcCode: -32602 });
      }
      return precheckAbsorbInput(args.input);
    }
    case 'harness_absorb_audit': {
      const allowedKeys = new Set(['upstream_dir', 'repo']);
      for (const k of Object.keys(args)) {
        if (!allowedKeys.has(k)) {
          throw Object.assign(new Error(`Unknown argument "${k}" for harness_absorb_audit`), { rpcCode: -32602 });
        }
      }
      if (args.repo !== undefined && args.upstream_dir === undefined) {
        throw Object.assign(new Error('upstream_dir is required when repo is provided'), { rpcCode: -32602 });
      }
      if (args.upstream_dir !== undefined) {
        if (typeof args.upstream_dir !== 'string' || !args.upstream_dir.trim()) {
          throw Object.assign(new Error('upstream_dir must be a non-empty string'), { rpcCode: -32602 });
        }
        if (typeof args.repo !== 'string' || !args.repo.trim()) {
          throw Object.assign(new Error('repo must be a non-empty string when upstream_dir is set'), { rpcCode: -32602 });
        }
        assertSafePathArg(args.upstream_dir, 'upstream_dir');
        return auditUpstreamRepo(args.upstream_dir, args.repo, undefined, { redactPaths: true });
      }
      return auditAbsorbManifest();
    }
    case 'harness_inventory': {
      const allowedKeys = new Set(['check_drift', 'format']);
      for (const k of Object.keys(args)) {
        if (!allowedKeys.has(k)) {
          throw Object.assign(new Error(`Unknown argument "${k}" for harness_inventory`), { rpcCode: -32602 });
        }
      }
      if (args.check_drift !== undefined && typeof args.check_drift !== 'boolean') {
        throw Object.assign(new Error('check_drift must be a boolean'), { rpcCode: -32602 });
      }
      if (args.format !== undefined && args.format !== 'summary' && args.format !== 'full') {
        throw Object.assign(new Error('format must be "summary" or "full"'), { rpcCode: -32602 });
      }
      const inv = collectInventory();
      const format = args.format || 'summary';
      const payload = format === 'full'
        ? inv
        : {
            version: inv.version,
            generatedAt: inv.generatedAt,
            totals: inv.totals,
            subAssets: inv.subAssets,
            detachedRepos: inv.absorb.detachedRepos,
          };
      if (args.check_drift) {
        const drift = checkReadmeDrift(undefined, inv);
        return {
          ok: drift.ok,
          drifts: drift.drifts,
          ...payload,
        };
      }
      return { ok: true, ...payload };
    }
    case 'harness_explain': {
      const allowedKeys = new Set(['target', 'kind']);
      for (const k of Object.keys(args)) {
        if (!allowedKeys.has(k)) {
          throw Object.assign(new Error(`Unknown argument "${k}" for harness_explain`), { rpcCode: -32602 });
        }
      }
      if (args.target !== undefined && typeof args.target !== 'string') {
        throw Object.assign(new Error('target must be a string'), { rpcCode: -32602 });
      }
      const validKinds = new Set(['auto', 'command', 'repo', 'agent', 'summary', 'orphans']);
      const kind = args.kind || 'auto';
      if (!validKinds.has(kind)) {
        throw Object.assign(new Error(`Invalid kind "${kind}" for harness_explain`), { rpcCode: -32602 });
      }
      const audit = auditActivationGraph();
      if (kind === 'orphans') {
        return { ok: audit.ok, kind: 'orphans', errors: audit.errors, orphans: audit.graph.orphans, totals: audit.totals };
      }
      return resolveExplainTarget(args.target || '', audit.graph, kind);
    }
    case 'harness_audit_diff': {
      const allowedKeys = new Set(['target_dir', 'base', 'files', 'plan_only']);
      for (const k of Object.keys(args)) {
        if (!allowedKeys.has(k)) {
          throw Object.assign(new Error(`Unknown argument "${k}" for harness_audit_diff`), { rpcCode: -32602 });
        }
      }
      assertSafePathArg(args.target_dir, 'target_dir');
      if (args.base !== undefined && typeof args.base !== 'string') {
        throw Object.assign(new Error('base must be a string'), { rpcCode: -32602 });
      }
      if (args.plan_only !== undefined && typeof args.plan_only !== 'boolean') {
        throw Object.assign(new Error('plan_only must be a boolean'), { rpcCode: -32602 });
      }
      let filesArg;
      if (args.files !== undefined) {
        if (!Array.isArray(args.files) || args.files.length > 500 || !args.files.every((f) => typeof f === 'string')) {
          throw Object.assign(new Error('files must be an array of at most 500 strings'), { rpcCode: -32602 });
        }
        for (const f of args.files) assertSafePathArg(f, 'files', args.target_dir || process.cwd());
        filesArg = args.files;
      }
      try {
        return runAuditDiff(args.target_dir || process.cwd(), {
          base: args.base,
          files: filesArg,
          planOnly: Boolean(args.plan_only),
          strict: false,
          harness: 'harness-mcp',
        });
      } catch (err) {
        if (err && /(?:Invalid|unsafe|escaping|Blocked sensitive|Refusing broad|Symlink escapes)/i.test(String(err.message || ''))) {
          throw Object.assign(new Error(err.message), { rpcCode: -32602 });
        }
        throw err;
      }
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
    if (isNotification) return;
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
    if (!isNotification) sendFrame({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    const toolName = params && params.name;
    const toolArgs = (params && params.arguments) || {};
    try {
      const payload = handleToolCall(toolName, toolArgs);
      if (isNotification) return;
      sendFrame({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          isError: Boolean(payload && (payload.ok === false || payload.status === 'fail')),
        },
      });
    } catch (err) {
      if (isNotification) return;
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

function createFrameReader(onLine, onOversized, maxBytes = MAX_FRAME_BYTES) {
  let chunks = [];
  let bufferedBytes = 0;
  let droppingOversized = false;

  const emitLine = (buf) => {
    let line = buf.toString('utf8');
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!line.trim()) return;
    onLine(line);
  };

  return {
    push(chunk) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      let offset = 0;
      while (offset < buf.length) {
        const nl = buf.indexOf(0x0a, offset);
        if (nl === -1) {
          const sliceLen = buf.length - offset;
          if (!droppingOversized) {
            if (bufferedBytes + sliceLen > maxBytes) {
              chunks = [];
              bufferedBytes = 0;
              droppingOversized = true;
              onOversized();
            } else {
              chunks.push(buf.subarray(offset));
              bufferedBytes += sliceLen;
            }
          }
          return;
        }
        const seg = buf.subarray(offset, nl);
        offset = nl + 1;
        if (droppingOversized) {
          droppingOversized = false;
          continue;
        }
        if (bufferedBytes + seg.length > maxBytes) {
          chunks = [];
          bufferedBytes = 0;
          onOversized();
          continue;
        }
        const full = chunks.length > 0 ? Buffer.concat([...chunks, seg]) : seg;
        chunks = [];
        bufferedBytes = 0;
        emitLine(full);
      }
    },
    end() {
      if (droppingOversized) {
        droppingOversized = false;
        return;
      }
      if (bufferedBytes > 0) {
        const full = Buffer.concat(chunks);
        chunks = [];
        bufferedBytes = 0;
        emitLine(full);
      }
    },
  };
}

function startServer() {
  const reader = createFrameReader(
    (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        sendError(null, -32700, 'Parse error');
        return;
      }
      handleMessage(parsed);
    },
    () => {
      sendError(null, -32600, `Frame exceeds ${MAX_FRAME_BYTES} byte safety cap`);
    },
    MAX_FRAME_BYTES
  );

  process.stdin.on('data', (chunk) => reader.push(chunk));
  process.stdin.on('end', () => reader.end());
  process.stdin.resume();
}

if (require.main === module) {
  startServer();
}

module.exports = { TOOLS, MAX_FRAME_BYTES, createFrameReader, handleToolCall, handleMessage };
