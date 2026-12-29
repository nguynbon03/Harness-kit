'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir } = require('./pack-manager.cjs');

const MAX_DIGEST_CHARS = 2600;
const LOCK_STALE_MS = 5000;
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

function sleepMs(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch {}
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

function withMemoryLock(memDir, fn) {
  ensureDir(memDir);
  const lockDir = path.join(memDir, '.memory.lock');
  const ownerFile = path.join(lockDir, 'owner.json');
  let acquired = false;

  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      fs.mkdirSync(lockDir, { mode: 0o700 });
      try {
        fs.writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, ts: Date.now() }), { mode: 0o600 });
      } catch {}
      acquired = true;
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Check stale lock (>5s old or dead owner PID)
      try {
        const st = fs.lstatSync(lockDir);
        let stale = Date.now() - st.mtimeMs > LOCK_STALE_MS;
        if (!stale && fs.existsSync(ownerFile)) {
          try {
            const info = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
            if (info && info.pid && !isPidAlive(info.pid)) stale = true;
          } catch {}
        }
        if (stale) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {}
      sleepMs(10 + Math.floor(Math.random() * 15));
    }
  }

  if (!acquired) {
    throw new Error(`Timed out waiting for memory lock at ${lockDir}`);
  }

  try {
    return fn();
  } finally {
    try { fs.rmSync(lockDir, { recursive: true, force: true }); } catch {}
  }
}

