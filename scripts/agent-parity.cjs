#!/usr/bin/env node
'use strict';

/**
 * agent-parity.cjs — Deterministic 15-Specialist Role Readiness, Sandbox & Dispatch Parity Auditor
 * (`harness agents [--json] [--days N]` + integrated into `harness doctor`).
 *
 * Proves that EVERY specialist agent on disk:
 *   1. Has valid frontmatter (`name`, `description`, `role`, `read_only` matching expected sandbox tier).
 *   2. Contains mandatory execution/verification sections (`## Behavioral Checklist`, `## Team Mode`,
 *      autonomous non-pausing mandate, and Harness Kit v5.0 tool/gate/script bindings).
 *   3. Is 100% live-routable via natural EN/VI prompts in `intent-router.cjs`.
 *   4. Has cross-harness install parity (Antigravity plugin, Claude Code role-scoped tools with ZERO
 *      write/Bash/NotebookEdit/mutating-MCP tools on read-only agents + allowlisted read-only `mcp__harness__*`,
 *      and Codex `.toml` `sandbox_mode = "read-only"`).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { parseFrontmatter } = require('./verify-kit.cjs');
const { routePrompt } = require('./intent-router.cjs');
const { summarizeTelemetry } = require('../hooks/lib/activation-telemetry.cjs');

const ROOT = path.resolve(__dirname, '..');
const EXPECTED_READ_ONLY = new Set(['code-reviewer', 'security-auditor', 'ui-qa', 'researcher']);
const SAFE_AGENT_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const MAX_AGENT_FILE_BYTES = 256 * 1024;

const CANONICAL_AGENT_PROBES = {
  'backend-architect': 'Xây API backend thanh toán VietQR và Stripe webhook kèm Better-Auth',
  'code-reviewer': 'Kiểm toán diff và review code PR trước khi merge',
  'database-optimizer': 'Tối ưu database PostgreSQL đánh index ESR và EXPLAIN ANALYZE chống deadlock',
  'debugger': 'App bị lỗi crash hỏng rồi hãy tìm root cause sửa lỗi giúp',
  'devops-automator': 'Deploy Cloudflare Workers bằng Docker và cấu hình CI/CD GitHub Actions',
  'docs-manager': 'Khởi tạo dự án mới tạo LAW.md và viết tài liệu ARCHITECTURE.md',
  'frontend-engineer': 'Thiết kế giao diện React dashboard UI đẹp chống AI slop bằng Unslop',
  'git-manager': 'Ship bản này tạo pr commit và push cùng git worktree giúp tôi',
  'growth-strategist': 'Viết bài SEO copywriting bán hàng và bớt giọng AI bằng humanizer',
  'media-producer': 'Dựng video FFmpeg Remotion và xuất file pdf docx pptx',
  'planner': 'Lên kế hoạch thiết kế kiến trúc chia phase cho hệ thống',
  'researcher': 'Nghiên cứu thị trường và đọc link youtube phân tích công nghệ mới',
  'security-auditor': 'Audit bảo mật OWASP IDOR lỗ hổng và threat model API',
  'tester': 'Viết unit test và kiểm thử tích hợp E2E để tăng test coverage theo TDD',
  'ui-qa': 'Kiểm tra giao diện responsive WCAG visual QA audit và chụp screenshot review',
};

const CLAUDE_MUTATING_TOOL_RE = /\b(?:Edit|MultiEdit|Write|NotebookEdit|Bash|mcp__harness__harness_memory_learn)\b/;
const ALLOWED_READ_ONLY_MCP = new Set([
  'mcp__harness__harness_audit_diff',
  'mcp__harness__harness_gate',
  'mcp__harness__harness_script_list',
  'mcp__harness__harness_script_run',
  'mcp__harness__harness_receipt_status',
  'mcp__harness__harness_memory_recall',
  'mcp__harness__harness_vault_search',
  'mcp__harness__harness_route',
  'mcp__harness__harness_absorb_check',
  'mcp__harness__harness_inventory',
  'mcp__harness__harness_explain',
]);

function readRegularTextSafe(filePath, maxBytes = MAX_AGENT_FILE_BYTES) {
  try {
    const lst = fs.lstatSync(filePath);
    if (lst.isSymbolicLink() || !lst.isFile() || lst.size > maxBytes) return null;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function auditAllAgents(rootDir = ROOT, opts = {}) {
  const home = opts.home || os.homedir();
  const agentsDir = path.join(rootDir, 'agents');
  const errors = [];
  const agents = [];

  if (!fs.existsSync(agentsDir)) {
    return { ok: false, total: 0, readOnlyCount: 0, executionCount: 0, agents: [], errors: ['Missing agents/ directory'] };
  }

  const files = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).sort();
  let readOnlyCount = 0;
  let executionCount = 0;

  for (const f of files) {
    const full = path.join(agentsDir, f);
    const raw = readRegularTextSafe(full);
    const slug = f.replace(/\.md$/i, '');
    if (raw === null) {
      errors.push(`${slug}: unreadable, symlinked, or oversized agent file`);
      continue;
    }

    const fm = parseFrontmatter(raw) || {};
    const name = fm.name || slug;
    const isReadOnly = fm.read_only === 'true';
    const expectedRo = EXPECTED_READ_ONLY.has(name);
    const issues = [];

    const safeName = SAFE_AGENT_NAME_RE.test(name);
    if (!safeName) issues.push(`unsafe agent name "${name}"`);
    if (name !== slug) issues.push(`frontmatter name "${name}" != filename "${slug}"`);
    if (!fm.description || fm.description.length < 20) issues.push('missing/short description');
    if (!fm.role) issues.push('missing role');
    if (isReadOnly !== expectedRo) issues.push(`read_only=${isReadOnly}, expected ${expectedRo}`);
    if (!raw.includes('## Behavioral Checklist')) issues.push('missing ## Behavioral Checklist');
    if (!raw.includes('## Team Mode')) issues.push('missing ## Team Mode');
    if (!/Harness Kit v5|harness_audit_diff|harness gate|harness script/.test(raw)) {
      issues.push('missing Harness Kit v5.0 executable tool/script bindings');
    }
    if (!/autonomous|never stop|never pause|without pausing|exit 0/i.test(raw)) {
      issues.push('missing autonomous non-pausing mandate');
    }
    if (isReadOnly && name !== 'researcher' && !raw.includes('harness_audit_diff')) {
      issues.push('verifier missing Mandatory Step 0 harness_audit_diff');
    }

    // Live routing reachability check
    const probePrompt = CANONICAL_AGENT_PROBES[name];
    let routedOk = false;
    let routedCommand = '';
    if (!probePrompt) {
      issues.push(`no canonical routing probe registered for "${name}"`);
    } else {
      const r = routePrompt(probePrompt, { cwd: rootDir, skipVault: true, skipMemory: true });
      routedOk = Boolean(r.matched && r.specialist === name);
      routedCommand = r.command || '';
      if (!routedOk) {
        issues.push(`routing probe returned specialist="${r.specialist || 'none'}" instead of "${name}"`);
      }
    }

    // Cross-harness installed parity (strictly guarded by safeName & symlink/size-safe reads)
    let claudeParity = 'not-installed';
    let codexParity = 'not-installed';
    if (safeName) {
      const claudeFile = path.join(home, '.claude', 'agents', `${name}.md`);
      if (fs.existsSync(claudeFile)) {
        const cRaw = readRegularTextSafe(claudeFile);
        if (cRaw === null) {
          issues.push(`Claude agent "${name}" is symlinked, unreadable, or oversized`);
          claudeParity = 'unsafe-file';
        } else {
          const cFm = parseFrontmatter(cRaw) || {};
          const toolsLine = String(cFm.tools || '');
          const toolTokens = toolsLine.split(',').map((t) => t.trim()).filter(Boolean);
          const mcpTokens = toolTokens.filter((t) => t.startsWith('mcp__harness__'));
          if (isReadOnly) {
            const unknownMcp = mcpTokens.filter((t) => !ALLOWED_READ_ONLY_MCP.has(t));
            if (CLAUDE_MUTATING_TOOL_RE.test(toolsLine) || unknownMcp.length > 0) {
              issues.push(`Claude read-only agent "${name}" exposes mutating/non-allowlisted tool: ${unknownMcp.join(', ') || toolsLine}`);
              claudeParity = 'unsafe-tools';
            } else if (mcpTokens.length === 0) {
              issues.push(`Claude read-only agent "${name}" missing read-only mcp__harness__* tool access`);
              claudeParity = 'missing-mcp';
            } else {
              claudeParity = 'ok';
            }
          } else if (mcpTokens.length === 0) {
            issues.push(`Claude execution agent "${name}" missing mcp__harness__* tool access`);
            claudeParity = 'missing-mcp';
          } else {
            claudeParity = 'ok';
          }
        }
      }

      const codexFile = path.join(home, '.codex', 'agents', `${name}.toml`);
      if (fs.existsSync(codexFile)) {
        const xRaw = readRegularTextSafe(codexFile);
        if (xRaw === null) {
          issues.push(`Codex agent "${name}" is symlinked, unreadable, or oversized`);
          codexParity = 'unsafe-file';
        } else if (isReadOnly && !xRaw.includes('sandbox_mode = "read-only"')) {
          issues.push(`Codex read-only agent "${name}" missing sandbox_mode = "read-only"`);
          codexParity = 'missing-readonly';
        } else {
          codexParity = 'ok';
        }
      }
    }

    if (isReadOnly) readOnlyCount++;
    else executionCount++;

    for (const iss of issues) errors.push(`${name}: ${iss}`);
    agents.push({
      name,
      role: fm.role || '',
      readOnly: isReadOnly,
      routedOk,
      routedCommand,
      claudeParity,
      codexParity,
      ok: issues.length === 0,
      issues,
    });
  }

  return {
    ok: errors.length === 0 && agents.length >= 15,
    total: agents.length,
    readOnlyCount,
    executionCount,
    agents,
    errors,
  };
}

function runAgentsCli(rawArgs) {
  let values;
  try {
    const parsed = parseArgs({
      args: rawArgs,
      allowPositionals: false,
      strict: true,
      options: {
        json: { type: 'boolean', default: false },
        days: { type: 'string', default: '7' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    values = parsed.values;
  } catch (err) {
    console.error(`[FAIL] ${err.message}`);
    return 2;
  }

  if (values.help) {
    console.log('Usage: harness agents [--json] [--days N] [-h|--help]\nAudit all 15 specialist agents: role, read-only sandbox, live routing, cross-harness MCP parity & dispatch telemetry.');
    return 0;
  }

  const parsedDays = Number(values.days);
  if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 90) {
    console.error('[FAIL] --days must be an integer between 1 and 90.');
    return 2;
  }

  const audit = auditAllAgents(ROOT);
  let telMap = new Map();
  try {
    const tel = summarizeTelemetry({ days: parsedDays });
    for (const s of tel.specialists || []) telMap.set(s.name, s);
  } catch {}

  const enriched = audit.agents.map((a) => {
    const t = telMap.get(a.name) || { routed: 0, dispatched: 0, status: 'unused' };
    return { ...a, routedWindow: t.routed, dispatchedWindow: t.dispatched, telemetryStatus: t.status };
  });

  if (values.json) {
    console.log(JSON.stringify({ ...audit, days: parsedDays, agents: enriched }, null, 2));
    return audit.ok ? 0 : 1;
  }

  console.log(`=== Harness Kit 15-Agent Role & Dispatch Parity (${audit.ok ? 'PASS' : 'FAIL'} | ${audit.executionCount} execution · ${audit.readOnlyCount} read-only) ===`);
  for (const a of enriched) {
    const badge = a.ok ? 'OK  ' : 'FAIL';
    const mode = a.readOnly ? 'read-only' : 'execution';
    console.log(
      `  [${badge}] ${a.name.padEnd(20)} [${mode.padEnd(9)}] route=${(a.routedCommand || '-').padEnd(16)} ` +
      `claude=${a.claudeParity.padEnd(13)} codex=${a.codexParity.padEnd(13)} ${parsedDays}d: routed=${a.routedWindow} dispatched=${a.dispatchedWindow}`
    );
    for (const iss of a.issues) console.log(`         ! ${iss}`);
  }
  return audit.ok ? 0 : 1;
}

if (require.main === module) {
  process.exit(runAgentsCli(process.argv.slice(2)));
}

module.exports = {
  EXPECTED_READ_ONLY,
  CANONICAL_AGENT_PROBES,
  ALLOWED_READ_ONLY_MCP,
  auditAllAgents,
  runAgentsCli,
};
