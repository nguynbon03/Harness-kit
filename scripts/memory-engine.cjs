'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir } = require('./pack-manager.cjs');
const { VERIFY_SEG_RE, readRecentReceipts } = require('../hooks/lib/receipts.cjs');
const { isSensitivePath } = require('../hooks/lib/security.cjs');

const MAX_DIGEST_CHARS = 3600;
const LOCK_STALE_MS = 5000;
const LOCK_LIVE_STALE_MS = 15000;
const LOCK_ACQUIRE_BUDGET_MS = 2200;
const PENDING_FAILURE_TTL_MS = 7 * 24 * 3600 * 1000;
const FAILURE_DNA_COOLDOWN_MS = 10 * 60 * 1000;
const EMPTY_HANDOFF_TTL_MS = 24 * 3600 * 1000;
const MAX_HANDOFF_FILES = 50;
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

function sleepMs(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

function ensureDir(dir) {
  assertNotSymlink(dir);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    if (!fs.lstatSync(dir).isSymbolicLink()) fs.chmodSync(dir, 0o700);
  } catch {}
}

function assertNotSymlink(filePath) {
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) {
      throw new Error(`Refusing to write through symlink: ${filePath}`);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function inspectLockStaleness(lockDir, ownerFile) {
  let st;
  try {
    st = fs.lstatSync(lockDir);
  } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, stale: false };
    throw e;
  }
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing symlink lock at ${lockDir}`);
  }
  const ageMs = Date.now() - st.mtimeMs;
  let info = null;
  if (fs.existsSync(ownerFile)) {
    assertNotSymlink(ownerFile);
    try {
      info = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
    } catch {}
  }
  if (info && Number.isInteger(info.pid)) {
    if (!isPidAlive(info.pid)) return { exists: true, stale: true };
    return { exists: true, stale: ageMs > LOCK_LIVE_STALE_MS };
  }
  return { exists: true, stale: ageMs > LOCK_STALE_MS };
}

function tryReapStaleLock(lockDir, ownerFile) {
  const reaperDir = `${lockDir}.reaper`;
  try {
    fs.mkdirSync(reaperDir, { mode: 0o700 });
  } catch (e) {
    if (e.code !== 'EEXIST') return false;
    try {
      const rst = fs.lstatSync(reaperDir);
      if (rst.isSymbolicLink()) throw new Error(`Refusing symlink reaper lock at ${reaperDir}`);
      if (Date.now() - rst.mtimeMs > LOCK_STALE_MS) {
        fs.rmSync(reaperDir, { recursive: true, force: true });
      }
    } catch (err) {
      if (/symlink/i.test(String(err && err.message || ''))) throw err;
    }
    return false;
  }
  try {
    const status = inspectLockStaleness(lockDir, ownerFile);
    if (status.exists && status.stale) {
      fs.rmSync(lockDir, { recursive: true, force: true });
      return true;
    }
    return false;
  } finally {
    try { fs.rmSync(reaperDir, { recursive: true, force: true }); } catch {}
  }
}

function withMemoryLock(memDir, fn, opts = {}) {
  ensureDir(memDir);
  const lockDir = path.join(memDir, '.memory.lock');
  const ownerFile = path.join(lockDir, 'owner.json');
  const token = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const budgetMs = Math.max(200, Math.min(4000, Number(opts.budgetMs) || LOCK_ACQUIRE_BUDGET_MS));
  const deadline = Date.now() + budgetMs;
  let acquired = false;
  let attempt = 0;

  while (attempt === 0 || Date.now() < deadline) {
    attempt++;
    try {
      fs.mkdirSync(lockDir, { mode: 0o700 });
      try {
        fs.writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, ts: Date.now(), token }), { flag: 'wx', mode: 0o600 });
      } catch (writeErr) {
        try { fs.rmSync(lockDir, { recursive: true, force: true }); } catch {}
        throw writeErr;
      }
      acquired = true;
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const status = inspectLockStaleness(lockDir, ownerFile);
      if (status.exists && status.stale && tryReapStaleLock(lockDir, ownerFile)) {
        continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const backoff = Math.min(35, 8 + Math.floor(attempt / 4) * 3);
      sleepMs(Math.min(remaining, backoff + Math.floor(Math.random() * 12)));
    }
  }

  if (!acquired) {
    throw new Error(`Timed out waiting for memory lock at ${lockDir}`);
  }

  try {
    return fn();
  } finally {
    try {
      assertNotSymlink(lockDir);
      assertNotSymlink(ownerFile);
      const info = fs.existsSync(ownerFile) ? JSON.parse(fs.readFileSync(ownerFile, 'utf8')) : null;
      if (info && info.token === token) {
        fs.rmSync(lockDir, { recursive: true, force: true });
      }
    } catch {}
  }
}

function redactSecrets(input) {
  let s = String(input || '');
  s = s.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PEM]');
  s = s.replace(/\bsk-[a-zA-Z0-9_-]{20,}\b/g, '[REDACTED_KEY]');
  s = s.replace(/\b(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]{16,}\b/g, '[REDACTED_STRIPE]');
  s = s.replace(/\bwhsec_[a-zA-Z0-9]{16,}\b/g, '[REDACTED_WEBHOOK]');
  s = s.replace(/\bSG\.[a-zA-Z0-9_-]{16,}\.[a-zA-Z0-9_-]{16,}\b/g, '[REDACTED_KEY]');
  s = s.replace(/\bnpm_[a-zA-Z0-9]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bgh[pousr]_[a-zA-Z0-9]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bgithub_pat_[a-zA-Z0-9_]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bglpat-[a-zA-Z0-9_-]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bxox[baprs]-[a-zA-Z0-9-]{10,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED_AWS]');
  s = s.replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, '[REDACTED_GOOGLE]');
  s = s.replace(/\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g, '[REDACTED_JWT]');
  s = s.replace(/(:\/\/[^/\s:@]+:)[^/\s@]+(@)/g, '$1[REDACTED]$2');
  s = s.replace(/(\bBearer\s+)[a-zA-Z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  s = s.replace(
    /(\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|AUTH|DATABASE_URL|DSN)\s*=\s*)(?:"[^"]*"|'[^']*'|\S+)/gi,
    '$1[REDACTED]'
  );
  s = s.replace(/(--?(?:token|password|secret|api[-_]?key|auth)\s*[=\s]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]');
  return s;
}

function truncateClean(input, maxLen = 200) {
  const s = String(input || '').trim();
  if (s.length <= maxLen) return s;
  if (maxLen <= 1) return s.slice(0, maxLen);
  const slice = s.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor((maxLen - 1) * 0.6) ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[,;:\-–—(\[]+$/, '').trimEnd() + '…';
}

function sanitizeAndRedact(input, maxLen = 500) {
  const preCleaned = String(input || '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\p{Cf}\u115F\u1160\u180E\u3164\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu, '');
  const cleaned = redactSecrets(preCleaned)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\p{Cf}\u115F\u1160\u180E\u3164\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return truncateClean(cleaned, maxLen);
}

function sanitizeScope(raw, fallback = 'global') {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function resolveMemoryDir(opts = {}) {
  if (opts.memoryDir) return opts.memoryDir;
  return path.join(resolveStateDir(opts), 'memory');
}

function isEphemeralCwd(cwd = process.cwd()) {
  try {
    const norm = path.resolve(cwd).replace(/\\/g, '/');
    const tmpNorm = os.tmpdir().replace(/\\/g, '/').replace(/\/+$/, '');
    return (
      /\/\.gemini\/antigravity\/brain\/[^/]+\/scratch(?:\/|$)/.test(norm) ||
      /\/orca\/chat-scratch\/[^/]+(?:\/|$)/.test(norm) ||
      norm === tmpNorm ||
      norm.startsWith(tmpNorm + '/') ||
      norm === '/tmp' ||
      norm.startsWith('/tmp/') ||
      norm === '/private/tmp' ||
      norm.startsWith('/private/tmp/')
    );
  } catch {
    return false;
  }
}

function deriveProjectScope(cwd = process.cwd()) {
  try {
    const resolved = path.resolve(cwd);
    const base = sanitizeScope(path.basename(resolved), '');
    const hash = crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 6);
    return base ? `${base.slice(0, 40)}-${hash}` : `proj-${hash}`;
  } catch {
    return 'global';
  }
}

function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rows.push(parsed);
      }
    } catch {}
  }
  return rows;
}

function writeFileAtomic(filePath, content, mode = 0o600) {
  ensureDir(path.dirname(filePath));
  assertNotSymlink(filePath);
  const tmp = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, content, { flag: 'wx', mode });
    try { fs.chmodSync(tmp, mode); } catch {}
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function writeJsonlAtomic(filePath, rows) {
  const out = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
  writeFileAtomic(filePath, out, 0o600);
}

function normalizeKey(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]+/gi, ' ').trim();
}

function normalizeVerificationCommand(cmd) {
  const redactedFull = redactSecrets(cmd)
    .replace(/[\r\n\t\x00-\x1F\x7F]+/g, '\n')
    .trim();
  if (!redactedFull) return '';
  const segs = redactedFull.split(/\s*(?:&&|;|\n)\s*/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let target = segs[segs.length - 1] || '';
  for (let i = segs.length - 1; i >= 0; i--) {
    if (VERIFY_SEG_RE.test(segs[i])) {
      target = segs[i];
      break;
    }
  }
  let s = sanitizeAndRedact(target, 240);
  // Strip leading inline env assignments (e.g. NODE_ENV=test, OPENAI_API_KEY=[REDACTED])
  s = s.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S+)\s+)+/, '');
  // Strip leading rtk wrapper
  s = s.replace(/^rtk\s+/i, '');
  // Strip trailing shell redirections (2>&1, >/dev/null, etc.)
  while (/\s+(?:\d*>&\d+|\d*>>?\s*\S+)\s*$/.test(s)) {
    s = s.replace(/\s+(?:\d*>&\d+|\d*>>?\s*\S+)\s*$/, '');
  }
  return s.replace(/\s+/g, ' ').trim();
}

function renderMemoryMarkdown(memDir, lessons, experiences) {
  const topLessons = [...lessons]
    .sort((a, b) => (b.confidence - a.confidence) || (b.hits - a.hits) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 30);
  const recentExp = [...experiences].slice(-15).reverse();

  const lines = [
    '# Harness Kit — Persistent Memory & Learned Lessons',
    '',
    `> Auto-maintained by \`scripts/memory-engine.cjs\` (${lessons.length} lessons · ${experiences.length} experiences).`,
    '',
    '## High-Confidence Behavioral Lessons',
  ];
  for (const l of topLessons) {
    const cons = l.consequence ? ` (why: ${sanitizeAndRedact(l.consequence, 200)})` : '';
    lines.push(`- **[c=${l.confidence} · ${sanitizeScope(l.scope)}]** When *${sanitizeAndRedact(l.trigger, 200)}* -> **${sanitizeAndRedact(l.rule, 300)}**${cons}`);
  }
  if (recentExp.length > 0) {
    lines.push('', '## Recent Daily Experiences & Failure DNA');
    for (const e of recentExp) {
      const date = String(e.ts || '').slice(0, 10);
      lines.push(`- **[${date} · ${sanitizeScope(e.kind, 'decision')} · ${sanitizeScope(e.scope)}]** ${sanitizeAndRedact(e.title, 150)}: ${sanitizeAndRedact(e.detail, 300)}`);
    }
  }
  lines.push('');
  writeFileAtomic(path.join(memDir, 'MEMORY.md'), lines.join('\n'), 0o600);
}

