'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir, loadConfig, saveConfig } = require('./pack-manager.cjs');
const {
  resolveMemoryDir,
  sanitizeScope,
  sanitizeAndRedact,
  truncateClean,
  writeFileAtomic,
  withMemoryLock,
} = require('./memory-engine.cjs');

const VAULT_REMOTE_URL = 'https://github.com/nguynbon03/lesson-everyday';
const CACHE_SCHEMA_VERSION = 3;

const DOMAIN_TOPIC_MAP = {
  fe: ['frontend-vue3'],
  be: ['backend-engineering', 'system-design'],
  db: ['database-performance'],
  devops: ['cloud-devops'],
  security: ['security-defense'],
  growth: ['product-growth', 'english-immersion'],
  ai: ['ai-agents', 'ai-engineering'],
  mmo: ['backend-engineering', 'system-design', 'security-defense', 'ai-agents'],
  data: ['database-performance', 'ai-engineering', 'system-design'],
};

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function tokenizeSearch(str) {
  return [...new Set(
    stripDiacritics(str)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  )];
}

function isValidVaultDir(dir) {
  if (!dir || typeof dir !== 'string') return false;
  try {
    return fs.existsSync(path.join(dir, 'canon')) && fs.statSync(path.join(dir, 'canon')).isDirectory();
  } catch {
    return false;
  }
}

function resolveVaultPath(opts = {}) {
  const candidates = [];
  if (opts.vaultDir) candidates.push(opts.vaultDir);
  if (process.env.HARNESS_LESSON_VAULT) candidates.push(process.env.HARNESS_LESSON_VAULT);
  try {
    const cfg = loadConfig(opts);
    if (cfg && typeof cfg.lessonVaultPath === 'string') candidates.push(cfg.lessonVaultPath);
  } catch {}
  const stateDir = resolveStateDir(opts);
  candidates.push(path.join(stateDir, 'lesson-vault'));
  const home = opts.home || os.homedir();
  candidates.push(path.join(home, 'Desktop', 'Lesson Everyday'));
  candidates.push(path.join(home, 'lesson-everyday'));

  for (const c of candidates) {
    if (isValidVaultDir(c)) {
      try {
        return fs.realpathSync(c);
      } catch {
        return path.resolve(c);
      }
    }
  }
  return null;
}

function setVaultPath(targetDir, opts = {}) {
  const resolved = path.resolve(targetDir);
  if (!isValidVaultDir(resolved)) {
    throw new Error(`Invalid lesson-everyday vault (missing canon/ directory): ${resolved}`);
  }
  const cfg = loadConfig(opts);
  cfg.lessonVaultPath = resolved;
  saveConfig(cfg, opts);
  return resolved;
}

function cleanKeywords(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  if (str.startsWith('[') && str.endsWith(']')) {
    try {
      const arr = JSON.parse(str);
      if (Array.isArray(arr)) {
        return arr.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
      }
    } catch {
      return str
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean)
        .join(', ');
    }
  }
  return str;
}

function parseCanonFrontmatter(headText) {
  const match = headText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const meta = {};
  if (match) {
    for (const line of match[1].split(/\r?\n/)) {
      const m = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
      if (m) {
        const key = m[1].trim().toLowerCase();
        const rawVal = m[2].trim();
        meta[key] = key === 'keywords'
          ? cleanKeywords(rawVal)
          : rawVal.replace(/^["']|["']$/g, '');
      }
    }
  }
  if (!meta.title) {
    const h1 = headText.match(/^#\s+(.+)$/m);
    if (h1) meta.title = h1[1].trim();
  }
  return meta;
}

function scanVaultStats(vaultDir) {
  const canonDir = path.join(vaultDir, 'canon');
  let count = 0;
  let maxMtime = 0;
  const files = [];
  const manifestLines = [];

  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.md')) {
        count++;
        try {
          const st = fs.statSync(p);
          const mt = Math.floor(st.mtimeMs);
          if (mt > maxMtime) maxMtime = mt;
          const rel = path.relative(vaultDir, p).replace(/\\/g, '/');
          manifestLines.push(`${rel}|${st.size}|${mt}`);
        } catch {}
        files.push(p);
      }
    }
  })(canonDir);

  const memDir = path.join(vaultDir, 'memory');
  if (fs.existsSync(memDir)) {
    for (const f of fs.readdirSync(memDir).filter((x) => x.endsWith('.jsonl'))) {
      const p = path.join(memDir, f);
      try {
        const st = fs.statSync(p);
        const mt = Math.floor(st.mtimeMs);
        if (mt > maxMtime) maxMtime = mt;
        manifestLines.push(`memory/${f}|${st.size}|${mt}`);
      } catch {}
    }
  }

  manifestLines.sort();
  const fingerprint = crypto
    .createHash('sha1')
    .update(manifestLines.join('\n'))
    .digest('hex')
    .slice(0, 16);

  return { count, maxMtime, fingerprint, files };
}

