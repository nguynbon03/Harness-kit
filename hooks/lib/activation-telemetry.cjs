'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { resolveStateDir } = require('../../scripts/pack-manager.cjs');
const {
  withMemoryLock,
  writeFileAtomic,
  assertNotSymlink,
  sanitizeAndRedact,
} = require('../../scripts/memory-engine.cjs');
const { isSensitivePath, decodeQuotedString, splitShellSegmentsPreservingQuotes } = require('./security.cjs');

const KIT_ROOT = (() => {
  const raw = path.resolve(__dirname, '..', '..');
  try { return fs.realpathSync(raw); } catch { return raw; }
})();

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB hard cap
const PRUNE_KEEP_EVENTS = 3000;
const VALID_OPS = new Set([
  'route',
  'agent_dispatch',
  'skill_read',
  'gate_run',
  'script_run',
  'shift_left_nudge',
]);
const SLUG_RE = /^[a-zA-Z0-9_.:/-]{1,80}$/;
const ASSET_PATH_RE = /^[a-zA-Z0-9_.:/-]{1,140}$/;
const FORBIDDEN_PROTO_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'tostring',
  'valueof',
  'hasownproperty',
]);

function resolveTelemetryPath(opts = {}) {
  const base = resolveStateDir(opts);
  const stateSubdir = path.join(base, 'state');
  return {
    lockDir: base,
    dir: stateSubdir,
    filePath: path.join(stateSubdir, 'activation-telemetry.jsonl'),
  };
}

function hashSessionId(sid) {
  if (!sid || typeof sid !== 'string' || !sid.trim()) return '';
  return crypto.createHash('sha256').update(sid.trim()).digest('hex').slice(0, 10);
}

function safeSlug(val, maxLen = 64, allowLongPath = false) {
  const cleaned = sanitizeAndRedact(String(val || '').trim(), maxLen);
  if (!cleaned || FORBIDDEN_PROTO_KEYS.has(cleaned.toLowerCase())) return '';
  const re = allowLongPath ? ASSET_PATH_RE : SLUG_RE;
  return re.test(cleaned) ? cleaned : '';
}

function ensureDirSecure(dirPath) {
  assertNotSymlink(dirPath);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
  assertNotSymlink(dirPath);
  try { fs.chmodSync(dirPath, 0o700); } catch {}
}

function sanitizeAttrs(op, rawAttrs) {
  const a = rawAttrs && typeof rawAttrs === 'object' && !Array.isArray(rawAttrs) ? rawAttrs : {};
  switch (op) {
    case 'route':
      return {
        command: safeSlug(a.command, 40),
        domain: safeSlug(a.domain, 24) || null,
        specialist: safeSlug(a.specialist, 40),
        specialists: Array.isArray(a.specialists)
          ? a.specialists.map((s) => safeSlug(s, 40)).filter(Boolean).slice(0, 6)
          : [],
        secondary: Array.isArray(a.secondary)
          ? a.secondary.map((s) => safeSlug(s, 40)).filter(Boolean).slice(0, 3)
          : [],
        explicit: Boolean(a.explicit),
        gateDomain: safeSlug(a.gateDomain, 24) || null,
      };
    case 'agent_dispatch':
      return {
        agent: safeSlug(a.agent, 48).toLowerCase(),
        via: safeSlug(a.via, 24) || 'unknown',
        role: sanitizeAndRedact(String(a.role || ''), 60),
      };
    case 'skill_read':
      return {
        kind: safeSlug(a.kind, 16) || 'skill',
        asset: safeSlug(a.asset, 140, true),
      };
    case 'gate_run':
      return {
        domain: safeSlug(a.domain, 24),
        exitCode: typeof a.exitCode === 'number' && Number.isFinite(a.exitCode) ? Math.trunc(a.exitCode) : null,
        fullRepo: Boolean(a.fullRepo),
      };
    case 'script_run':
      return {
        scriptId: safeSlug(a.scriptId, 64),
        exitCode: typeof a.exitCode === 'number' && Number.isFinite(a.exitCode) ? Math.trunc(a.exitCode) : null,
      };
    case 'shift_left_nudge':
      return {
        domain: safeSlug(a.domain, 24),
        fileCount: Number.isInteger(a.fileCount) ? a.fileCount : 0,
        specialist: safeSlug(a.specialist, 48),
        emitted: Boolean(a.emitted),
      };
    default:
      return {};
  }
}