function redactSecrets(input) {
  let s = String(input || '');
  // PEM private key blocks
  s = s.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PEM]');
  // Modern provider tokens & API keys (OpenAI sk-proj-, Anthropic sk-ant-, GitHub, GitLab, Slack, AWS, Google, JWT)
  s = s.replace(/\bsk-[a-zA-Z0-9_-]{20,}\b/g, '[REDACTED_KEY]');
  s = s.replace(/\bgh[pousr]_[a-zA-Z0-9]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bgithub_pat_[a-zA-Z0-9_]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bglpat-[a-zA-Z0-9_-]{20,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bxox[baprs]-[a-zA-Z0-9-]{10,}\b/g, '[REDACTED_TOKEN]');
  s = s.replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS]');
  s = s.replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, '[REDACTED_GOOGLE]');
  s = s.replace(/\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g, '[REDACTED_JWT]');
  // URL embedded credentials (postgres://user:pass@host, https://user:pass@host)
  s = s.replace(/(:\/\/[^/\s:@]+:)[^/\s@]+(@)/g, '$1[REDACTED]$2');
  // Bearer / Authorization tokens
  s = s.replace(/(\bBearer\s+)[a-zA-Z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  // Inline env/flag secrets: KEY=..., --token=..., DATABASE_URL=...
  s = s.replace(
    /(\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|AUTH|DATABASE_URL|DSN)\s*=\s*)(?:"[^"]*"|'[^']*'|\S+)/gi,
    '$1[REDACTED]'
  );
  s = s.replace(/(--?(?:token|password|secret|api[-_]?key|auth)\s*[=\s]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]');
  return s;
}

function sanitizeAndRedact(input, maxLen = 500) {
  const cleaned = redactSecrets(input)
    .replace(/[\r\n\t\x00-\x1F\x7F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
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
    const clampedConf = Math.max(1, Math.min(5, Number(confidence) || 3));
    const cleanCons = sanitizeAndRedact(consequence, 240);
    const cleanSource = sanitizeAndRedact(source || 'session', 160);

    const existing = lessons.find(
      (l) => l.scope === cleanScope && (normalizeKey(l.trigger) === normTrig || normalizeKey(l.rule) === normRule)
    );
    let saved;
    if (existing) {
      existing.hits = (existing.hits || 1) + 1;
      existing.confidence = Math.min(5, Math.max(existing.confidence || 3, clampedConf) + 1);
      existing.rule = cleanRule;
      if (cleanCons) existing.consequence = cleanCons;
      if (cleanSource) existing.source = cleanSource;
      existing.updatedAt = now;
      saved = existing;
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

function recordExperienceUnlocked(memDir, { title, detail, kind = 'decision', scope = 'global', source = 'session' }) {
  const cleanTitle = sanitizeAndRedact(title, 180);
  const cleanDetail = sanitizeAndRedact(detail, 500);
  if (!cleanTitle || !cleanDetail) throw new Error('recordExperience requires title and detail');
  const expPath = path.join(memDir, 'experiences.jsonl');
  const rows = readJsonl(expPath);
  const entry = {
    id: `E-${crypto.randomBytes(4).toString('hex')}`,
    ts: new Date().toISOString(),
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

function recordCommandOutcome({ cwd = process.cwd(), command, exitCode }, opts = {}) {
  if (!command || typeof exitCode !== 'number') return null;
  const memDir = resolveMemoryDir(opts);
  const safeCmd = sanitizeAndRedact(command, 200);
  if (!safeCmd) return null;

  return withMemoryLock(memDir, () => {
    const pendingPath = path.join(memDir, 'pending-failures.json');
    let pending = Object.create(null);
    try {
      if (fs.existsSync(pendingPath)) {
        const parsed = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(pending, parsed);
        }
      }
    } catch {}

    const scope = deriveProjectScope(cwd);
    const cmdKey = `${scope}::${safeCmd.slice(0, 120)}`;
    if (exitCode !== 0) {
      pending[cmdKey] = { ts: new Date().toISOString(), cwd: path.resolve(cwd), command: safeCmd, exitCode };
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
      const exp = recordExperienceUnlocked(memDir, {
        scope,
        kind: 'failure-dna',
        title: `Resolved failing verification: ${prev.command.slice(0, 80)}`,
        detail: `Previously exited ${prev.exitCode} at ${prev.ts}, now verified exit 0.`,
        source: 'post-tool-hook',
      });
      return { recorded: 'failure-dna', entry: exp };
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

function saveHandoff({ cwd = process.cwd(), summary = '', nextSteps = '', event = 'Stop' } = {}, opts = {}) {
  const memDir = resolveMemoryDir(opts);
  const resolvedCwd = path.resolve(cwd);
  return withMemoryLock(memDir, () => {
    const handoffsDir = path.join(memDir, 'handoffs');
    ensureDir(handoffsDir);
    const scope = deriveProjectScope(resolvedCwd);
    const filePath = path.join(handoffsDir, `${scope}.json`);

    let existing = {};
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        // Never inherit handoff state from a different directory path
        if (parsed && parsed.cwd === resolvedCwd) existing = parsed;
      }
    } catch {}

    const git = readGitQuickInfo(resolvedCwd);
    const cleanSummary = sanitizeAndRedact(summary, 300);
    const cleanNext = sanitizeAndRedact(nextSteps, 300);
    const payload = {
      scope,
      cwd: resolvedCwd,
      event: sanitizeScope(event, 'stop'),
      branch: git.branch || existing.branch || '',
      dirtyCount: git.dirtyCount,
      dirtySample: git.dirtySample,
      summary: cleanSummary || existing.summary || '',
      nextSteps: cleanNext || existing.nextSteps || '',
      updatedAt: new Date().toISOString(),
    };
    writeFileAtomic(filePath, JSON.stringify(payload, null, 2) + '\n', 0o600);
    return payload;
  });
}

function loadHandoff(cwd = process.cwd(), opts = {}) {
  const memDir = resolveMemoryDir(opts);
  const resolvedCwd = path.resolve(cwd);
  const scope = deriveProjectScope(resolvedCwd);
  const filePath = path.join(memDir, 'handoffs', `${scope}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && parsed.cwd && parsed.cwd !== resolvedCwd) return null;
    return parsed;
  } catch {
    return null;
  }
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

function buildSessionMemoryDigest(cwd = process.cwd(), opts = {}) {
  ensureSeeded(opts);
  const memDir = resolveMemoryDir(opts);
  const scope = deriveProjectScope(cwd);
  const lessons = readJsonl(path.join(memDir, 'lessons.jsonl'));
  const experiences = readJsonl(path.join(memDir, 'experiences.jsonl'));
  const handoff = loadHandoff(cwd, opts);

  const relevantLessons = lessons
    .filter((l) => l.scope === 'global' || l.scope === scope)
    .sort((a, b) => {
      const scopeBoostA = a.scope === scope ? 2 : 0;
      const scopeBoostB = b.scope === scope ? 2 : 0;
      return (b.confidence + scopeBoostB) - (a.confidence + scopeBoostA) || (b.hits - a.hits);
    })
    .slice(0, 5);

  const lines = [
    `## Auto-Memory & Daily Learning (${lessons.length} lessons · ${experiences.length} experiences · scope: ${scope})`,
  ];

  if (relevantLessons.length > 0) {
    lines.push('Active high-confidence lessons (apply automatically):');
    for (const l of relevantLessons) {
      lines.push(`- [c=${l.confidence}|${sanitizeScope(l.scope)}] ${sanitizeAndRedact(l.trigger, 140)} -> ${sanitizeAndRedact(l.rule, 220)}`);
    }
  }

  const vaultBridge = loadVaultBridge();
  if (vaultBridge && !opts.skipVault) {
    try {
      const vaultSnippet = vaultBridge.buildVaultDigestSnippet(opts);
      if (vaultSnippet) lines.push(vaultSnippet);
    } catch {}
  }

  if (handoff && (handoff.summary || handoff.nextSteps || handoff.branch)) {
    const parts = [];
    if (handoff.branch) parts.push(`branch=${sanitizeAndRedact(handoff.branch, 60)}`);
    if (typeof handoff.dirtyCount === 'number') parts.push(`dirty=${handoff.dirtyCount}`);
    if (handoff.summary) parts.push(`summary="${sanitizeAndRedact(handoff.summary, 160)}"`);
    if (handoff.nextSteps) parts.push(`next="${sanitizeAndRedact(handoff.nextSteps, 160)}"`);
    lines.push(`Last cross-harness handoff (${String(handoff.updatedAt || '').slice(0, 16)}): ${parts.join(' | ')}`);
  }

  lines.push('Continuous learning: after solving a bug or learning from a video/repo, persist via `harness memory learn "<trigger>" "<rule>"` (or `harness memory recall "<query>"`).');

  const maxChars = opts.maxChars || MAX_DIGEST_CHARS;
  let text = lines.join('\n');
  if (text.length > maxChars) {
    text = text.slice(0, maxChars - 3).trimEnd() + '...';
  }
  return text;
}

module.exports = {
  resolveMemoryDir,
  deriveProjectScope,
  sanitizeScope,
  redactSecrets,
  sanitizeAndRedact,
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
