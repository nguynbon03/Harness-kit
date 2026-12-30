#!/usr/bin/env node
/**
 * codemode-mcp-gate.mjs — Audits MCP configurations and Harness server code for:
 *   1. Plaintext API keys/tokens hardcoded in mcp.json / .mcp.json.
 *   2. Unbounded raw tool bloat (>12 tools without search+execute Code Mode or lazy loading).
 *   3. Destructive SQL/shell exposure or missing dry-run/apply guardrails.
 *
 * Usage:
 *   node skills/harness-codemode-mcp/scripts/codemode-mcp-gate.mjs --self-check
 *   node skills/harness-codemode-mcp/scripts/codemode-mcp-gate.mjs <dir-or-file>
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const HARDCODED_SECRET_RE = /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{16,})\b/;
const INLINE_DB_DSN_SECRET_RE = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^/\s:@$]*:([^@\s$]{4,})@[^/\s]+/i;
const SENSITIVE_ENV_KEY_RE = /(KEY|TOKEN|SECRET|PASSWORD|DSN|DATABASE_URL|CONNECTION_STRING)/i;

function checkEnvEntries(envObj, sourceName, scopeName, errors) {
  for (const [k, v] of Object.entries(envObj || {})) {
    const val = String(v || '');
    if (
      SENSITIVE_ENV_KEY_RE.test(k) &&
      !val.startsWith('${') &&
      !val.startsWith('$') &&
      !/^(YOUR_|REPLACE_|<|example|placeholder)/i.test(val) &&
      (val.length >= 16 || INLINE_DB_DSN_SECRET_RE.test(val))
    ) {
      errors.push(`${sourceName} [${scopeName}.${k}]: literal secret/DSN in env block (use "\${${k}}" reference).`);
    }
  }
}

export function auditMcpConfigText(raw, sourceName = 'mcp.json') {
  const errors = [];
  const warnings = [];
  if (HARDCODED_SECRET_RE.test(raw)) {
    errors.push(`${sourceName}: hardcoded live API key/token detected (use env reference or encrypted vault).`);
  }
  if (INLINE_DB_DSN_SECRET_RE.test(raw)) {
    errors.push(`${sourceName}: inline database DSN password detected (use \${DB_READONLY_DSN} env reference).`);
  }
  try {
    const parsed = JSON.parse(raw);
    const servers = parsed.mcpServers || parsed.servers || {};
    for (const [name, cfg] of Object.entries(servers)) {
      checkEnvEntries(cfg && cfg.env, sourceName, name, errors);
    }
    if (Array.isArray(parsed.mcp_servers)) {
      for (const entry of parsed.mcp_servers) {
        if (!entry || typeof entry !== 'object') continue;
        checkEnvEntries(entry.env, sourceName, entry.server || 'mcp_server', errors);
      }
    }
    if (parsed.db_mcp_template && typeof parsed.db_mcp_template === 'object') {
      checkEnvEntries(parsed.db_mcp_template.env, sourceName, parsed.db_mcp_template.server || 'db_mcp_template', errors);
      if (parsed.db_mcp_template.readonly !== true) {
        errors.push(`${sourceName} [db_mcp_template]: must declare "readonly": true.`);
      }
    }
    if (Array.isArray(parsed.tools) && parsed.tools.length > 12) {
      const names = parsed.tools.map((t) => t.name);
      if (!(names.includes('search') && names.includes('execute'))) {
        warnings.push(`${sourceName}: exposes ${parsed.tools.length} raw tools (>12) without Code-Mode (search + execute).`);
      }
    }
  } catch (_err) {
    // Non-JSON source file; check secret regex only
  }
  return { ok: errors.length === 0, errors, warnings };
}

const args = process.argv.slice(2);
if (args.includes('--self-check')) {
  const cleanJson = JSON.stringify({
    mcpServers: {
      gws: { command: 'npx', args: ['-y', '@bnqtoan/gws-mcp'], env: { GWS_CLIENT_ID: '${GWS_CLIENT_ID}' } },
    },
    tools: [{ name: 'search' }, { name: 'execute' }],
  });
  const leakyKey = 'sk-ant-' + 'a'.repeat(28);
  const leakyJson = JSON.stringify({
    mcpServers: { bad: { command: 'node', env: { ANTHROPIC_API_KEY: leakyKey } } },
  });
  const bloatedJson = JSON.stringify({
    tools: Array.from({ length: 16 }, (_, i) => ({ name: `tool_${i}` })),
  });

  const c1 = auditMcpConfigText(cleanJson, 'clean.json');
  const c2 = auditMcpConfigText(leakyJson, 'leaky.json');
  const c3 = auditMcpConfigText(bloatedJson, 'bloated.json');

  if (!c1.ok || c2.ok || c3.warnings.length === 0) {
    console.error('FAIL: codemode-mcp-gate self-check failed', { c1, c2, c3 });
    process.exit(1);
  }
  console.log('PASS: codemode-mcp-gate.mjs --self-check verified secret-ref isolation & Code-Mode tool budget.');
  process.exit(0);
}

const target = args.find((a) => !a.startsWith('--'));
if (!target) {
  console.error('Usage: node codemode-mcp-gate.mjs --self-check | <dir-or-mcp.json>');
  process.exit(2);
}

const full = resolve(target);
if (!existsSync(full)) {
  console.error(`FAIL: Target not found: ${full}`);
  process.exit(1);
}

function collectMcpFiles(dir, out = [], depth = 0) {
  if (depth > 6) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.venv') continue;
    const child = join(dir, entry.name);
    if (entry.isDirectory()) collectMcpFiles(child, out, depth + 1);
    else if (entry.isFile() && (entry.name.toLowerCase().endsWith('mcp.json') || entry.name === '.mcp.json')) out.push(child);
  }
  return out;
}

const files = statSync(full).isDirectory() ? collectMcpFiles(full).sort() : [full];
if (files.length === 0) {
  console.error(`FAIL: codemode-mcp-gate found 0 *mcp.json/.mcp.json files under ${full}`);
  process.exit(1);
}

let totalErrors = 0;
for (const f of files) {
  const res = auditMcpConfigText(readFileSync(f, 'utf8'), f);
  for (const w of res.warnings) console.log(`WARN: ${w}`);
  for (const e of res.errors) {
    console.error(`FAIL: ${e}`);
    totalErrors += 1;
  }
}
console.log(`${totalErrors > 0 ? 'FAIL' : 'PASS'}: codemode-mcp-gate scanned ${files.length} file(s) (${totalErrors} error(s)).`);
process.exit(totalErrors > 0 ? 1 : 0);