/**
 * Extract relative Harness Kit asset path (`workflows/...`, `skills/...`, `agents/...`)
 * from a file-read path, including symlinked Antigravity/Codex/shared skill paths and
 * generated Claude Code agent/command files. Returns null for arbitrary user workspace files
 * or sensitive paths.
 */
function extractAssetRef(rawPath, kitRoot = KIT_ROOT) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  let decoded = decodeQuotedString(rawPath.trim()).trim();
  if (!decoded) return null;
  if (decoded === '~') decoded = os.homedir();
  else if (decoded.startsWith('~/')) decoded = path.join(os.homedir(), decoded.slice(2));
  if (isSensitivePath(decoded)) return null;

  const norm = path.posix.normalize(decoded.replace(/\\/g, '/'));
  const kitNorm = path.posix.normalize(String(kitRoot || KIT_ROOT).replace(/\\/g, '/')).replace(/\/+$/, '');
  let rel = '';

  const matchRel = (candidate) => {
    if (candidate.startsWith(kitNorm + '/')) return candidate.slice(kitNorm.length + 1);
    const m = candidate.match(/(?:^|\/)harness-kit\/((?:workflows|skills|agents)\/[^?#\s]+)/i);
    return m ? m[1] : '';
  };

  rel = matchRel(norm);

  // Resolve symlinks (e.g. ~/.gemini/config/skills/harness-fe/SKILL.md -> KIT_ROOT/skills/domains/harness-fe/SKILL.md)
  if (!rel) {
    try {
      const realFs = fs.realpathSync(decoded);
      if (isSensitivePath(realFs)) return null;
      const realNorm = path.posix.normalize(realFs.replace(/\\/g, '/'));
      rel = matchRel(realNorm);
    } catch {}
  }

  // Map generated (non-symlink) installed Claude Code / Codex files back to canonical kit assets
  if (!rel) {
    const claudeAgent = norm.match(/\/\.claude\/agents\/([a-z0-9_-]+)\.md$/i);
    if (claudeAgent && fs.existsSync(path.join(kitNorm, 'agents', `${claudeAgent[1]}.md`))) {
      rel = `agents/${claudeAgent[1]}.md`;
    }
    const claudeCmd = !rel && norm.match(/\/\.claude\/commands\/harness\/([a-z0-9_-]+)\.md$/i);
    const codexSkill = !rel && norm.match(/\/\.codex\/skills\/harness-([a-z0-9_-]+)\/SKILL\.md$/i);
    const slug = (claudeCmd && claudeCmd[1]) || (codexSkill && codexSkill[1]) || '';
    if (slug) {
      if (fs.existsSync(path.join(kitNorm, 'skills', 'domains', `harness-${slug}`, 'SKILL.md'))) {
        rel = `skills/domains/harness-${slug}/SKILL.md`;
      } else if (fs.existsSync(path.join(kitNorm, 'workflows', `harness-${slug}`, 'SKILL.md'))) {
        rel = `workflows/harness-${slug}/SKILL.md`;
      }
    }
  }

  if (!rel || rel.split('/').includes('..')) return null;
  if (rel.startsWith('workflows/')) return { kind: 'workflow', asset: rel.slice(0, 140) };
  if (rel.startsWith('skills/domains/')) return { kind: 'domain', asset: rel.slice(0, 140) };
  if (rel.startsWith('skills/core/')) return { kind: 'skill', asset: rel.slice(0, 140) };
  if (rel.startsWith('agents/')) return { kind: 'agent', asset: rel.slice(0, 140) };
  return null;
}

const HARNESS_RUNTIME_RE = /^(?:antigravity|claude|codex|gemini|opencode|pi|cursor)(?:-[a-z0-9._-]+)?$/i;
function isHarnessRuntimeName(name) {
  return HARNESS_RUNTIME_RE.test(String(name || '').trim());
}

const SHELL_TOOL_RE = /^(?:run_command|bash|exec_command|shell|terminal)$/i;
const ANCHORED_ORCA_CMD_RE = /^\s*(?:(?:[A-Za-z_]\w*=\S*|timeout\s+\S+|rtk|env)\s+)*(?:\S*\/)?orca\s+(?:agent\s+launch|worktree\s+create)\b(.*)$/i;
const ORCA_NON_EXEC_HELP_RE = /(?:^|\s)(?:-h|-V|--help|--version|--dry-run)(?=\s|$)/i;

/**
 * Extract specialist dispatch metadata from `invoke_subagent`/`Agent`/`Task`/`spawn_agent`
 * or anchored `orca agent launch`/`orca worktree create --agent <id>` shell commands (zero prompt/arg leakage).
 * Decodes Antigravity JSON-quoted args (e.g. `"\"researcher\""`) so dispatches are never dropped.
 */
function extractAgentDispatch(toolName, args, command) {
  const tn = String(toolName || '').trim();
  if (/^(?:invoke_subagent|agent|task|spawn_agent)$/i.test(tn) && args && typeof args === 'object') {
    const rawAgent = decodeQuotedString(String(args.TypeName || args.subagent_type || args.type_name || args.agent || args.name || '').trim()).trim();
    const agent = safeSlug(rawAgent.toLowerCase(), 48);
    if (!agent) return null;
    const via = /invoke_subagent/i.test(tn)
      ? 'invoke_subagent'
      : /spawn_agent/i.test(tn)
        ? 'codex_spawn'
        : 'claude_agent';
    const rawRole = decodeQuotedString(String(args.Role || args.role || '').trim()).trim();
    return {
      agent,
      via,
      role: sanitizeAndRedact(rawRole, 60),
    };
  }

  if (SHELL_TOOL_RE.test(tn) && typeof command === 'string' && /\borca\b/i.test(command)) {
    for (const seg of splitShellSegmentsPreservingQuotes(command)) {
      const trimmed = seg.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
      const head = trimmed.match(ANCHORED_ORCA_CMD_RE);
      if (!head) continue;
      const tail = head[1] || '';
      if (ORCA_NON_EXEC_HELP_RE.test(tail)) continue;
      const m = tail.match(/(?:^|\s)--agent(?:=|\s+)(['"]?)([a-zA-Z0-9_-]{2,40})\1(?=\s|$)/i);
      if (m) {
        return { agent: m[2].toLowerCase(), via: 'orca', role: '' };
      }
    }
  }
  return null;
}

function compactLedgerIfNeeded(filePath, lockDir, maxBytes = MAX_FILE_BYTES, keepEvents = PRUNE_KEEP_EVENTS) {
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch {
    return;
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= maxBytes) return;

  withMemoryLock(lockDir, () => {
    try {
      const st2 = fs.lstatSync(filePath);
      if (st2.isSymbolicLink() || !st2.isFile() || st2.size <= maxBytes) return;
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter(Boolean);
      const valid = [];
      for (const l of lines) {
        try {
          const parsed = JSON.parse(l);
          if (parsed && typeof parsed === 'object' && VALID_OPS.has(parsed.op)) {
            valid.push(JSON.stringify(parsed));
          }
        } catch {}
      }
      const trimmed = valid.slice(-keepEvents).join('\n') + (valid.length ? '\n' : '');
      writeFileAtomic(filePath, trimmed, 0o600);
    } catch {}
  }, { budgetMs: 600 });
}

/**
 * Append a compact, allowlist-sanitized, secret-free telemetry event (<5ms hot path, strictly fail-open).
 */
function recordActivation(event, opts = {}) {
  try {
    if (!event || typeof event !== 'object' || !VALID_OPS.has(event.op)) {
      return { recorded: false, skipped: 'invalid-op' };
    }
    const { lockDir, dir, filePath } = resolveTelemetryPath(opts);
    ensureDirSecure(lockDir);
    ensureDirSecure(dir);
    // Unconditional symlink check catches dangling symlinks (fs.existsSync returns false on dangling symlinks)
    assertNotSymlink(filePath);

    const row = {
      v: 1,
      ts: new Date(typeof opts.now === 'number' ? opts.now : Date.now()).toISOString(),
      op: event.op,
      harness: safeSlug(event.harness || 'unknown', 24) || 'unknown',
      repo: safeSlug(event.repo || 'global', 64) || 'global',
      sid: hashSessionId(event.sessionId || event.sid || ''),
      attrs: sanitizeAttrs(event.op, event.attrs),
    };

    const line = JSON.stringify(row) + '\n';
    // Atomic POSIX O_APPEND + O_NOFOLLOW write (<4KB) eliminates symlink TOCTOU & lock contention
    const openFlags =
      fs.constants.O_WRONLY |
      fs.constants.O_APPEND |
      fs.constants.O_CREAT |
      (fs.constants.O_NOFOLLOW || 0);
    const fd = fs.openSync(filePath, openFlags, 0o600);
    try {
      fs.writeSync(fd, line, null, 'utf8');
      try { fs.fchmodSync(fd, 0o600); } catch {}
    } finally {
      fs.closeSync(fd);
    }

    const maxBytes = typeof opts.maxBytes === 'number' && opts.maxBytes > 0 ? opts.maxBytes : MAX_FILE_BYTES;
    const keepEvents = typeof opts.keepEvents === 'number' && opts.keepEvents > 0 ? opts.keepEvents : PRUNE_KEEP_EVENTS;
    compactLedgerIfNeeded(filePath, lockDir, maxBytes, keepEvents);
    return { recorded: true };
  } catch {
    return { recorded: false, skipped: 'error' };
  }
}

function readActivationEvents(opts = {}) {
  const { filePath } = resolveTelemetryPath(opts);
  if (!fs.existsSync(filePath)) return [];
  try {
    assertNotSymlink(filePath);
    const raw = fs.readFileSync(filePath, 'utf8');
    const days = Math.max(1, Math.min(90, Number(opts.days) || 7));
    const now = typeof opts.now === 'number' ? opts.now : Date.now();
    const cutoff = now - days * 24 * 3600 * 1000;
    const repoFilter = opts.repo ? String(opts.repo).trim() : '';
    const limit = Math.max(1, Math.min(10000, Number(opts.limit) || 5000));

    const out = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (!obj || typeof obj !== 'object' || !VALID_OPS.has(obj.op)) continue;
        const t = Date.parse(obj.ts || '');
        if (Number.isFinite(t) && t < cutoff) continue;
        if (repoFilter && obj.repo !== repoFilter) continue;
        out.push(obj);
      } catch {}
    }
    return out.slice(-limit);
  } catch {
    return [];
  }
}

function listDiskSpecialists(kitRoot = KIT_ROOT) {
  const agentsDir = path.join(kitRoot, 'agents');
  if (!fs.existsSync(agentsDir)) return [];
  try {
    return fs.readdirSync(agentsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.isSymbolicLink() && e.name.endsWith('.md'))
      .map((e) => e.name.replace(/\.md$/i, ''))
      .sort();
  } catch {
    return [];
  }
}

function summarizeTelemetry(opts = {}) {
  const days = Math.max(1, Math.min(90, Number(opts.days) || 7));
  const events = readActivationEvents({ ...opts, days });
  const diskAgents = listDiskSpecialists(opts.kitRoot || KIT_ROOT);

  const domains = Object.create(null);
  const ensureDom = (rawKey) => {
    const d = safeSlug(rawKey, 24);
    if (!d) return null;
    if (!Object.hasOwn(domains, d)) {
      domains[d] = { routed: 0, skillReads: 0, gateRuns: 0, gatePasses: 0, nudges: 0 };
    }
    return domains[d];
  };

  const specialistStats = Object.create(null);
  for (const ag of diskAgents) {
    const safeAg = safeSlug(ag, 48);
    if (safeAg) specialistStats[safeAg] = { name: safeAg, routed: 0, dispatched: 0, status: 'unused' };
  }
  const ensureSp = (rawName) => {
    const name = safeSlug(rawName, 48);
    if (!name) return null;
    if (!Object.hasOwn(specialistStats, name)) {
      specialistStats[name] = { name, routed: 0, dispatched: 0, status: 'unused' };
    }
    return specialistStats[name];
  };

  const scriptsById = Object.create(null);
  let scriptTotalRuns = 0;
  const orcaRuntimeRuns = Object.create(null);

  for (const ev of events) {
    const a = ev.attrs || {};
    if (ev.op === 'route') {
      if (a.domain) { const d = ensureDom(a.domain); if (d) d.routed++; }
      if (a.specialist) { const s = ensureSp(a.specialist); if (s) s.routed++; }
      for (const sp of (a.specialists || [])) {
        if (sp && sp !== a.specialist) { const s = ensureSp(sp); if (s) s.routed++; }
      }
    } else if (ev.op === 'agent_dispatch') {
      if (a.agent) {
        if (isHarnessRuntimeName(a.agent)) {
          orcaRuntimeRuns[a.agent] = (orcaRuntimeRuns[a.agent] || 0) + 1;
        } else {
          const s = ensureSp(a.agent);
          if (s) s.dispatched++;
        }
      }
    } else if (ev.op === 'skill_read') {
      const m = String(a.asset || '').match(/^skills\/domains\/harness-([a-z0-9-]+)\//);
      if (m) { const d = ensureDom(m[1]); if (d) d.skillReads++; }
    } else if (ev.op === 'gate_run') {
      if (a.domain) {
        const d = ensureDom(a.domain);
        if (d) {
          d.gateRuns++;
          if (a.exitCode === 0) d.gatePasses++;
        }
      }
    } else if (ev.op === 'script_run') {
      const sid = safeSlug(a.scriptId, 64);
      if (sid) {
        scriptTotalRuns++;
        if (!Object.hasOwn(scriptsById, sid)) scriptsById[sid] = { runs: 0, passes: 0 };
        scriptsById[sid].runs++;
        if (a.exitCode === 0) scriptsById[sid].passes++;
      }
    } else if (ev.op === 'shift_left_nudge') {
      if (a.domain) { const d = ensureDom(a.domain); if (d) d.nudges++; }
    }
  }

  let domainsRouted = 0;
  let domainsWithGate = 0;
  const routedNotVerified = [];
  const plainDomains = {};
  for (const [dom, st] of Object.entries(domains)) {
    st.complianceRatio = st.routed > 0 ? Number((Math.min(st.gateRuns, st.routed) / st.routed).toFixed(2)) : null;
    if (st.routed > 0) {
      domainsRouted++;
      if (st.gateRuns > 0) domainsWithGate++;
      else routedNotVerified.push(dom);
    }
    plainDomains[dom] = st;
  }

  const unusedSpecialists = [];
  for (const sp of Object.values(specialistStats)) {
    if (sp.dispatched > 0) sp.status = 'active';
    else if (sp.routed > 0) sp.status = 'routed_only';
    else sp.status = 'unused';
    if (diskAgents.includes(sp.name) && sp.dispatched === 0) {
      unusedSpecialists.push(sp.name);
    }
  }

  const selfUpgradeHints = [];
  if (routedNotVerified.length > 0) {
    selfUpgradeHints.push(`Run domain gates after edits: ${routedNotVerified.map((d) => `harness gate ${d} .`).join(' ; ')}`);
  }
  const routedNotDispatched = Object.values(specialistStats)
    .filter((s) => diskAgents.includes(s.name) && s.routed > 0 && s.dispatched === 0)
    .map((s) => s.name);
  if (routedNotDispatched.length > 0) {
    selfUpgradeHints.push(`Dispatch routed specialists instead of single-agent monolith: ${routedNotDispatched.join(', ')}`);
  }
  if (events.length > 0 && scriptTotalRuns === 0) {
    selfUpgradeHints.push('Invoke bundled scripts via `harness script run <id>` instead of paraphrasing playbooks');
  }

  return {
    windowDays: days,
    repoFilter: opts.repo || null,
    totalEvents: events.length,
    specialistCountOnDisk: diskAgents.length,
    gateComplianceRatio: domainsRouted > 0 ? Number((domainsWithGate / domainsRouted).toFixed(2)) : null,
    domains: plainDomains,
    specialists: Object.values(specialistStats)
      .filter((s) => !isHarnessRuntimeName(s.name))
      .sort((a, b) => b.dispatched - a.dispatched || a.name.localeCompare(b.name)),
    orcaRuntimeRuns: Object.assign({}, orcaRuntimeRuns),
    scripts: { totalRuns: scriptTotalRuns, byId: Object.assign({}, scriptsById) },
    alerts: {
      routedNotVerified: routedNotVerified.sort(),
      unusedSpecialists: unusedSpecialists.sort(),
      selfUpgradeHints,
    },
  };
}

module.exports = {
  MAX_FILE_BYTES,
  PRUNE_KEEP_EVENTS,
  resolveTelemetryPath,
  extractAssetRef,
  extractAgentDispatch,
  recordActivation,
  readActivationEvents,
  summarizeTelemetry,
};