function parseVaultMemoryJsonl(vaultDir) {
  const memDir = path.join(vaultDir, 'memory');
  const instinctsById = new Map();
  const idlessInstinctRows = [];
  const expMap = new Map();

  if (!fs.existsSync(memDir)) {
    return { instincts: [], experiences: [] };
  }

  for (const f of fs.readdirSync(memDir).filter((x) => x.endsWith('.jsonl')).sort()) {
    const raw = fs.readFileSync(path.join(memDir, f), 'utf8');
    const isInstinct = f.startsWith('instincts.');
    const isExp = f.startsWith('experiences.');
    if (!isInstinct && !isExp) continue;

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let row;
      try {
        row = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (isInstinct && row.pattern && row.action) {
        const normalized = {
          pattern: sanitizeAndRedact(row.pattern, 100),
          action: sanitizeAndRedact(row.action, 240),
          domain: sanitizeAndRedact(row.domain || 'general', 60),
          confidence: Number(row.confidence) || 0.5,
          hits: Number(row.hits) || 1,
          updatedAt: String(row.updatedAt || ''),
        };
        const rowId = row.id ? String(row.id) : '';
        if (rowId) {
          const prevById = instinctsById.get(rowId);
          if (!prevById) {
            instinctsById.set(rowId, normalized);
          } else {
            prevById.confidence = Math.max(prevById.confidence, normalized.confidence);
            prevById.hits = Math.max(prevById.hits, normalized.hits);
            if (normalized.updatedAt > prevById.updatedAt) {
              prevById.updatedAt = normalized.updatedAt;
              prevById.action = normalized.action;
              prevById.pattern = normalized.pattern;
            }
          }
        } else {
          idlessInstinctRows.push(normalized);
        }
      } else if (isExp && row.summary) {
        const key = String(row.fingerprint || row.id || row.summary);
        if (!expMap.has(key)) {
          expMap.set(key, {
            id: String(row.id || key),
            ts: String(row.ts || ''),
            project: sanitizeAndRedact(row.project || 'global', 80),
            summary: sanitizeAndRedact(row.summary, 280),
            verified: Boolean(row.verified),
          });
        }
      }
    }
  }

  // Aggregate deduplicated row.id entries + idless rows by (pattern, action)
  const instinctsMap = new Map();
  for (const item of [...instinctsById.values(), ...idlessInstinctRows]) {
    const key = `${item.pattern.toLowerCase()}::${item.action.toLowerCase()}`;
    const prev = instinctsMap.get(key);
    if (!prev) {
      instinctsMap.set(key, { ...item });
    } else {
      prev.confidence = Math.max(prev.confidence, item.confidence);
      prev.hits += item.hits;
      if (item.updatedAt > prev.updatedAt) prev.updatedAt = item.updatedAt;
    }
  }

  const instincts = [...instinctsMap.values()].sort(
    (a, b) => (b.confidence - a.confidence) || (b.hits - a.hits)
  );
  const experiences = [...expMap.values()].sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  return { instincts, experiences };
}