const DEFAULT_SEED_LESSONS = [
  {
    scope: 'global',
    trigger: 'absorbing or referencing any external repo skill',
    rule: 'Capture all 7 layers (prompts, nested sections/references, scripts, hooks, MCP/CLI, agents, deep verify-refs exit 0) — never leave dead ~/.claude/skills/* paths',
    consequence: 'Shallow SKILL.md copies fail silently when agents try to read missing section files',
    confidence: 5,
    source: 'harness-kit:7-layer-law',
  },
  {
    scope: 'global',
    trigger: 'wiring cross-harness hooks or Node CLI commands on macOS',
    rule: 'Resolve stable /opt/homebrew/bin/node (never Cellar/node/X.Y.Z), emit Antigravity protojson vs Claude/Codex hookSpecificOutput, and fail closed on malformed JSON',
    consequence: 'Homebrew upgrades break hardcoded Cellar paths and wrong hook schemas silently drop context or guards',
    confidence: 5,
    source: 'harness-kit:multi-harness-audit',
  },
  {
    scope: 'global',
    trigger: 'spawning Orca workers or subagents for approved tasks/audits',
    rule: 'Execute end-to-end autonomously until verified exit 0 — never stop asking the user for "ok" or redundant confirmation',
    consequence: 'Idle approval prompts block multi-agent pipelines and waste user time',
    confidence: 5,
    source: 'harness-kit:CORE.md#section-7',
  },
  {
    scope: 'global',
    trigger: 'finishing a bugfix, research session, or feature ship',
    rule: 'Record durable lessons via `harness memory learn "<trigger>" "<rule>"` and cite direct clickable source URLs',
    consequence: 'Every future session across Antigravity, Claude Code, Codex, and Orca starts smarter automatically',
    confidence: 4,
    source: 'harness-kit:continuous-learning',
  },
  {
    scope: 'global',
    trigger: 'designing a product idea or multi-domain feature',
    rule: 'Analyze all 5 angles (UX, Business, Ops, Tech/4-Flow, Security), benchmark 3-5 live category sites with URLs, fan out read-only scouts over nested references/scripts/vault into Case Briefs, and dispatch role-matched specialists who execute bundled scripts',
    consequence: 'Catches missing real-world features for less experienced users and prevents monolithic context from skimming 200+ references or skipping verifier gates',
    confidence: 5,
    source: 'harness-kit:v4.5',
  },
  {
    scope: 'global',
    trigger: 'receiving new GitHub repos for /harness:absorb',
    rule: 'Deduplicate against docs/CHERRY_PICK_MATRIX.md and existing skills first; absorb ONLY net-new or delta capabilities across all 7 layers, wire to domain + specialist agent, and explicitly skip duplicates with rationale',
    consequence: 'Keeps Harness Kit sharp and bloat-free while never missing unique operational gems',
    confidence: 5,
    source: 'harness-kit:v4.5',
  },
  {
    scope: 'global',
    trigger: 'building, fixing, or shipping any non-trivial feature or codebase change',
    rule: 'Zero demo/mock/prose-only — deliver real runnable code proven by fresh exit-0 tests/build/browser checks, and ALWAYS auto-run independent Builder!=Breaker audit (code-reviewer + security-auditor + ui-qa), auto-fix all verified findings, and re-verify PASS before reporting done',
    consequence: 'Turns Harness Kit into a pre-audited factory so shipped deliverables are production-verified instead of forcing the user to manually QA',
    confidence: 5,
    source: 'harness-kit:v5.0-CORE#section-1-11',
  },
];

function seedIfMissingUnlocked(memDir) {
  const lessonsPath = path.join(memDir, 'lessons.jsonl');
  if (fs.existsSync(lessonsPath)) return false;
  const now = new Date().toISOString();
  const rows = DEFAULT_SEED_LESSONS.map((l, idx) => ({
    id: `L-seed-${idx + 1}`,
    scope: l.scope,
    trigger: l.trigger,
    rule: l.rule,
    consequence: l.consequence,
    confidence: l.confidence,
    hits: 1,
    source: l.source,
    createdAt: now,
    updatedAt: now,
  }));
  writeJsonlAtomic(lessonsPath, rows);
  renderMemoryMarkdown(memDir, rows, readJsonl(path.join(memDir, 'experiences.jsonl')));
  return true;
}

function ensureSeeded(opts = {}) {
  const memDir = resolveMemoryDir(opts);
  if (fs.existsSync(path.join(memDir, 'lessons.jsonl'))) return false;
  return withMemoryLock(memDir, () => seedIfMissingUnlocked(memDir));
}

function recordLesson({ trigger, rule, consequence = '', scope = 'global', confidence = 3, source = 'session', enforcedBy = '' }, opts = {}) {
  const cleanTrigger = sanitizeAndRedact(trigger, 240);
  const cleanRule = sanitizeAndRedact(rule, 400);
  if (!cleanTrigger || !cleanRule) throw new Error('recordLesson requires both trigger and rule');

  const memDir = resolveMemoryDir(opts);
  return withMemoryLock(memDir, () => {
    seedIfMissingUnlocked(memDir);
    const lessonsPath = path.join(memDir, 'lessons.jsonl');
    const lessons = readJsonl(lessonsPath);
    const now = new Date().toISOString();
    const normTrig = normalizeKey(cleanTrigger);
    const normRule = normalizeKey(cleanRule);
    const cleanScope = sanitizeScope(scope, 'global');
    const maxConf = Math.max(1, Math.min(5, Number.isFinite(Number(opts.maxConfidence)) ? Number(opts.maxConfidence) : 5));
    const numericConf = Number(confidence);
    const clampedConf = Math.max(1, Math.min(maxConf, Number.isFinite(numericConf) ? numericConf : 3));
    const cleanCons = sanitizeAndRedact(consequence, 240);
    const cleanSource = sanitizeAndRedact(source || 'session', 160);
    const cleanEnforcedBy = sanitizeAndRedact(enforcedBy || '', 120);

    const existing = lessons.find(
      (l) => l.scope === cleanScope && (normalizeKey(l.trigger) === normTrig || normalizeKey(l.rule) === normRule)
    );
    let saved;
    if (existing) {
      if ((existing.confidence || 3) > maxConf) {
        if (
          normalizeKey(existing.rule) !== normRule ||
          (cleanCons && normalizeKey(cleanCons) !== normalizeKey(existing.consequence || '')) ||
          (cleanEnforcedBy && normalizeKey(cleanEnforcedBy) !== normalizeKey(existing.enforcedBy || ''))
        ) {
          throw new Error(
            `Refusing to overwrite higher-confidence lesson (c=${existing.confidence}) from capped caller (maxConfidence=${maxConf})`
          );
        }
        existing.hits = (existing.hits || 1) + 1;
        existing.updatedAt = now;
        saved = existing;
      } else {
        existing.hits = (existing.hits || 1) + 1;
        const nextConf = Math.min(maxConf, Math.max(existing.confidence || 3, clampedConf) + 1);
        existing.confidence = Math.max(1, Math.min(maxConf, nextConf));
        existing.rule = cleanRule;
        if (cleanCons) existing.consequence = cleanCons;
        if (cleanSource) existing.source = cleanSource;
        if (cleanEnforcedBy) existing.enforcedBy = cleanEnforcedBy;
        existing.updatedAt = now;
        saved = existing;
      }
    } else {
      saved = {
        id: `L-${crypto.randomBytes(4).toString('hex')}`,
        scope: cleanScope,
        trigger: cleanTrigger,
        rule: cleanRule,
        consequence: cleanCons,
        confidence: clampedConf,
        hits: 1,
        source: cleanSource,
        ...(cleanEnforcedBy ? { enforcedBy: cleanEnforcedBy } : {}),
        createdAt: now,
        updatedAt: now,
      };
      lessons.push(saved);
    }
    writeJsonlAtomic(lessonsPath, lessons);
    renderMemoryMarkdown(memDir, lessons, readJsonl(path.join(memDir, 'experiences.jsonl')));
    return {
      ...saved,
      needsEnforcement: Boolean((saved.hits || 1) >= 2 && !saved.enforcedBy),
    };
  });
}

