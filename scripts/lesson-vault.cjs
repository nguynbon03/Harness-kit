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

const VI_DIACRITIC_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const MAX_SEARCH_QUERY_CHARS = 2000;
const MAX_SEARCH_TOKENS = 120;

// Normalize old vs new Vietnamese tone placement ONLY in open syllables (not after "q" and not
// before trailing letters/digits), so "hoá"/"huỷ" <-> "hóa"/"hủy" without mangling "ngoài"/"loại"/"quý"/"toàn".
const VI_TONE_NORMALIZE_LOOKUP = {
  oà: 'òa', oá: 'óa', oả: 'ỏa', oã: 'õa', oạ: 'ọa',
  oè: 'òe', oé: 'óe', oẻ: 'ỏe', oẽ: 'õe', oẹ: 'ọe',
  uỳ: 'ùy', uý: 'úy', uỷ: 'ủy', uỹ: 'ũy', uỵ: 'ụy',
};
const VI_OPEN_SYLLABLE_TONE_RE = /(?<!q)(o[àáảãạèéẻẽẹ]|u[ỳýỷỹỵ])(?=$|[^\p{L}\p{N}])/gu;

function normalizeVietnameseText(str) {
  return String(str || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(VI_OPEN_SYLLABLE_TONE_RE, (m) => VI_TONE_NORMALIZE_LOOKUP[m] || m);
}

// Filtered ONLY against accented Vietnamese tokens (and exact NFC forms) so accented tech words
// like "tối", "bảng", "phân", "mã", "nhớ", "vấn", "chủ", "cài", "tự", "hiệu", "độ", "xác", "thực"
// are preserved while grammatical fillers ("bạn", "về", "để", "có", "và", "cho", "tôi", ...) are removed.
const VI_DIACRITIC_STOPWORDS = new Set([
  'và', 'là', 'để', 'có', 'thể', 'đã', 'sẽ', 'đang', 'về', 'bạn', 'của', 'cho', 'tôi', 'này',
  'đó', 'đây', 'khi', 'thì', 'mà', 'với', 'các', 'một', 'những', 'được', 'không', 'giúp', 'hãy',
  'vào', 'lên', 'xuống', 'từ', 'đến', 'ở', 'tại', 'vì', 'nếu', 'nên', 'cần', 'muốn', 'làm', 'xem',
  'đọc', 'hiểu', 'nhanh', 'nhất', 'nhé', 'nha', 'từng', 'người', 'cái', 'đưa', 'tùy', 'theo',
  'như', 'thế', 'nào', 'cũng', 'rất', 'quá', 'lại', 'hay', 'hoặc', 'trong', 'ngoài', 'trên',
  'dưới', 'giữa', 'nhiều', 'ít', 'mới', 'cũ', 'đều', 'chỉ', 'vẫn', 'rồi', 'xong', 'đi', 'bị',
  'bởi', 'vậy', 'thôi', 'nhưng', 'tuy', 'nữa', 'chưa', 'phải', 'đúng', 'sai', 'tốt', 'xấu',
  'hơn', 'bằng', 'gì', 'sao', 'đâu', 'bao', 'nhiêu', 'mấy', 'hết', 'cả', 'tất', 'mọi', 'mỗi',
  'riêng', 'chung', 'chính', 'đầy', 'đủ', 'hiện', 'dùng', 'sử', 'dụng', 'giùm', 'mình', 'anh',
  'em', 'chị', 'ra', 'qua', 'nơi', 'cách', 'loại', 'việc', 'lúc', 'sau', 'trước', 'đầu', 'cuối',
  'bên', 'cạnh', 'vừa', 'nhằm', 'còn', 'khác', 'giống', 'chứ', 'nhỉ', 'ơi', 'hả', 'nhờ', 'hỏi',
  'ăn',
]);

// Filtered ONLY against unaccented tokens (English + unambiguous unaccented Vietnamese filler).
// Never applied to accented Vietnamese words, and excludes tech tokens (ai/db/ui/go/js/ts/ci/cd/pr/doc/di/bi)
// as well as high-collision unaccented Vietnamese tech stems (ban/ve/tau/toi/bang/phan/ma/nho/van/chu/cai/hieu/dung/xac/thuc).
const ASCII_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'onto', 'about', 'what', 'why',
  'where', 'when', 'which', 'who', 'how', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had', 'does',
  'did', 'done', 'not', 'but', 'nor', 'yet', 'out', 'off', 'over', 'under', 'again', 'then',
  'once', 'here', 'there', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some',
  'such', 'only', 'own', 'same', 'than', 'too', 'very', 'just', 'also', 'now', 'please', 'help',
  'make', 'want', 'need', 'use', 'using', 'used', 'like', 'get', 'set', 'let', 'put', 'try',
  'see', 'read', 'write', 'check', 'show', 'give', 'take', 'find', 'know', 'think', 'good',
  'best', 'fast', 'full', 'exact', 'our', 'your', 'their', 'them', 'they', 'you', 'me', 'my',
  'we', 'us', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'an', 'as', 'at', 'be', 'by', 'do',
  'if', 'in', 'is', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'am', 'ok', 'okay', 'yes', 'hi',
  'hello', 'hey',
  'va', 'cua', 'cho', 'khong', 'duoc', 'nhung', 'cac', 'mot', 'voi', 'nay', 'nhu', 'khi', 'thi',
  'giup', 'muon', 'nhanh', 'nhat', 'nhe', 'nha', 'nguoi', 'theo', 'trong', 'ngoai', 'tren',
  'duoi', 'giua', 'nhieu', 'cung', 'phai', 'chua', 'hoac', 'minh', 'gium', 'tung', 'dua', 'tuy',
  'nao', 'rat', 'qua', 'lai', 'moi', 'deu', 'chi', 'roi', 'xong', 'boi', 'vay', 'thoi', 'nua',
  'hon', 'sao', 'dau', 'het', 'tat', 'rieng', 'chung', 'day', 'viec', 'cach', 'loai', 'truoc',
  'sau', 'cuoi', 'ben', 'canh', 'vua', 'khac', 'giong', 'nham', 'con', 'nhi', 'la', 'de', 'co',
  'da', 'tu', 'vi', 'ra', 'nen', 'can', 'lam', 'xem', 'hoi',
]);

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function tokenizeSearchQuery(str) {
  const cleaned = normalizeVietnameseText(String(str || '').slice(0, MAX_SEARCH_QUERY_CHARS))
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/file:\/\/\S+/gi, ' ')
    .replace(/(?:^|[\s(`"'[])\/?harness:[a-z0-9-]+/gi, ' ');
  const hasAccents = VI_DIACRITIC_RE.test(cleaned);
  const rawWords = cleaned.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tokens = [];
  const seen = new Set();

  for (const raw of rawWords) {
    const hasAccent = VI_DIACRITIC_RE.test(raw);
    if (VI_DIACRITIC_STOPWORDS.has(raw)) continue;
    const ascii = stripDiacritics(raw).replace(/[^a-z0-9]/g, '');
    if (ascii.length < 2) continue;
    // Never apply ASCII/English stopwords to accented Vietnamese tokens (e.g. "tối", "bảng", "độ", "sở")
    if (!hasAccent && ASCII_STOPWORDS.has(ascii)) continue;
    const dedupKey = hasAccents ? raw : ascii;
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      tokens.push({ raw, ascii, hasAccent });
      if (tokens.length >= MAX_SEARCH_TOKENS) break;
    }
  }
  return { tokens, hasAccents };
}

function extractFieldWords(text) {
  const rawSet = new Set();
  const asciiSet = new Set();
  const lower = normalizeVietnameseText(text);
  const hasAccents = VI_DIACRITIC_RE.test(lower);
  for (const w of lower.split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
    const ascii = stripDiacritics(w).replace(/[^a-z0-9]/g, '');
    if (ascii.length < 2) continue;
    rawSet.add(w);
    asciiSet.add(ascii);
  }
  return { rawSet, asciiSet, hasAccents };
}

function matchFieldToken(field, tok, queryHasAccents) {
  // When both query and text use Vietnamese diacritics, require exact accented matching for
  // Vietnamese words so homographs like "đêm"/"đếm", "tài"/"tải", "huy"/"hủy", "thành"/"thanh" do not collide.
  if (queryHasAccents && field.hasAccents) {
    if (field.rawSet.has(tok.raw)) return 1.0;
    if (!tok.hasAccent) {
      const a = tok.ascii;
      if (a.length >= 5 && a.endsWith('es') && field.rawSet.has(a.slice(0, -2))) return 0.9;
      if (a.length >= 4) {
        if (a.endsWith('s') && field.rawSet.has(a.slice(0, -1))) return 0.9;
        if (field.rawSet.has(a + 's') || field.rawSet.has(a + 'es')) return 0.9;
      }
      if (a.length >= 5) {
        for (const w of field.rawSet) {
          if (!VI_DIACRITIC_RE.test(w) && w.startsWith(a)) return 0.5;
        }
      }
    }
    return 0;
  }

  const a = tok.ascii;
  if (field.asciiSet.has(a)) return 1.0;
  if (a.length >= 5 && a.endsWith('es') && field.asciiSet.has(a.slice(0, -2))) return 0.9;
  if (a.length >= 4) {
    if (a.endsWith('s') && field.asciiSet.has(a.slice(0, -1))) return 0.9;
    if (field.asciiSet.has(a + 's') || field.asciiSet.has(a + 'es')) return 0.9;
  }
  if (a.length >= 5) {
    for (const w of field.asciiSet) {
      if (w.startsWith(a)) return 0.5;
    }
  }
  return 0;
}

function passesStrictRelevance(stats, tokens) {
  const totalQueryTokens = tokens.length;
  if (!stats || stats.score <= 0 || totalQueryTokens <= 0) return false;
  if (totalQueryTokens === 1) {
    const onlyTok = tokens[0];
    // Single-token auto-injection requires an unaccented >=3-char technical keyword exact/plural hit
    // (e.g. "redis", "deadlock", "jwt"), blocking generic standalone Vietnamese words ("quyền", "đơn", "tiền").
    return !onlyTok.hasAccent && onlyTok.ascii.length >= 3 && stats.strongKwHits >= 1;
  }
  if (stats.matchedCount < 2) return false;
  if (stats.kwHits >= 2 && (stats.titleHits >= 1 || stats.slugHits >= 1) && stats.baseScore >= 16) {
    return true;
  }
  if (stats.kwHits >= 1 && stats.titleHits >= 2 && stats.coverage >= 0.35 && stats.baseScore >= 18) {
    return true;
  }
  if (stats.titleHits >= 3 && stats.slugHits >= 2 && stats.coverage >= 0.45 && stats.baseScore >= 20) {
    return true;
  }
  return false;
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
  const rawQuery = String(query || '').trim();
  const strict = Boolean(opts.strict);

  if (!rawQuery) {
    if (strict) {
      return {
        connected: true,
        vaultDir: idx.vaultDir,
        totalLessons: idx.lessons.length,
        lessons: [],
        instincts: [],
        experiences: [],
      };
    }
    return {
      connected: true,
      vaultDir: idx.vaultDir,
      totalLessons: idx.lessons.length,
      lessons: pool.slice(0, limit),
      instincts: idx.instincts.slice(0, limit),
      experiences: idx.experiences.slice(0, limit),
    };
  }

  const { tokens, hasAccents } = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) {
    return {
      connected: true,
      vaultDir: idx.vaultDir,
      totalLessons: idx.lessons.length,
      lessons: [],
      instincts: [],
      experiences: [],
    };
  }

  // Precompute word sets and corpus document frequency for IDF ranking
  const df = new Map();
  const indexedPool = pool.map((l) => {
    const titleW = extractFieldWords(l.title);
    const kwW = extractFieldWords(l.keywords);
    const slugW = extractFieldWords(l.slug);
    const topicW = extractFieldWords(l.topic);
    const repoFitW = extractFieldWords(l.repoFit);
    const authorW = extractFieldWords(l.author);
    const docAscii = new Set([
      ...titleW.asciiSet,
      ...kwW.asciiSet,
      ...slugW.asciiSet,
      ...topicW.asciiSet,
      ...repoFitW.asciiSet,
      ...authorW.asciiSet,
    ]);
    for (const w of docAscii) df.set(w, (df.get(w) || 0) + 1);
    return { item: l, titleW, kwW, slugW, topicW, repoFitW, authorW };
  });
  const docCount = indexedPool.length;

  const scoredLessons = indexedPool
    .map((entry) => {
      let score = 0;
      let baseScore = 0;
      let matchedCount = 0;
      let kwHits = 0;
      let strongKwHits = 0;
      let titleHits = 0;
      let slugHits = 0;

      for (const tok of tokens) {
        const mT = matchFieldToken(entry.titleW, tok, hasAccents);
        // If query and title both use Vietnamese diacritics and the token exists in the title
        // ONLY with a different diacritic (e.g. "huy" vs "hủy"), suppress false ASCII slug & ASCII keyword hits.
        const titleDiacriticConflict = hasAccents && entry.titleW.hasAccents && mT === 0 && entry.titleW.asciiSet.has(tok.ascii);
        const mK = (titleDiacriticConflict && !entry.kwW.hasAccents)
          ? 0
          : matchFieldToken(entry.kwW, tok, hasAccents);
        const mS = titleDiacriticConflict ? 0 : matchFieldToken(entry.slugW, tok, false);
        const mTp = matchFieldToken(entry.topicW, tok, false);
        const mR = matchFieldToken(entry.repoFitW, tok, hasAccents);
        const mA = matchFieldToken(entry.authorW, tok, hasAccents);

        if (mT > 0 || mK > 0 || mS > 0 || mTp > 0 || mR > 0 || mA > 0) {
          const idf = docCount >= 5 ? Math.log(1 + docCount / (1 + (df.get(tok.ascii) || 1))) : 1;
          const raw = mT * 4 + mK * 4 + mS * 3 + mTp * 2 + mR * 1.5 + mA * 1;
          baseScore += raw;
          score += raw * idf;
          matchedCount++;
          if (mK > 0) kwHits++;
          if (mK >= 0.9) strongKwHits++;
          if (mT > 0) titleHits++;
          if (mS > 0) slugHits++;
        }
      }

      const coverage = tokens.length ? matchedCount / tokens.length : 0;
      return {
        item: entry.item,
        score,
        baseScore,
        matchedCount,
        kwHits,
        strongKwHits,
        titleHits,
        slugHits,
        coverage,
      };
    })
    .filter((x) => (strict ? passesStrictRelevance(x, tokens) : x.score > 0))
    .sort((a, b) => b.score - a.score || (b.item.verdict === 'ADOPT_NOW' ? 1 : 0) - (a.item.verdict === 'ADOPT_NOW' ? 1 : 0))
    .slice(0, limit)
    .map((x) => x.item);

  const scoreWordFields = (fields) => {
    let score = 0;
    for (const [text, weight, asciiOnly] of fields) {
      const f = extractFieldWords(text);
      for (const tok of tokens) {
        score += matchFieldToken(f, tok, asciiOnly ? false : hasAccents) * weight;
      }
    }
    return score;
  };

  const matchedInstincts = strict
    ? []
    : idx.instincts
        .map((i) => ({ item: i, score: scoreWordFields([[i.pattern, 3, true], [i.action, 3, false], [i.domain, 2, true]]) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || b.item.confidence - a.item.confidence)
        .slice(0, limit)
        .map((x) => x.item);

  const matchedExperiences = strict
    ? []
    : idx.experiences
        .map((e) => ({ item: e, score: scoreWordFields([[e.summary, 3, false], [e.project, 2, true]]) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.item);

  return {
    connected: true,
    vaultDir: idx.vaultDir,
    totalLessons: idx.lessons.length,
    lessons: scoredLessons,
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