function buildVaultIndex(vaultDir, precomputedStats) {
  const { count, maxMtime, fingerprint, files } = precomputedStats || scanVaultStats(vaultDir);
  const canonRoot = path.join(vaultDir, 'canon');
  const lessons = [];
  const topicCounts = {};
  let youtubeCount = 0;
  let githubCount = 0;

  for (const absPath of files.sort()) {
    const relPath = path.relative(vaultDir, absPath).replace(/\\/g, '/');
    const topic = path.relative(canonRoot, absPath).split(path.sep)[0] || 'general';
    const head = fs.readFileSync(absPath, 'utf8').slice(0, 2200);
    const meta = parseCanonFrontmatter(head);
    const rawSource = sanitizeAndRedact(meta.source || '', 300).trim();
    const source = /^https?:\/\/[^\s()<>"]+$/i.test(rawSource) ? rawSource : '';
    if (/youtu\.?be/i.test(source)) youtubeCount++;
    else if (/github\.com/i.test(source)) githubCount++;

    topicCounts[topic] = (topicCounts[topic] || 0) + 1;
    lessons.push({
      slug: sanitizeScope(meta.slug || path.basename(absPath, '.md'), path.basename(absPath, '.md')),
      topic: sanitizeScope(meta.topic || topic, 'general'),
      title: sanitizeAndRedact(meta.title || path.basename(absPath, '.md'), 220),
      source,
      author: sanitizeAndRedact(meta.author || '', 100),
      role: sanitizeAndRedact(meta.role || '', 100),
      keywords: sanitizeAndRedact(meta.keywords || '', 300),
      verdict: sanitizeAndRedact(meta.verdict || '', 40),
      repoFit: sanitizeAndRedact(meta.repo_fit || '', 320),
      relPath,
      absPath,
    });
  }

  const { instincts, experiences } = parseVaultMemoryJsonl(vaultDir);
  return {
    schema_version: CACHE_SCHEMA_VERSION,
    vaultDir,
    remoteUrl: VAULT_REMOTE_URL,
    count,
    maxMtime,
    fingerprint,
    youtubeCount,
    githubCount,
    topicCounts,
    lessons,
    instincts,
    experiencesCount: experiences.length,
    experiences,
    indexedAt: new Date().toISOString(),
  };
}

function loadVaultIndex(opts = {}) {
  const vaultDir = resolveVaultPath(opts);
  if (!vaultDir) return null;

  const memDir = resolveMemoryDir(opts);
  const cachePath = path.join(memDir, 'lesson-vault-cache.json');
  const stats = scanVaultStats(vaultDir);

  if (!opts.forceRebuild && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (
        cached &&
        cached.schema_version === CACHE_SCHEMA_VERSION &&
        cached.vaultDir === vaultDir &&
        cached.fingerprint === stats.fingerprint
      ) {
        return cached;
      }
    } catch {}
  }

  const fresh = buildVaultIndex(vaultDir, stats);
  try {
    withMemoryLock(memDir, () => {
      writeFileAtomic(cachePath, JSON.stringify(fresh) + '\n', 0o600);
    });
  } catch {}
  return fresh;
}