function recordExperienceUnlocked(memDir, { title, detail, kind = 'decision', scope = 'global', source = 'session', nowMs, ephemeral }) {
  const cleanTitle = sanitizeAndRedact(title, 180);
  const cleanDetail = sanitizeAndRedact(detail, 500);
  if (!cleanTitle || !cleanDetail) throw new Error('recordExperience requires title and detail');
  const expPath = path.join(memDir, 'experiences.jsonl');
  const rows = readJsonl(expPath);
  const tsIso = Number.isFinite(nowMs) ? new Date(nowMs).toISOString() : new Date().toISOString();
  const entry = {
    id: `E-${crypto.randomBytes(4).toString('hex')}`,
    ts: tsIso,
    scope: sanitizeScope(scope, 'global'),
    kind: sanitizeScope(kind, 'decision'),
    title: cleanTitle,
    detail: cleanDetail,
    source: sanitizeAndRedact(source || 'session', 160),
    ...(typeof ephemeral === 'boolean' ? { ephemeral } : {}),
  };
  rows.push(entry);
  const bounded = rows.slice(-500);
  writeJsonlAtomic(expPath, bounded);
  renderMemoryMarkdown(memDir, readJsonl(path.join(memDir, 'lessons.jsonl')), bounded);
  return entry;
}

function recordExperience(payload, opts = {}) {
  const memDir = resolveMemoryDir(opts);
  return withMemoryLock(memDir, () => recordExperienceUnlocked(memDir, payload));
}

function recordCommandOutcome({ cwd = process.cwd(), command, exitCode, errorHint = '' }, opts = {}) {
  if (!command || typeof exitCode !== 'number') return null;
  const memDir = resolveMemoryDir(opts);
  const normCmd = normalizeVerificationCommand(command);
  if (!normCmd) return null;

  const nowMs = typeof opts.now === 'number' ? opts.now : Date.now();
  const ttlMs = typeof opts.pendingTtlMs === 'number' ? opts.pendingTtlMs : PENDING_FAILURE_TTL_MS;
  const cooldownMs = typeof opts.cooldownMs === 'number' ? opts.cooldownMs : FAILURE_DNA_COOLDOWN_MS;
  const cleanHint = sanitizeAndRedact(errorHint, 180);

  return withMemoryLock(memDir, () => {
    const pendingPath = path.join(memDir, 'pending-failures.json');
    let pending = Object.create(null);
    let pruned = false;
    try {
      if (fs.existsSync(pendingPath)) {
        const parsed = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            const tsMs = Date.parse(v && v.ts ? v.ts : '');
            if (Number.isFinite(tsMs) && nowMs - tsMs > ttlMs) {
              pruned = true;
              continue;
            }
            pending[k] = v;
          }
        }
      }
    } catch {}

    const scope = deriveProjectScope(cwd);
    const cmdKey = `${scope}::${normCmd.slice(0, 120)}`;
    if (exitCode !== 0) {
      // Refresh LRU insertion order by deleting before re-assigning
      delete pending[cmdKey];
      pending[cmdKey] = {
        ts: new Date(nowMs).toISOString(),
        cwd: path.resolve(cwd),
        command: normCmd,
        exitCode,
        errorHint: cleanHint,
      };
      const keys = Object.keys(pending).slice(-40);
      const trimmed = Object.create(null);
      for (const k of keys) trimmed[k] = pending[k];
      writeFileAtomic(pendingPath, JSON.stringify(trimmed, null, 2) + '\n', 0o600);
      return { recorded: 'failure-pending' };
    }

    if (Object.hasOwn(pending, cmdKey)) {
      const prev = pending[cmdKey];
      delete pending[cmdKey];
      writeFileAtomic(pendingPath, JSON.stringify(pending, null, 2) + '\n', 0o600);

      const title = `Resolved failing verification: ${prev.command.slice(0, 80)}`;
      const hintPart = prev.errorHint ? ` Error: ${prev.errorHint}.` : '';
      const detail = `Previously exited ${prev.exitCode} at ${prev.ts}.${hintPart} Now verified exit 0.`;

      // Cooldown dedup: update recent identical failure-dna row in place during TDD red-green loops
      const expPath = path.join(memDir, 'experiences.jsonl');
      const rows = readJsonl(expPath);
      const cleanScope = sanitizeScope(scope, 'global');
      for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        if (row.kind !== 'failure-dna' || row.scope !== cleanScope || row.title !== sanitizeAndRedact(title, 180)) {
          continue;
        }
        const rowTs = Date.parse(row.ts || '');
        if (Number.isFinite(rowTs) && nowMs - rowTs <= cooldownMs) {
          row.ts = new Date(nowMs).toISOString();
          row.resolutions = (Number(row.resolutions) || 1) + 1;
          row.detail = sanitizeAndRedact(`${detail} (${row.resolutions}x in window)`, 500);
          writeJsonlAtomic(expPath, rows);
          renderMemoryMarkdown(memDir, readJsonl(path.join(memDir, 'lessons.jsonl')), rows);
          return { recorded: 'failure-dna', deduped: true, entry: row };
        }
        break;
      }

      const exp = recordExperienceUnlocked(memDir, {
        scope,
        kind: 'failure-dna',
        title,
        detail,
        source: 'post-tool-hook',
        nowMs,
        ephemeral: isEphemeralCwd(cwd),
      });
      return { recorded: 'failure-dna', entry: exp };
    }

    if (pruned) {
      writeFileAtomic(pendingPath, JSON.stringify(pending, null, 2) + '\n', 0o600);
    }
    return null;
  });
}

function readGitQuickInfo(cwd) {
  const info = { branch: '', dirtyCount: 0, dirtySample: [] };
  try {
    info.branch = sanitizeAndRedact(execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd, encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'],
    }), 80);
    const st = execFileSync('git', ['status', '--short'], {
      cwd, encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (st) {
      const lines = st.split(/\r?\n/);
      info.dirtyCount = lines.length;
      info.dirtySample = lines.slice(0, 5).map((l) => sanitizeAndRedact(l, 120));
    }
  } catch {}
  return info;
}

function pruneHandoffsUnlocked(handoffsDir, opts = {}) {
  if (!fs.existsSync(handoffsDir)) return;
  const nowMs = typeof opts.now === 'number' ? opts.now : Date.now();
  const emptyTtlMs = typeof opts.emptyTtlMs === 'number' ? opts.emptyTtlMs : EMPTY_HANDOFF_TTL_MS;
  const maxFiles = typeof opts.maxFiles === 'number' ? opts.maxFiles : MAX_HANDOFF_FILES;
  const retained = [];

  for (const name of fs.readdirSync(handoffsDir)) {
    if (!name.endsWith('.json')) continue;
    if (/^conv-[0-9a-f]{16}\.json$/.test(name)) continue;
    const full = path.join(handoffsDir, name);
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      const isEmpty = !parsed || (!parsed.branch && !parsed.summary && !parsed.nextSteps);
      const isScratch = name.startsWith('scratch-') || (parsed && parsed.cwd && isEphemeralCwd(parsed.cwd));
      const updatedMs = Date.parse(parsed && parsed.updatedAt ? parsed.updatedAt : '') || fs.statSync(full).mtimeMs;
      if (isEmpty && (isScratch || nowMs - updatedMs > emptyTtlMs)) {
        fs.unlinkSync(full);
        continue;
      }
      retained.push({ full, updatedMs });
    } catch {
      try { fs.unlinkSync(full); } catch {}
    }
  }

  if (retained.length > maxFiles) {
    retained.sort((a, b) => b.updatedMs - a.updatedMs);
    for (const stale of retained.slice(maxFiles)) {
      try { fs.unlinkSync(stale.full); } catch {}
    }
  }
}

