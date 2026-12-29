'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir } = require('./pack-manager.cjs');
const { VERIFY_SEG_RE } = require('../hooks/lib/receipts.cjs');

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
  const cleaned = redactSecrets(input)
    .replace(/[\p{Cf}\u{E0000}-\u{E007F}]/gu, '')
    .replace(/[\r\n\t\x00-\x1F\x7F]+/g, ' ')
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
      rows.push(JSON.parse(trimmed));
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

function recordLesson({ trigger, rule, consequence = '', scope = 'global', confidence = 3, source = 'session' }, opts = {}) {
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

    const existing = lessons.find(
      (l) => l.scope === cleanScope && (normalizeKey(l.trigger) === normTrig || normalizeKey(l.rule) === normRule)
    );
    let saved;
    if (existing) {
      if ((existing.confidence || 3) > maxConf) {
        if (
          normalizeKey(existing.rule) !== normRule ||
          (cleanCons && normalizeKey(cleanCons) !== normalizeKey(existing.consequence || ''))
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
        createdAt: now,
        updatedAt: now,
      };
      lessons.push(saved);
    }
    writeJsonlAtomic(lessonsPath, lessons);
    renderMemoryMarkdown(memDir, lessons, readJsonl(path.join(memDir, 'experiences.jsonl')));
    return saved;
  });
}

function recordExperienceUnlocked(memDir, { title, detail, kind = 'decision', scope = 'global', source = 'session', nowMs }) {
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
    const fmtLesson = (l) =>
      `- [c=${l.confidence}|${sanitizeScope(l.scope)}] ${truncateClean(sanitizeAndRedact(l.trigger, 120), 120)} -> ${truncateClean(sanitizeAndRedact(l.rule, 190), 190)}`;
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

module.exports = {
  MAX_DIGEST_CHARS,
  resolveMemoryDir,
  deriveProjectScope,
  isEphemeralCwd,
  sanitizeScope,
  redactSecrets,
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
};