function searchVault(query = '', opts = {}) {
  const idx = loadVaultIndex(opts);
  if (!idx) return { connected: false, vaultDir: null, lessons: [], instincts: [], experiences: [] };

  let pool = idx.lessons;
  if (opts.topic) {
    const t = String(opts.topic).toLowerCase();
    pool = pool.filter((l) => l.topic.toLowerCase() === t);
  } else if (opts.domain && DOMAIN_TOPIC_MAP[String(opts.domain).toLowerCase()]) {
    const allowed = new Set(DOMAIN_TOPIC_MAP[String(opts.domain).toLowerCase()]);
    pool = pool.filter((l) => allowed.has(l.topic));
  }

  const limit = Math.max(1, Math.min(50, Number(opts.limit) || 10));
  const tokens = tokenizeSearch(query);

  if (tokens.length === 0) {
    return {
      connected: true,
      vaultDir: idx.vaultDir,
      totalLessons: idx.lessons.length,
      lessons: pool.slice(0, limit),
      instincts: idx.instincts.slice(0, limit),
      experiences: idx.experiences.slice(0, limit),
    };
  }

  const scoreItem = (fields) => {
    let score = 0;
    for (const [text, weight] of fields) {
      const hay = stripDiacritics(text);
      for (const tok of tokens) {
        if (hay.includes(tok)) score += weight;
      }
    }
    return score;
  };

  const matchedLessons = pool
    .map((l) => ({
      item: l,
      score: scoreItem([
        [l.title, 4],
        [l.keywords, 3],
        [l.slug, 3],
        [l.topic, 2],
        [l.repoFit, 2],
        [l.author, 1],
      ]),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.item.verdict === 'ADOPT_NOW' ? 1 : 0) - (a.item.verdict === 'ADOPT_NOW' ? 1 : 0))
    .slice(0, limit)
    .map((x) => x.item);

  const matchedInstincts = idx.instincts
    .map((i) => ({ item: i, score: scoreItem([[i.pattern, 3], [i.action, 3], [i.domain, 2]]) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.item.confidence - a.item.confidence)
    .slice(0, limit)
    .map((x) => x.item);

  const matchedExperiences = idx.experiences
    .map((e) => ({ item: e, score: scoreItem([[e.summary, 3], [e.project, 2]]) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);

  return {
    connected: true,
    vaultDir: idx.vaultDir,
    totalLessons: idx.lessons.length,
    lessons: matchedLessons,
    instincts: matchedInstincts,
    experiences: matchedExperiences,
  };
}

function pullVault(opts = {}) {
  const vaultDir = resolveVaultPath(opts);
  if (!vaultDir) {
    throw new Error(`No Lesson Everyday vault connected. Clone ${VAULT_REMOTE_URL} and run \`harness vault connect <path>\`.`);
  }
  const out = execFileSync('git', ['-C', vaultDir, 'pull', '--ff-only'], {
    encoding: 'utf8',
    timeout: 30000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const idx = loadVaultIndex({ ...opts, vaultDir, forceRebuild: true });
  return { vaultDir, gitOutput: out, count: idx.count, youtubeCount: idx.youtubeCount, githubCount: idx.githubCount };
}

function buildVaultDigestSnippet(opts = {}) {
  const idx = loadVaultIndex(opts);
  if (!idx) return '';
  const maxChars = Number(opts.maxChars) || Infinity;
  const seenPatterns = new Set();
  const topInstincts = [];
  for (const inst of idx.instincts) {
    if (inst.confidence < 0.8) continue;
    const pKey = inst.pattern.toLowerCase();
    if (seenPatterns.has(pKey)) continue;
    seenPatterns.add(pKey);
    topInstincts.push(inst);
    if (topInstincts.length >= 3) break;
  }

  const headerLine = `Lesson-Everyday Vault Connected (${idx.count} curated lessons: ${idx.youtubeCount} YouTube · ${idx.githubCount} GitHub · ${idx.instincts.length} instincts · ${idx.experiencesCount} experiences · ${VAULT_REMOTE_URL}):`;
  const queryLine = 'Query curated YouTube lessons before designing/debugging BE/DB/System-Design/Security/DevOps/FE/AI/Growth: `harness vault search "<topic>"` (or `harness memory recall "<topic>"`) and cite exact YouTube URLs.';

  if (headerLine.length > maxChars) {
    return truncateClean(headerLine, maxChars);
  }

  const lines = [headerLine];
  let used = headerLine.length;
  const includeQuery = used + queryLine.length + 1 <= maxChars;
  if (includeQuery) used += queryLine.length + 1;

  for (const inst of topInstincts) {
    const cleanAction = truncateClean(inst.action, 150);
    const line = `- [instinct ${Math.round(inst.confidence * 100)}%|${inst.domain}] ${inst.pattern}: ${cleanAction}`;
    if (used + line.length + 1 <= maxChars) {
      lines.push(line);
      used += line.length + 1;
    }
  }

  if (includeQuery) lines.push(queryLine);
  return lines.join('\n');
}

module.exports = {
  VAULT_REMOTE_URL,
  DOMAIN_TOPIC_MAP,
  stripDiacritics,
  resolveVaultPath,
  setVaultPath,
  loadVaultIndex,
  searchVault,
  pullVault,
  buildVaultDigestSnippet,
};