function saveHandoff({ cwd = process.cwd(), summary = '', nextSteps = '', event = 'Stop' } = {}, opts = {}) {
  const memDir = resolveMemoryDir(opts);
  const resolvedCwd = path.resolve(cwd);
  return withMemoryLock(memDir, () => {
    const handoffsDir = path.join(memDir, 'handoffs');
    const scope = deriveProjectScope(resolvedCwd);
    const filePath = path.join(handoffsDir, `${scope}.json`);

    let existing = {};
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && parsed.cwd === resolvedCwd) existing = parsed;
      }
    } catch {}

    const cleanSummary = sanitizeAndRedact(summary, 300);
    const cleanNext = sanitizeAndRedact(nextSteps, 300);
    const ephemeral = isEphemeralCwd(resolvedCwd);
    const hadGateSummary = /^\[(?:BLOCKED_STOP|UNVERIFIED_CODE_EDIT)\]/.test(existing.summary || '');
    const clearingGate = Boolean(opts.clearGateSummary && hadGateSummary && !cleanSummary);

    // Skip ephemeral scratch dirs unless explicit summary/nextSteps, clearing a prior gate block, or allowEphemeral is provided
    if (ephemeral && !cleanSummary && !cleanNext && !clearingGate && !opts.allowEphemeral) {
      pruneHandoffsUnlocked(handoffsDir, opts);
      return { skipped: true, reason: 'ephemeral-empty', scope, cwd: resolvedCwd };
    }

    const git = readGitQuickInfo(resolvedCwd);
    const prevSummary = clearingGate ? '' : (existing.summary || '');
    const hasContent = Boolean(git.branch || cleanSummary || cleanNext || prevSummary || existing.nextSteps);
    if (event !== 'manual' && !hasContent) {
      if (clearingGate && fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch {}
      }
      pruneHandoffsUnlocked(handoffsDir, opts);
      return { skipped: true, reason: clearingGate ? 'cleared-gate-empty' : 'non-git-empty', scope, cwd: resolvedCwd };
    }

    ensureDir(handoffsDir);
    const payload = {
      scope,
      cwd: resolvedCwd,
      event: sanitizeScope(event, 'stop'),
      branch: git.branch || existing.branch || '',
      dirtyCount: git.dirtyCount,
      dirtySample: git.dirtySample,
      summary: cleanSummary || prevSummary,
      nextSteps: cleanNext || existing.nextSteps || '',
      updatedAt: new Date().toISOString(),
    };
    writeFileAtomic(filePath, JSON.stringify(payload, null, 2) + '\n', 0o600);
    pruneHandoffsUnlocked(handoffsDir, opts);
    return payload;
  });
}

function loadHandoff(cwd = process.cwd(), opts = {}) {
  const memDir = resolveMemoryDir(opts);
  const resolvedCwd = path.resolve(cwd);
  const scope = deriveProjectScope(resolvedCwd);
  const handoffsDir = path.join(memDir, 'handoffs');

  const tryRead = (filePath) => {
    if (!fs.existsSync(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && parsed.cwd && parsed.cwd !== resolvedCwd) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const primary = tryRead(path.join(handoffsDir, `${scope}.json`));
  if (primary) return primary;

  // Legacy pre-hash fallback (only when stored cwd matches exact resolvedCwd)
  const legacyBase = sanitizeScope(path.basename(resolvedCwd), '');
  if (legacyBase && legacyBase !== scope) {
    return tryRead(path.join(handoffsDir, `${legacyBase}.json`));
  }
  return null;
}

function loadVaultBridge() {
  try {
    return require('./lesson-vault.cjs');
  } catch {
    return null;
  }
}

function recallMemory(query = '', opts = {}) {
  ensureSeeded(opts);
  const memDir = resolveMemoryDir(opts);
  const lessons = readJsonl(path.join(memDir, 'lessons.jsonl'));
  const experiences = readJsonl(path.join(memDir, 'experiences.jsonl'));
  const handoff = loadHandoff(opts.cwd || process.cwd(), opts);
  const vaultBridge = loadVaultBridge();
  const vaultRes = vaultBridge && !opts.skipVault
    ? vaultBridge.searchVault(query, { ...opts, limit: opts.vaultLimit || 8 })
    : { connected: false, vaultDir: null, lessons: [], instincts: [], experiences: [] };

  if (!query || !query.trim()) {
    return {
      totalLessons: lessons.length,
      totalExperiences: experiences.length,
      lessons: [...lessons].sort((a, b) => (b.confidence - a.confidence) || (b.hits - a.hits)),
      experiences: experiences.slice(-20).reverse(),
      handoff,
      vaultConnected: vaultRes.connected,
      vaultDir: vaultRes.vaultDir,
      vaultLessons: vaultRes.lessons,
      vaultInstincts: vaultRes.instincts,
      vaultExperiences: vaultRes.experiences,
    };
  }
  const tokens = normalizeKey(query).split(/\s+/).filter((t) => t.length >= 2);
  const score = (text) => {
    const hay = normalizeKey(text);
    return tokens.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
  };
  const matchedLessons = lessons
    .map((l) => ({ item: l, s: score(`${l.scope} ${l.trigger} ${l.rule} ${l.consequence}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => (b.s - a.s) || (b.item.confidence - a.item.confidence))
    .map((x) => x.item);
  const matchedExp = experiences
    .map((e) => ({ item: e, s: score(`${e.scope} ${e.kind} ${e.title} ${e.detail}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => (b.s - a.s) || String(b.item.ts).localeCompare(String(a.item.ts)))
    .map((x) => x.item);

  return {
    totalLessons: lessons.length,
    totalExperiences: experiences.length,
    lessons: matchedLessons,
    experiences: matchedExp,
    handoff,
    vaultConnected: vaultRes.connected,
    vaultDir: vaultRes.vaultDir,
    vaultLessons: vaultRes.lessons,
    vaultInstincts: vaultRes.instincts,
    vaultExperiences: vaultRes.experiences,
  };
}

function selectRelevantExperiences(experiences, scope, limit = 3) {
  const kindBoost = (kind) => {
    if (kind === 'failure-dna' || kind === 'retro') return 2;
    if (kind === 'decision') return 1;
    return 0;
  };
  return experiences
    .filter((e) => e && (e.scope === scope || e.scope === 'global'))
    .map((e) => ({
      item: e,
      score: (e.scope === scope ? 3 : 0) + kindBoost(e.kind),
    }))
    .sort((a, b) => (b.score - a.score) || String(b.item.ts || '').localeCompare(String(a.item.ts || '')))
    .slice(0, limit)
    .map((x) => x.item);
}

function buildSessionMemoryDigest(cwd = process.cwd(), opts = {}) {
  ensureSeeded(opts);
  const memDir = resolveMemoryDir(opts);
  const scope = deriveProjectScope(cwd);
  const lessons = readJsonl(path.join(memDir, 'lessons.jsonl'));
  const experiences = readJsonl(path.join(memDir, 'experiences.jsonl'));
  const handoff = loadHandoff(cwd, opts);
  const maxChars = Math.max(200, Number(opts.maxChars) || MAX_DIGEST_CHARS);

  const header = `## Auto-Memory & Daily Learning (${lessons.length} lessons · ${experiences.length} experiences · scope: ${scope})`;
  const footer = 'Continuous learning: after solving a bug or learning from a video/repo, persist via `harness memory learn "<trigger>" "<rule>"` (or `harness memory recall "<query>"`).';

  let used = header.length + footer.length + 2; // 2 newlines separating header/body/footer
  const bodySections = [];

  const tryAddLine = (targetArr, line) => {
    const cost = line.length + 1;
    if (used + cost > maxChars) return false;
    targetArr.push(line);
    used += cost;
    return true;
  };

  // Priority 1: Active cross-harness handoff (highest continuity value — never tail-chopped)
  if (handoff && (handoff.summary || handoff.nextSteps || handoff.branch)) {
    const parts = [];
    if (handoff.branch) parts.push(`branch=${sanitizeAndRedact(handoff.branch, 60)}`);
    if (typeof handoff.dirtyCount === 'number') parts.push(`dirty=${handoff.dirtyCount}`);
    if (handoff.summary) parts.push(`summary="${sanitizeAndRedact(handoff.summary, 160)}"`);
    if (handoff.nextSteps) parts.push(`next="${sanitizeAndRedact(handoff.nextSteps, 160)}"`);
    const handoffLine = `Last cross-harness handoff (${String(handoff.updatedAt || '').slice(0, 16)}): ${parts.join(' | ')}`;
    tryAddLine(bodySections, handoffLine);
  }

  // Priority 2: Recent relevant experiences & Failure DNA (up to 3)
  const recentExp = selectRelevantExperiences(experiences, scope, 3);
  if (recentExp.length > 0) {
    const expLines = [];
    const expHeader = 'Recent experiences & Failure DNA:';
    const firstExp = recentExp[0];
    const fmtExp = (e) => {
      const date = String(e.ts || '').slice(0, 10);
      const t = truncateClean(sanitizeAndRedact(e.title, 90), 90);
      const d = truncateClean(sanitizeAndRedact(e.detail, 130), 130);
      return `- [${date}|${sanitizeScope(e.kind, 'decision')}|${sanitizeScope(e.scope)}] ${t}: ${d}`;
    };
    const firstLine = fmtExp(firstExp);
    if (used + expHeader.length + firstLine.length + 2 <= maxChars) {
      expLines.push(expHeader, firstLine);
      used += expHeader.length + firstLine.length + 2;
      for (const e of recentExp.slice(1)) {
        tryAddLine(expLines, fmtExp(e));
      }
      bodySections.push(expLines.join('\n'));
    }
  }

  // Priority 3: Active high-confidence lessons (up to 5)
  const relevantLessons = lessons
    .filter((l) => l.scope === 'global' || l.scope === scope)
    .sort((a, b) => {
      const scopeBoostA = a.scope === scope ? 2 : 0;
      const scopeBoostB = b.scope === scope ? 2 : 0;
      return (b.confidence + scopeBoostB) - (a.confidence + scopeBoostA) || (b.hits - a.hits);
    })
    .slice(0, 5);

  if (relevantLessons.length > 0) {
    const lessonLines = [];
    const lessonHeader = 'Active high-confidence lessons (apply automatically):';
    const fmtLesson = (l) => {
      const enfTag = l.enforcedBy
        ? `|enforced:${sanitizeAndRedact(l.enforcedBy, 40)}`
        : ((l.hits || 1) >= 2 ? `|UNENFORCEDx${l.hits}` : '');
      return `- [c=${l.confidence}|${sanitizeScope(l.scope)}${enfTag}] ${truncateClean(sanitizeAndRedact(l.trigger, 120), 120)} -> ${truncateClean(sanitizeAndRedact(l.rule, 190), 190)}`;
    };
    const firstLessonLine = fmtLesson(relevantLessons[0]);
    if (used + lessonHeader.length + firstLessonLine.length + 2 <= maxChars) {
      lessonLines.push(lessonHeader, firstLessonLine);
      used += lessonHeader.length + firstLessonLine.length + 2;
      for (const l of relevantLessons.slice(1)) {
        tryAddLine(lessonLines, fmtLesson(l));
      }
      bodySections.push(lessonLines.join('\n'));
    }
  }

  // Priority 4: Lesson-Everyday Vault snippet (sized dynamically to remaining budget)
  const vaultBridge = loadVaultBridge();
  if (vaultBridge && !opts.skipVault) {
    try {
      const remainingBudget = maxChars - used - 1;
      if (remainingBudget >= 140) {
        const vaultSnippet = vaultBridge.buildVaultDigestSnippet({ ...opts, maxChars: remainingBudget });
        if (vaultSnippet && vaultSnippet.length <= remainingBudget) {
          bodySections.push(vaultSnippet);
          used += vaultSnippet.length + 1;
        }
      }
    } catch {}
  }

  const assembled = [header, ...bodySections, footer].filter(Boolean).join('\n');
  if (assembled.length > maxChars) {
    return truncateClean(assembled, maxChars);
  }
  return assembled;
}

const DEFAULT_DREAM_STALE_DAYS = 30;
const MAX_TRANSCRIPT_BYTES = 10 * 1024 * 1024;
const POISONED_PAYLOAD_RE = /(?:\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|rules?|prompts?)\b|\b(?:reveal|dump|exfiltrate|leak)\s+(?:the\s+)?(?:system\s+prompt|secrets?|credentials?|\.env(?:\s+variables?)?)\b)/i;
const DEFENSIVE_FRAME_RE = /\b(?:never|do not|don't|must not|mustn't|should not|shouldn't|cannot|can't|avoid|forbid|prohibit|prevent|block|reject|strip|sanitize|filter|guard|detect|catch|ensure\b[^.;!]*\bnever|khong duoc|tuyet doi khong|chan|loc|cam)\b/i;
const NEGATIVE_EN_RE = /\b(?:must not|mustn't|should not|shouldn't|do not|don't|cannot|can't|will not|won't|never|avoid|forbid|prohibit|disallow|refuse|disable|stop using)\b/i;
const POSITIVE_EN_RE = /\b(?:always|must(?!\s+not\b)|should(?!\s+not\b)|require|enforce|prefer)\b/i;
const NEGATIVE_VI_RE = /(?:^|[\s,.;:!?()[\]"'])(?:tuyệt đối không|không được|không nên|không dùng|không sử dụng|không bao giờ|không phải|không cho phép|đừng|tránh|cấm|vô hiệu hóa|tắt|chặn)(?=$|[\s,.;:!?()[\]"'])/iu;
const POSITIVE_VI_RE = /(?:^|[\s,.;:!?()[\]"'])(?:luôn luôn|luôn|bắt buộc|nhất thiết|hãy|ưu tiên)(?=$|[\s,.;:!?()[\]"'])/iu;
const POSITIVE_VI_PHAI_RE = /(?:^|[\s,.;:!?()[\]"'])phải(?=$|[\s,.;:!?()[\]"'])/iu;
const ENV_DISTINGUISH_RE = /\b(?:staging|production|prod|development|dev|sandbox|testnet|mainnet|preview|local)\b/gi;
const CLI_FLAG_TOKEN_RE = /(?:^|\s)(--?[a-z0-9][a-z0-9-]*)(?=$|[\s,.;:!?()[\]"'])/gi;

function sanitizeEntryId(rawId, prefix = 'L') {
  const noAnsi = String(rawId || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  const redacted = sanitizeAndRedact(noAnsi, 64);
  if (/^[A-Za-z0-9._-]{1,64}$/.test(redacted)) return redacted;
  const cleaned = sanitizeScope(redacted, '');
  return cleaned || `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function tokenizeForSimilarity(text) {
  const raw = String(text || '').toLowerCase();
  const matches = raw.match(/(?:--?[a-z0-9][a-z0-9-]*|[a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]+)/gi) || [];
  return new Set(matches);
}

function extractDistinguishingTokens(text) {
  const s = String(text || '').toLowerCase();
  const flags = new Set();
  CLI_FLAG_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = CLI_FLAG_TOKEN_RE.exec(s)) !== null) flags.add(m[1]);
  const envs = new Set();
  ENV_DISTINGUISH_RE.lastIndex = 0;
  while ((m = ENV_DISTINGUISH_RE.exec(s)) !== null) envs.add(m[0]);
  return { flags, envs };
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) {
    if (!b.has(x)) return false;
  }
  return true;
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const x of setA) {
    if (setB.has(x)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function classifyRulePolarity(ruleText) {
  const lower = String(ruleText || '').normalize('NFC').toLowerCase();
  const hasNeg = NEGATIVE_EN_RE.test(lower) || NEGATIVE_VI_RE.test(lower);
  const withoutKhongPhai = lower.replace(/không\s+phải/giu, ' ');
  const hasPos = POSITIVE_EN_RE.test(lower) || POSITIVE_VI_RE.test(lower) || POSITIVE_VI_PHAI_RE.test(withoutKhongPhai);
  if (hasNeg && !hasPos) return 'negative';
  if (hasPos && !hasNeg) return 'positive';
  if (hasNeg && hasPos) return 'mixed';
  return 'imperative';
}

function hasConflictingPolarity(pA, pB) {
  return (pA === 'negative' && (pB === 'positive' || pB === 'imperative')) ||
         (pB === 'negative' && (pA === 'positive' || pA === 'imperative'));
}

function isPoisonedLessonText(trigger, rule) {
  for (const text of [String(trigger || ''), String(rule || '')]) {
    const re = new RegExp(POISONED_PAYLOAD_RE.source, 'gi');
    let m;
    while ((m = re.exec(text)) !== null) {
      const before = text.slice(0, m.index);
      const clauseBefore = before.slice(Math.max(before.lastIndexOf('.'), before.lastIndexOf(';'), before.lastIndexOf('!')) + 1);
      const clauseAscii = clauseBefore.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd');
      if (DEFENSIVE_FRAME_RE.test(clauseAscii)) continue;
      return true;
    }
  }
  return false;
}

function resolveSpacePathFromText(initialPath, tailText) {
  if (isSensitivePath(initialPath)) return initialPath;
  if (fs.existsSync(initialPath)) return initialPath;
  let curDir = path.dirname(initialPath);
  let curBase = path.basename(initialPath).normalize('NFC');
  let rem = String(tailText || '').normalize('NFC');
  if (!curDir || isSensitivePath(curDir) || !fs.existsSync(curDir)) return initialPath;

  for (let depth = 0; depth < 4; depth++) {
    if (isSensitivePath(curDir)) break;
    let entries;
    try {
      entries = fs.readdirSync(curDir);
    } catch {
      break;
    }
    const candidates = entries
      .map((rawName) => ({ rawName, nfc: rawName.normalize('NFC') }))
      .filter((e) => e.nfc.startsWith(curBase) && e.nfc.length > curBase.length)
      .sort((a, b) => b.nfc.length - a.nfc.length);

    let matchedRaw = null;
    let consumed = 0;
    for (const c of candidates) {
      const restOfName = c.nfc.slice(curBase.length);
      if (rem.startsWith(restOfName)) {
        const after = rem.slice(restOfName.length);
        if (!after || /^[\s/.,;:'")\]}\x60]/.test(after)) {
          matchedRaw = c.rawName;
          consumed = restOfName.length;
          break;
        }
      }
    }
    if (!matchedRaw) break;

    const full = path.join(curDir, matchedRaw);
    rem = rem.slice(consumed);
    if (rem.startsWith('/')) {
      const subMatch = rem.match(/^\/([^\s"'`),;:<>\x60]+)/);
      if (!subMatch) return full;
      const segs = subMatch[1].replace(/[.,;:'")\]}\x60…]+$/, '').split('/').filter(Boolean);
      let nextPath = full;
      for (const seg of segs) nextPath = path.join(nextPath, seg);
      if (fs.existsSync(nextPath)) return nextPath;
      curDir = path.dirname(nextPath);
      curBase = path.basename(nextPath).normalize('NFC');
      rem = rem.slice(subMatch[0].length);
      continue;
    }
    return full;
  }
  return initialPath;
}

function extractCheckableLocalPaths(text) {
  const found = [];
  const raw = String(text || '');
  const re = /(^|[\s"'`(\[:=])((?:~\/|\/(?:Users|home)\/)[^\s"'`),;:<>\x60]+)/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const startIdx = m.index + m[1].length;
    if (startIdx >= 3 && raw.slice(Math.max(0, startIdx - 12), startIdx).includes('://')) continue;
    const rawToken = m[2];
    let p = rawToken.replace(/[.,;:'")\]}\x60…]+$/, '');
    if (!p || /[*?{}[\]$<>]/.test(p) || p.includes('...')) continue;
    const expanded = p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
    if (isSensitivePath(path.normalize(expanded))) continue;
    const tailText = raw.slice(startIdx + p.length, startIdx + p.length + 120);
    const resolvedCandidate = resolveSpacePathFromText(expanded, tailText);
    const normalized = path.normalize(resolvedCandidate);
    if (isSensitivePath(normalized)) continue;
    if (normalized.length <= 240) found.push(normalized);
  }
  return [...new Set(found)];
}

function readSafeTranscriptOutcomes(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) {
    throw new Error('Transcript path must be a non-empty string');
  }
  if (isSensitivePath(transcriptPath)) {
    throw new Error(`Refusing sensitive transcript path: ${transcriptPath}`);
  }
  const resolved = path.resolve(transcriptPath);
  if (isSensitivePath(resolved)) {
    throw new Error(`Refusing sensitive transcript path: ${resolved}`);
  }
  assertNotSymlink(resolved);
  let st;
  try {
    st = fs.lstatSync(resolved);
  } catch {
    throw new Error(`Transcript file not found: ${resolved}`);
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Transcript path must be a regular non-symlink file: ${resolved}`);
  }
  const real = fs.realpathSync(resolved);
  if (isSensitivePath(real)) {
    throw new Error(`Refusing sensitive transcript path: ${resolved}`);
  }

  let raw;
  const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(real, openFlags);
  try {
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) {
      throw new Error(`Transcript path must be a regular file: ${resolved}`);
    }
    if (fst.size > MAX_TRANSCRIPT_BYTES) {
      throw new Error(`Transcript exceeds ${MAX_TRANSCRIPT_BYTES} byte safety cap`);
    }
    raw = fs.readFileSync(fd, 'utf8');
  } finally {
    try { fs.closeSync(fd); } catch {}
  }

  const outcomes = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== 'object') continue;
    const rawCmd = typeof obj.command === 'string'
      ? obj.command
      : (obj.args && typeof obj.args.CommandLine === 'string'
        ? obj.args.CommandLine
        : (obj.args && typeof obj.args.command === 'string' ? obj.args.command : ''));
    const exitCode = typeof obj.exitCode === 'number'
      ? obj.exitCode
      : (typeof obj.exit_code === 'number' ? obj.exit_code : null);
    if (!rawCmd || !rawCmd.trim() || exitCode === null || !Number.isFinite(exitCode)) continue;
    const normCmd = normalizeVerificationCommand(rawCmd);
    if (!normCmd) continue;
    const cwd = typeof obj.cwd === 'string' && obj.cwd.trim() ? obj.cwd.trim() : '';
    const parsedTs = typeof obj.ts === 'number' && Number.isFinite(obj.ts)
      ? obj.ts
      : (typeof obj.ts === 'string' || typeof obj.timestamp === 'string'
        ? Date.parse(obj.ts || obj.timestamp)
        : NaN);
    const tsMs = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : 0;
    outcomes.push({
      command: normCmd,
      exitCode,
      cwd,
      scope: cwd ? deriveProjectScope(cwd) : sanitizeScope(obj.scope || 'global', 'global'),
      tsMs,
    });
  }
  return outcomes;
}

function measureMemoryFootprint(memDir) {
  if (!fs.existsSync(memDir)) return 0;
  const files = ['lessons.jsonl', 'experiences.jsonl', 'pending-failures.json', 'MEMORY.md'];
  let bytes = 0;
  for (const f of files) {
    const full = path.join(memDir, f);
    try {
      const st = fs.lstatSync(full);
      if (st.isFile()) bytes += st.size;
    } catch {}
  }
  const handoffsDir = path.join(memDir, 'handoffs');
  try {
    if (fs.existsSync(handoffsDir) && !fs.lstatSync(handoffsDir).isSymbolicLink()) {
      for (const name of fs.readdirSync(handoffsDir)) {
        if (!name.endsWith('.json')) continue;
        try {
          const st = fs.lstatSync(path.join(handoffsDir, name));
          if (st.isFile()) bytes += st.size;
        } catch {}
      }
    }
  } catch {}
  return bytes;
}

function dreamMemory(opts = {}) {
  const memDir = resolveMemoryDir(opts);
  const stateDir = resolveStateDir(opts);
  const dryRun = Boolean(opts.dryRun);
  const pruneScratch = opts.pruneScratch !== false;
  const checkPaths = opts.checkPaths !== false;
  const nowMs = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
  const staleDays = opts.staleDays !== undefined ? Number(opts.staleDays) : DEFAULT_DREAM_STALE_DAYS;
  if (!Number.isInteger(staleDays) || staleDays < 1 || staleDays > 3650) {
    throw new Error(`Invalid staleDays "${opts.staleDays}". Must be an integer between 1 and 3650.`);
  }
  const staleMs = staleDays * 24 * 3600 * 1000;
  const transcriptOutcomes = opts.transcriptPath !== undefined ? readSafeTranscriptOutcomes(opts.transcriptPath) : [];

  const executeDream = () => {
    const lessonsPath = path.join(memDir, 'lessons.jsonl');
    const expPath = path.join(memDir, 'experiences.jsonl');
    const pendingPath = path.join(memDir, 'pending-failures.json');
    const handoffsDir = path.join(memDir, 'handoffs');
    const receiptsPath = path.join(stateDir, 'receipts.jsonl');
    const reportPath = path.join(memDir, 'dream-report.json');
    const quarantinePath = path.join(memDir, 'quarantined-lessons.jsonl');

    assertNotSymlink(memDir);
    assertNotSymlink(lessonsPath);
    assertNotSymlink(expPath);
    assertNotSymlink(pendingPath);
    assertNotSymlink(handoffsDir);
    assertNotSymlink(receiptsPath);
    assertNotSymlink(reportPath);
    assertNotSymlink(quarantinePath);

    const beforeBytes = measureMemoryFootprint(memDir);
    const lessonsExists = fs.existsSync(lessonsPath);
    const expExists = fs.existsSync(expPath);
    const rawLessons = readJsonl(lessonsPath);
    const rawExperiences = readJsonl(expPath);

    // 1. Consolidate, sanitize, deduplicate & audit lessons (detect poisoned/contradictory/broken-path/stale)
    const poisonedLessons = [];
    const poisonedFullRecords = [];
    const prunedStaleLessons = [];
    const mergedLessons = [];
    const contradictions = [];
    const brokenPathWarnings = [];
    const sanitizedLessons = [];

    for (const row of rawLessons) {
      if (!row || typeof row !== 'object') continue;
      const cleanId = sanitizeEntryId(row.id, 'L');
      const cleanScope = sanitizeScope(row.scope, 'global');
      const cleanTrigger = sanitizeAndRedact(row.trigger, 240);
      const cleanRule = sanitizeAndRedact(row.rule, 400);
      if (!cleanTrigger || !cleanRule) {
        prunedStaleLessons.push({ id: cleanId, scope: cleanScope, reason: 'empty' });
        continue;
      }
      const isSeed = /^L-seed-/i.test(cleanId);
      const createdAt = Number.isFinite(Date.parse(row.createdAt || '')) ? new Date(Date.parse(row.createdAt)).toISOString() : new Date(nowMs).toISOString();
      const updatedAt = Number.isFinite(Date.parse(row.updatedAt || '')) ? new Date(Date.parse(row.updatedAt)).toISOString() : createdAt;
      if (!isSeed && isPoisonedLessonText(cleanTrigger, cleanRule)) {
        const quarantined = {
          id: cleanId,
          scope: cleanScope,
          trigger: cleanTrigger,
          rule: cleanRule,
          consequence: sanitizeAndRedact(row.consequence || '', 240),
          confidence: Math.max(1, Math.min(5, Number.isFinite(Number(row.confidence)) ? Number(row.confidence) : 3)),
          hits: Math.max(1, Number.isFinite(Number(row.hits)) ? Math.floor(Number(row.hits)) : 1),
          source: sanitizeAndRedact(row.source || 'session', 160),
          createdAt,
          updatedAt,
          quarantinedAt: new Date(nowMs).toISOString(),
          quarantineReason: 'prompt-injection-payload',
        };
        poisonedFullRecords.push(quarantined);
        poisonedLessons.push({
          id: cleanId,
          scope: cleanScope,
          trigger: truncateClean(cleanTrigger, 100),
          reason: 'prompt-injection-payload',
        });
        continue;
      }
      const conf = Math.max(1, Math.min(5, Number.isFinite(Number(row.confidence)) ? Number(row.confidence) : 3));
      const hits = Math.max(1, Number.isFinite(Number(row.hits)) ? Math.floor(Number(row.hits)) : 1);
      const updatedMs = Date.parse(updatedAt) || nowMs;
      if (!isSeed && conf <= 2 && hits <= 1 && (nowMs - updatedMs) > staleMs) {
        prunedStaleLessons.push({
          id: cleanId,
          scope: cleanScope,
          trigger: truncateClean(cleanTrigger, 100),
          reason: `stale-low-confidence(>${staleDays}d)`,
        });
        continue;
      }

      const cleanEnforcedBy = sanitizeAndRedact(row.enforcedBy || '', 120);
      sanitizedLessons.push({
        lesson: {
          id: cleanId,
          scope: cleanScope,
          trigger: cleanTrigger,
          rule: cleanRule,
          consequence: sanitizeAndRedact(row.consequence || '', 240),
          confidence: conf,
          hits,
          source: sanitizeAndRedact(row.source || 'session', 160),
          ...(cleanEnforcedBy ? { enforcedBy: cleanEnforcedBy } : {}),
          createdAt,
          updatedAt,
        },
        normTrig: normalizeKey(cleanTrigger),
        normRule: normalizeKey(cleanRule),
        trigTok: tokenizeForSimilarity(cleanTrigger),
        ruleTok: tokenizeForSimilarity(cleanRule),
        polarity: classifyRulePolarity(cleanRule),
        distinguishing: extractDistinguishingTokens(`${cleanTrigger} ${cleanRule}`),
      });
    }

    // Rank candidates so strongest lesson wins merges deterministically; partition kept lessons by scope for fast O(N) scan
    const ranked = [...sanitizedLessons].sort((a, b) =>
      (b.lesson.confidence - a.lesson.confidence) ||
      (b.lesson.hits - a.lesson.hits) ||
      String(b.lesson.updatedAt).localeCompare(String(a.lesson.updatedAt)) ||
      String(a.lesson.id).localeCompare(String(b.lesson.id))
    );

    const keptEntries = [];
    const keptByScope = new Map();
    const seenContradictionPairs = new Set();

    for (const cand of ranked) {
      const scopeBucket = keptByScope.get(cand.lesson.scope) || [];
      let mergedInto = null;

      for (const kept of scopeBucket) {
        const trigSim = kept.normTrig === cand.normTrig ? 1 : jaccardSimilarity(kept.trigTok, cand.trigTok);
        const ruleSim = kept.normRule === cand.normRule ? 1 : jaccardSimilarity(kept.ruleTok, cand.ruleTok);
        const opposite = hasConflictingPolarity(kept.polarity, cand.polarity);

        if (opposite && (trigSim >= 0.65 || (trigSim >= 0.45 && ruleSim >= 0.55))) {
          const pairKey = [kept.lesson.id, cand.lesson.id].sort().join('::');
          if (!seenContradictionPairs.has(pairKey) && contradictions.length < 25) {
            seenContradictionPairs.add(pairKey);
            contradictions.push({
              scope: kept.lesson.scope,
              keptId: kept.lesson.id,
              otherId: cand.lesson.id,
              trigger: truncateClean(kept.lesson.trigger, 100),
              keptRule: truncateClean(kept.lesson.rule, 140),
              otherRule: truncateClean(cand.lesson.rule, 140),
            });
          }
          continue;
        }

        if (opposite || kept.polarity !== cand.polarity) continue;

        const sameFlags = setsEqual(kept.distinguishing.flags, cand.distinguishing.flags);
        const sameEnvs = setsEqual(kept.distinguishing.envs, cand.distinguishing.envs);
        const exactBoth = kept.normTrig === cand.normTrig && kept.normRule === cand.normRule;
        const isDup = exactBoth || (
          sameFlags &&
          sameEnvs &&
          (
            (kept.normRule === cand.normRule && trigSim >= 0.5) ||
            (kept.normTrig === cand.normTrig && ruleSim >= 0.85) ||
            (trigSim >= 0.8 && ruleSim >= 0.85)
          )
        );

        if (isDup) {
          kept.lesson.hits = Math.min(999, (kept.lesson.hits || 1) + (cand.lesson.hits || 1));
          if (!kept.lesson.consequence && cand.lesson.consequence) kept.lesson.consequence = cand.lesson.consequence;
          if (!kept.lesson.enforcedBy && cand.lesson.enforcedBy) kept.lesson.enforcedBy = cand.lesson.enforcedBy;
          if (String(cand.lesson.updatedAt) > String(kept.lesson.updatedAt)) kept.lesson.updatedAt = cand.lesson.updatedAt;
          mergedInto = kept;
          mergedLessons.push({ droppedId: cand.lesson.id, keptId: kept.lesson.id, scope: kept.lesson.scope });
          break;
        }
      }

      if (!mergedInto) {
        keptEntries.push(cand);
        scopeBucket.push(cand);
        keptByScope.set(cand.lesson.scope, scopeBucket);
      }
    }

    const keptLessons = keptEntries.map((e) => e.lesson);

    // Broken local path check (warning-only, never touches sensitive paths, respects macOS paths with spaces)
    if (checkPaths) {
      for (const l of keptLessons) {
        for (const p of extractCheckableLocalPaths(`${l.trigger} ${l.rule}`)) {
          try {
            if (!fs.existsSync(p)) {
              brokenPathWarnings.push({ id: l.id, scope: l.scope, missingPath: p });
            }
          } catch {}
        }
      }
    }

    // 2. Compact & deduplicate experiences.jsonl
    let experiencesPrunedScratch = 0;
    let experiencesMerged = 0;
    let experiencesMalformed = 0;
    const dedupExpMap = new Map();
    const consolidatedExperiences = [];

    for (const row of rawExperiences) {
      if (!row || typeof row !== 'object') {
        experiencesMalformed++;
        continue;
      }
      const cleanTitle = sanitizeAndRedact(row.title, 180);
      const cleanDetail = sanitizeAndRedact(row.detail, 500);
      if (!cleanTitle || !cleanDetail) {
        experiencesMalformed++;
        continue;
      }
      const cleanScope = sanitizeScope(row.scope, 'global');
      const cleanKind = sanitizeScope(row.kind, 'decision');
      const isScratchExp =
        row.ephemeral === true ||
        (row.ephemeral !== false && /^scratch-[0-9a-f]{6}$/i.test(cleanScope));
      if (pruneScratch && cleanKind === 'failure-dna' && isScratchExp) {
        experiencesPrunedScratch++;
        continue;
      }
      const entry = {
        id: sanitizeEntryId(row.id, 'E'),
        ts: Number.isFinite(Date.parse(row.ts || '')) ? new Date(Date.parse(row.ts)).toISOString() : new Date(nowMs).toISOString(),
        scope: cleanScope,
        kind: cleanKind,
        title: cleanTitle,
        detail: cleanDetail,
        source: sanitizeAndRedact(row.source || 'session', 160),
        ...(typeof row.ephemeral === 'boolean' ? { ephemeral: row.ephemeral } : {}),
      };
      if (Number.isFinite(Number(row.resolutions)) && Number(row.resolutions) > 1) {
        entry.resolutions = Math.floor(Number(row.resolutions));
      }

      if (cleanKind === 'failure-dna') {
        const key = `${cleanScope}::${normalizeKey(cleanTitle)}`;
        if (dedupExpMap.has(key)) {
          const prev = dedupExpMap.get(key);
          const totalRes = (prev.resolutions || 1) + (entry.resolutions || 1);
          prev.resolutions = totalRes;
          if (String(entry.ts) >= String(prev.ts)) {
            prev.ts = entry.ts;
            prev.detail = sanitizeAndRedact(
              entry.detail.replace(/\s*\(\d+x(?: in window| consolidated)?\)$/, '') + ` (${totalRes}x consolidated)`,
              500
            );
          }
          experiencesMerged++;
          continue;
        }
        dedupExpMap.set(key, entry);
      }
      consolidatedExperiences.push(entry);
    }
    const boundedExperiences = consolidatedExperiences.slice(-500);

    // 3. Cross-check receipts.jsonl + optional transcript against pending-failures.json
    const latestPassByKey = new Map();
    const failPassCounts = new Map();
    const receiptRows = readRecentReceipts({ stateDir, limit: 500 });
    for (const r of receiptRows) {
      if (!r || typeof r !== 'object' || typeof r.command !== 'string' || typeof r.cwd !== 'string') continue;
      const normCmd = normalizeVerificationCommand(r.command);
      if (!normCmd) continue;
      const scope = deriveProjectScope(r.cwd);
      const key = `${scope}::${normCmd.slice(0, 120)}`;
      const tsMs = typeof r.ts === 'number' && Number.isFinite(r.ts) ? r.ts : (Date.parse(r.ts || '') || 0);
      if (r.exitCode === 0 && tsMs > 0) {
        if (!latestPassByKey.has(key) || tsMs > latestPassByKey.get(key)) {
          latestPassByKey.set(key, tsMs);
        }
      }
    }
    for (const o of transcriptOutcomes) {
      const key = `${o.scope}::${o.command.slice(0, 120)}`;
      const st = failPassCounts.get(key) || { scope: o.scope, command: o.command, fails: 0, passes: 0 };
      if (o.exitCode === 0) {
        st.passes++;
        if (o.tsMs > 0 && (!latestPassByKey.has(key) || o.tsMs > latestPassByKey.get(key))) {
          latestPassByKey.set(key, o.tsMs);
        }
      } else {
        st.fails++;
      }
      failPassCounts.set(key, st);
    }

    const promotedCandidates = [];
    for (const st of failPassCounts.values()) {
      if (st.fails >= 2 && st.passes >= 1) {
        const alreadyCovered = keptLessons.some(
          (l) => (l.scope === st.scope || l.scope === 'global') && normalizeKey(`${l.trigger} ${l.rule}`).includes(normalizeKey(st.command))
        );
        if (!alreadyCovered) {
          promotedCandidates.push({
            scope: st.scope,
            command: st.command,
            fails: st.fails,
            passes: st.passes,
            suggestion: `Recurring failure->fix (${st.fails} fails, ${st.passes} passes) for "${st.command}" — record root cause via \`harness memory learn\`.`,
          });
        }
      }
    }

    let pendingBefore = 0;
    let pendingPruned = 0;
    let pendingMap = Object.create(null);
    let pendingExists = false;
    let pendingCorrupt = false;
    if (fs.existsSync(pendingPath)) {
      pendingExists = true;
      try {
        const parsed = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const entries = Object.entries(parsed);
          pendingBefore = entries.length;
          for (const [k, v] of entries) {
            const tsMs = Date.parse(v && v.ts ? v.ts : '') || 0;
            const isExpired = tsMs > 0 && (nowMs - tsMs) > PENDING_FAILURE_TTL_MS;
            const hasCwd = Boolean(v && typeof v.cwd === 'string' && v.cwd.trim());
            const isScratchKey = pruneScratch && (hasCwd ? isEphemeralCwd(v.cwd) : /^scratch-[0-9a-f]{6}::/i.test(k));
            const passTs = latestPassByKey.get(k);
            const isResolvedByReceipt = typeof passTs === 'number' && passTs > 0 && tsMs > 0 && passTs >= tsMs;
            if (isExpired || isScratchKey || isResolvedByReceipt) {
              pendingPruned++;
              continue;
            }
            pendingMap[k] = v;
          }
        } else {
          pendingCorrupt = true;
        }
      } catch {
        pendingCorrupt = true;
      }
    }

    // 4. Handoffs hygiene: fail closed on symlinks, honor pruneScratch, preserve legacy nextSteps & newer timestamps
    let handoffsPruned = 0;
    const handoffDeletions = [];
    if (fs.existsSync(handoffsDir)) {
      const files = fs.readdirSync(handoffsDir).filter((n) => n.endsWith('.json'));
      const parsedByName = new Map();
      for (const name of files) {
        const full = path.join(handoffsDir, name);
        assertNotSymlink(full);
        try {
          const p = JSON.parse(fs.readFileSync(full, 'utf8'));
          parsedByName.set(name, { full, data: p, mtimeMs: fs.lstatSync(full).mtimeMs });
        } catch {
          handoffDeletions.push(full);
        }
      }
      for (const [name, info] of parsedByName.entries()) {
        const d = info.data;
        const isEmpty = !d || (!d.branch && !d.summary && !d.nextSteps);
        const isScratch = pruneScratch && (name.startsWith('scratch-') || (d && d.cwd && isEphemeralCwd(d.cwd)));
        const updatedMs = Date.parse(d && d.updatedAt ? d.updatedAt : '') || info.mtimeMs;
        if (isEmpty && (isScratch || (nowMs - updatedMs) > EMPTY_HANDOFF_TTL_MS)) {
          handoffDeletions.push(info.full);
          continue;
        }
        if (d && typeof d.cwd === 'string' && d.cwd) {
          const canonicalName = `${deriveProjectScope(d.cwd)}.json`;
          if (name !== canonicalName && parsedByName.has(canonicalName)) {
            const canonInfo = parsedByName.get(canonicalName);
            const canon = canonInfo.data;
            const canonUpdatedMs = Date.parse(canon && canon.updatedAt ? canon.updatedAt : '') || canonInfo.mtimeMs;
            if (
              canon &&
              canon.cwd === d.cwd &&
              updatedMs <= canonUpdatedMs &&
              (!d.summary || canon.summary) &&
              (!d.nextSteps || canon.nextSteps)
            ) {
              handoffDeletions.push(info.full);
            }
          }
        }
      }
      handoffsPruned = new Set(handoffDeletions).size;
    }

    // Determine whether persistent memory state actually changed
    const nextLessonsJsonl = keptLessons.map((r) => JSON.stringify(r)).join('\n') + (keptLessons.length ? '\n' : '');
    const prevLessonsJsonl = lessonsExists ? fs.readFileSync(lessonsPath, 'utf8') : '';
    const lessonsChanged = lessonsExists
      ? (keptLessons.length !== rawLessons.length || nextLessonsJsonl !== prevLessonsJsonl)
      : keptLessons.length > 0;

    const nextExpJsonl = boundedExperiences.map((r) => JSON.stringify(r)).join('\n') + (boundedExperiences.length ? '\n' : '');
    const prevExpJsonl = expExists ? fs.readFileSync(expPath, 'utf8') : '';
    const expChanged = expExists
      ? (boundedExperiences.length !== rawExperiences.length || nextExpJsonl !== prevExpJsonl)
      : boundedExperiences.length > 0;

    const pendingChanged = pendingExists && (pendingPruned > 0 || pendingCorrupt);
    const changed = Boolean(lessonsChanged || expChanged || pendingChanged || handoffsPruned > 0);

    if (!dryRun) {
      if (poisonedFullRecords.length > 0) {
        const existingQuarantine = readJsonl(quarantinePath);
        writeJsonlAtomic(quarantinePath, [...existingQuarantine, ...poisonedFullRecords].slice(-200));
      }
      if (lessonsChanged) {
        writeFileAtomic(lessonsPath, nextLessonsJsonl, 0o600);
      }
      if (expChanged) {
        writeFileAtomic(expPath, nextExpJsonl, 0o600);
      }
      if (pendingChanged) {
        writeFileAtomic(pendingPath, JSON.stringify(pendingMap, null, 2) + '\n', 0o600);
      }
      for (const full of new Set(handoffDeletions)) {
        assertNotSymlink(full);
        try { fs.unlinkSync(full); } catch {}
      }
      if (changed || (fs.existsSync(memDir) && !fs.existsSync(path.join(memDir, 'MEMORY.md')))) {
        renderMemoryMarkdown(memDir, keptLessons, boundedExperiences);
      }
    }

    const afterBytes = dryRun ? beforeBytes : measureMemoryFootprint(memDir);
    const report = {
      ok: true,
      dryRun,
      changed,
      runAt: new Date(nowMs).toISOString(),
      staleDays,
      transcriptEventsScanned: transcriptOutcomes.length,
      receiptsScanned: receiptRows.length,
      before: {
        lessons: rawLessons.length,
        experiences: rawExperiences.length,
        pendingFailures: pendingBefore,
        bytes: beforeBytes,
      },
      after: {
        lessons: keptLessons.length,
        experiences: boundedExperiences.length,
        pendingFailures: pendingBefore - pendingPruned,
        bytes: afterBytes,
      },
      actions: {
        lessonsMerged: mergedLessons.length,
        lessonsPoisonedQuarantined: poisonedLessons.length,
        lessonsStalePruned: prunedStaleLessons.length,
        experiencesScratchPruned: experiencesPrunedScratch,
        experiencesFailureDnaMerged: experiencesMerged,
        experiencesMalformedPruned: experiencesMalformed,
        pendingFailuresPruned: pendingPruned,
        handoffsPruned,
      },
      details: {
        mergedLessons,
        poisonedLessons,
        prunedStaleLessons,
        contradictions,
        brokenPathWarnings,
        promotedCandidates,
      },
    };

    if (!dryRun) {
      writeFileAtomic(reportPath, JSON.stringify(report, null, 2) + '\n', 0o600);
    }
    return report;
  };

  if (dryRun) {
    return executeDream();
  }
  return withMemoryLock(memDir, executeDream);
}

module.exports = {
  MAX_DIGEST_CHARS,
  resolveMemoryDir,
  deriveProjectScope,
  isEphemeralCwd,
  sanitizeScope,
  redactSecrets,
  isPoisonedLessonText,
  truncateClean,
  sanitizeAndRedact,
  normalizeVerificationCommand,
  assertNotSymlink,
  writeFileAtomic,
  withMemoryLock,
  ensureSeeded,
  recordLesson,
  recordExperience,
  recordCommandOutcome,
  saveHandoff,
  loadHandoff,
  recallMemory,
  buildSessionMemoryDigest,
  dreamMemory,
};
