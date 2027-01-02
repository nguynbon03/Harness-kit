'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir, loadConfig, saveConfig } = require('./pack-manager.cjs');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const {
  resolveMemoryDir,
  sanitizeScope,
  sanitizeAndRedact,
  truncateClean,
  writeFileAtomic,
  withMemoryLock,
} = require('./memory-engine.cjs');

const VAULT_REMOTE_URL = 'https://github.com/nguynbon03/lesson-everyday';
const CACHE_SCHEMA_VERSION = 4;
const SKIP_STRICT_VERDICTS = new Set(['WATCHLIST', 'SKIP', 'REJECT']);
const TRACKING_QUERY_KEYS = new Set(['fbclid', 'gclid', 'si', 'feature', 'ref', 't', 'pp']);
const YT_RESERVED_SEGS = new Set(['watch', 'playlist', 'channel', 'results', 'feed', 'shorts', 'live', 'embed', 'user', 'c']);
const AUTO_KW_NOISE = new Set([
  'giai', 'thich', 'kieu', 'tre', 'tuoi', 'doi', 'thuong', 'tom', 'tat', 'phan', 'tich',
  'chi', 'tiet', 'huong', 'dan', 'thuc', 'chien', 'quy', 'trinh', 'chuan', 'doanh', 'nghiep',
  'co', 'ban', 'nang', 'cao', 'bai', 'hoc', 'ung', 'dung', 'he', 'thong', 'loi', 'ich',
  'ket', 'luan', 'checklist', 'tong', 'quan', 'so', 'sanh', 'bang', 'trong', 'lam', 'viec',
  'diem', 'mau', 'chot', 'minh', 'hoa', 'cau', 'hoi', 'gap', 'tai', 'chat',
  'kien', 'truc', 'thiet', 'ke', 'ap', 'nguyen', 'tac', 'vi', 'du', 'bo', 'sung', 'luu',
  'ngay', 'thu', 'hai', 'ba', 'bon', 'nam', 'sau', 'bay', 'tam', 'chin', 'muoi', 'hinh', 'xung',
  'mermaid', 'vs', 'api', 'app', 'web', 'code', 'dev', 'data', 'system',
  'overview', 'summary', 'introduction', 'guide', 'tutorial', 'example', 'examples',
  'practice', 'practices', 'deep', 'dive', 'complete', 'explained', 'basics', 'core',
  'part', 'lesson', 'chapter', 'module', 'section', 'step', 'steps', 'note', 'notes',
]);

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

function extractQueryBigrams(str) {
  const cleaned = normalizeVietnameseText(String(str || '').slice(0, MAX_SEARCH_QUERY_CHARS))
    .replace(/https?:\/\/\S+/gi, ' | ')
    .replace(/file:\/\/\S+/gi, ' | ')
    .replace(/(?:^|[\s(`"'[])\/?harness:[a-z0-9-]+/gi, ' | ');
  const segments = cleaned.split(/[.,;:!?|\r\n()[\]{}"'`]+/);
  const bigrams = [];
  const seen = new Set();

  for (const seg of segments) {
    const words = seg.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const valid = [];
    for (const raw of words) {
      const hasAccent = VI_DIACRITIC_RE.test(raw);
      if (VI_DIACRITIC_STOPWORDS.has(raw)) {
        valid.push(null);
        continue;
      }
      const ascii = stripDiacritics(raw).replace(/[^a-z0-9]/g, '');
      if (ascii.length < 2 || (!hasAccent && ASCII_STOPWORDS.has(ascii))) {
        valid.push(null);
        continue;
      }
      valid.push({ ascii, hasAccent });
    }
    for (let i = 0; i < valid.length - 1; i++) {
      const a = valid[i];
      const b = valid[i + 1];
      if (!a || !b) continue;
      // Only build technical multi-word phrase bigrams from unaccented ASCII tokens
      // (e.g. "bulk import", "zero downtime", "skip locked", "redis lock"), avoiding
      // single Vietnamese 2-syllable words ("thanh toán", "hệ thống") firing as bigrams.
      if (a.hasAccent || b.hasAccent) continue;
      if (a.ascii === b.ascii) continue;
      const asciiPair = `${a.ascii} ${b.ascii}`;
      if (!seen.has(asciiPair)) {
        seen.add(asciiPair);
        bigrams.push(asciiPair);
        if (bigrams.length >= 40) return bigrams;
      }
    }
  }
  return bigrams;
}

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.+$/, '');
  if (!host) return true;
  if (host.startsWith('[') || host.includes(':')) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (!host.includes('.')) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split('.').map(Number);
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

function sanitizePublicSourceUrl(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\x00-\x1F\x7F-\x9F\p{Cf}\u{E0000}-\u{E007F}]/gu, '')
    .trim();
  if (!cleaned || cleaned.length > 2048) return '';
  if (/[\s|`<>"()]/.test(cleaned)) return '';
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  if (isPrivateOrLocalHost(parsed.hostname)) return '';
  parsed.username = '';
  parsed.password = '';
  const safeHref = sanitizeAndRedact(parsed.href, 2048);
  if (!safeHref || /[\s|`<>"()]/.test(safeHref)) return '';
  return safeHref;
}

function canonicalizeSourceUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 2048) return '';
  const cleaned = rawUrl
    .replace(/[\p{Cf}\u{E0000}-\u{E007F}\x00-\x1F\x7F-\x9F]/gu, '')
    .trim();
  if (!cleaned || !/^https?:\/\//i.test(cleaned)) return '';

  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
  if (!host) return '';
  const segs = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be') {
    let vid = (parsed.searchParams.get('v') || '').trim();
    if (!vid && host === 'youtu.be' && segs[0] && !YT_RESERVED_SEGS.has(segs[0].toLowerCase())) {
      vid = segs[0].trim();
    }
    if (!vid && segs[0] && (segs[0] === 'shorts' || segs[0] === 'live' || segs[0] === 'embed' || segs[0] === 'v') && segs[1]) {
      vid = segs[1].trim();
    }
    if (vid && /^[A-Za-z0-9_-]{6,20}$/.test(vid)) {
      return `yt:${vid}`;
    }
  }

  if (host === 'github.com' && segs.length >= 2) {
    const owner = segs[0].toLowerCase();
    const repo = segs[1].replace(/\.git$/i, '').toLowerCase();
    if (owner && repo) {
      if (segs.length === 2) return `gh:${owner}/${repo}`;
      const subpath = segs.slice(2).join('/').replace(/\/+$/, '').toLowerCase();
      return subpath ? `gh:${owner}/${repo}/${subpath}` : `gh:${owner}/${repo}`;
    }
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const kept = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    const kl = k.toLowerCase();
    if (kl.startsWith('utm_') || TRACKING_QUERY_KEYS.has(kl)) continue;
    kept.push([k, v]);
  }
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const capped = kept.length > 100 ? kept.slice(0, 100) : kept;
  const qs = capped.length > 0 ? new URLSearchParams(capped).toString() : '';
  return `url:${host}${cleanPath}${qs ? `?${qs}` : ''}`;
}

function passesStrictRelevance(stats, tokens, docCount = 0) {
  const totalQueryTokens = tokens.length;
  if (!stats || stats.score <= 0 || totalQueryTokens <= 0) return false;
  if (docCount >= 20 && (stats.maxMatchedIdf || 0) < 1.5 && (stats.bigramHits || 0) < 1) {
    return false;
  }
  if (totalQueryTokens === 1) {
    const onlyTok = tokens[0];
    // Single-token auto-injection requires an unaccented >=3-char technical keyword exact/plural hit
    // (e.g. "redis", "deadlock", "jwt"), blocking generic standalone Vietnamese words ("quyền", "đơn", "tiền").
    return !onlyTok.hasAccent && onlyTok.ascii.length >= 3 && stats.strongKwHits >= 1;
  }
  if (stats.matchedCount < 2) return false;
  if ((stats.bigramHits || 0) >= 1 && (stats.kwHits >= 1 || stats.titleHits >= 2 || ((stats.titleHits >= 1 || stats.slugHits >= 1) && (stats.headingHits || 0) >= 1)) && stats.baseScore >= 16) {
    return true;
  }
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

const FORBIDDEN_META_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function canonicalVaultDir(vaultDir) {
  try {
    return fs.realpathSync(vaultDir);
  } catch {
    return path.resolve(vaultDir);
  }
}

function readRegularFileBounded(absPath, maxBytes) {
  let lst;
  try {
    lst = fs.lstatSync(absPath);
  } catch {
    return null;
  }
  if (lst.isSymbolicLink() || !lst.isFile() || lst.size > maxBytes) return null;
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
  let fd;
  try {
    fd = fs.openSync(absPath, flags);
  } catch {
    return null;
  }
  try {
    const fst = fs.fstatSync(fd);
    if (!fst.isFile() || fst.size > maxBytes) return null;
    const chunks = [];
    let total = 0;
    const buf = Buffer.allocUnsafe(Math.min(65536, Math.max(4096, fst.size || 4096)));
    while (true) {
      const remaining = maxBytes - total;
      const toRead = Math.min(buf.length, remaining + 1);
      const n = fs.readSync(fd, buf, 0, toRead, null);
      if (n <= 0) break;
      total += n;
      if (total > maxBytes) return null;
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    return Buffer.concat(chunks, total).toString('utf8');
  } catch {
    return null;
  } finally {
    try { fs.closeSync(fd); } catch {}
  }
}

function readVaultFileSafe(absPath, vaultDirReal, maxBytes = 2 * 1024 * 1024) {
  if (!absPath || !vaultDirReal) return null;
  const vaultPrefix = vaultDirReal.endsWith(path.sep) ? vaultDirReal : vaultDirReal + path.sep;
  let lst;
  try {
    lst = fs.lstatSync(absPath);
  } catch {
    return null;
  }
  if (lst.isSymbolicLink() || !lst.isFile() || lst.size > maxBytes) return null;
  let real;
  try {
    real = fs.realpathSync(absPath);
  } catch {
    return null;
  }
  if (!real.startsWith(vaultPrefix) || isSensitivePath(real, vaultDirReal)) return null;
  return readRegularFileBounded(real, maxBytes);
}

function isValidVaultDir(dir) {
  if (!dir || typeof dir !== 'string') return false;
  try {
    const canonPath = path.join(dir, 'canon');
    const st = fs.lstatSync(canonPath);
    return !st.isSymbolicLink() && st.isDirectory();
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
  let str = String(raw || '').trim();
  if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    str = str.slice(1, -1).trim();
  }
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
  const meta = Object.create(null);
  if (match) {
    const lines = match[1].split(/\r?\n/);
    let activeListKey = '';
    let activeListItems = [];

    const flushActiveList = () => {
      if (!activeListKey) return;
      if (activeListItems.length > 0) {
        meta[activeListKey] = activeListItems.join(', ');
      }
      activeListKey = '';
      activeListItems = [];
    };

    for (const line of lines) {
      if (activeListKey) {
        const itemMatch = line.match(/^\s*-\s+(.+)$/);
        if (itemMatch) {
          const item = itemMatch[1].trim().replace(/^["']|["']$/g, '').trim();
          if (item) activeListItems.push(item);
          continue;
        }
        if (/^\s*(?:#.*)?$/.test(line)) {
          continue;
        }
        flushActiveList();
      }

      const m = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim().toLowerCase();
      if (FORBIDDEN_META_KEYS.has(key)) continue;
      const rawVal = m[2].trim();
      if (!rawVal) {
        if (key === 'keywords') {
          activeListKey = 'keywords';
          activeListItems = [];
        }
        continue;
      }
      meta[key] = key === 'keywords'
        ? cleanKeywords(rawVal)
        : rawVal.replace(/^["']|["']$/g, '');
    }
    flushActiveList();
  }
  if (!meta.title) {
    const h1 = headText.match(/^#\s+(.+)$/m);
    if (h1) meta.title = h1[1].trim();
  }
  return meta;
}

function stripFrontmatterBody(text) {
  return String(text || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function stripMarkdownInline(text) {
  return String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~]+/g, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCanonHeadings(headText) {
  const body = stripFrontmatterBody(headText);
  const headings = [];
  const seen = new Set();
  let inCodeFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const m = line.match(/^#{2,3}\s+(.+)$/);
    if (!m) continue;
    const cleaned = stripMarkdownInline(m[1].replace(/^\d+(?:\.\d+)*[.):]?\s*/, ''));
    const safe = sanitizeAndRedact(cleaned, 120).trim();
    if (!safe) continue;
    const key = stripDiacritics(safe);
    if (!seen.has(key)) {
      seen.add(key);
      headings.push(safe);
      if (headings.length >= 10) break;
    }
  }
  return headings;
}

function deriveKeywordsFromLesson(slug, title, headings) {
  // Record ASCII stems of Vietnamese diacritic words appearing in title/headings so slug words
  // stripped of diacritics (e.g. "ban", "ve", "tau", "ngay") are not mistaken for English tech terms.
  const accentedStems = new Set();
  const collectAccented = (text) => {
    const norm = normalizeVietnameseText(text);
    for (const raw of norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
      if (VI_DIACRITIC_RE.test(raw)) {
        const ascii = stripDiacritics(raw).replace(/[^a-z0-9]/g, '');
        if (ascii.length >= 2) accentedStems.add(ascii);
      }
    }
  };
  collectAccented(title);
  for (const h of (headings || []).slice(0, 6)) collectAccented(h);

  const techCandidates = new Map();
  const accentedCandidates = new Map();
  const addFrom = (text, basePriority, isSlug = false) => {
    const norm = normalizeVietnameseText(text);
    for (const raw of norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
      const hasAccent = VI_DIACRITIC_RE.test(raw);
      if (VI_DIACRITIC_STOPWORDS.has(raw)) continue;
      const ascii = stripDiacritics(raw).replace(/[^a-z0-9]/g, '');
      if (ascii.length < 2 || /^\d+$/.test(ascii)) continue;
      if (!hasAccent && ASCII_STOPWORDS.has(ascii)) continue;
      if (AUTO_KW_NOISE.has(ascii)) continue;

      if (hasAccent) {
        if (ascii.length < 4) continue;
        const score = basePriority + (ascii.length >= 5 ? 1 : 0);
        const prev = accentedCandidates.get(ascii);
        if (!prev || score > prev.score) {
          accentedCandidates.set(ascii, { display: raw, score });
        }
        continue;
      }

      // Skip unaccented slug tokens that correspond to Vietnamese accented words in title/headings
      if (isSlug && accentedStems.has(ascii)) continue;

      const score = basePriority + (ascii.length >= 4 ? 2 : 0);
      const prev = techCandidates.get(ascii);
      if (!prev || score > prev.score) {
        techCandidates.set(ascii, { display: ascii, score });
      }
    }
  };

  addFrom(title, 6, false);
  addFrom(slug, 5, true);
  if (techCandidates.size < 6) {
    for (const h of (headings || []).slice(0, 6)) {
      addFrom(h, 2, false);
    }
  }

  const rankedTech = [...techCandidates.values()]
    .sort((a, b) => b.score - a.score || b.display.length - a.display.length)
    .slice(0, 10)
    .map((x) => x.display);

  // Only pad with accented Vietnamese tokens if fewer than 3 technical terms were found
  if (rankedTech.length < 3) {
    const pad = [...accentedCandidates.values()]
      .sort((a, b) => b.score - a.score || b.display.length - a.display.length)
      .slice(0, 6 - rankedTech.length)
      .map((x) => x.display);
    rankedTech.push(...pad);
  }

  return sanitizeAndRedact(rankedTech.slice(0, 10).join(', '), 300).trim();
}

function extractActionRule(headText, meta) {
  if (meta && meta.repo_fit && String(meta.repo_fit).trim()) {
    return truncateClean(sanitizeAndRedact(meta.repo_fit, 220), 150);
  }
  const body = stripFrontmatterBody(headText);
  const PREFERRED_HEADING_RE = /(?:tóm tắt|tom tat|nguyên tắc|nguyen tac|checklist|action|quy tắc|quy tac|kết luận|ket luan|takeaway|tl;?dr|áp dụng|ap dung)/i;
  let inCodeFence = false;
  let inPreferred = false;
  let preferredCandidate = '';
  let fallbackCandidate = '';

  for (const rawLine of body.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || !trimmed) continue;
    const hm = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (hm) {
      inPreferred = PREFERRED_HEADING_RE.test(hm[1]);
      continue;
    }
    if (/^[-*_]{3,}$/.test(trimmed) || trimmed.startsWith('|') || trimmed.startsWith('>')) continue;
    const clean = stripMarkdownInline(trimmed);
    if (clean.length < 18) continue;
    // Extract concise first sentence if the paragraph is multi-sentence (avoid short abbreviation splits like "e.g.")
    const splitFirst = clean.split(/(?<=[.!?])\s+/)[0] || clean;
    const firstSent = splitFirst.length >= 18 ? splitFirst : clean;
    if (inPreferred && !preferredCandidate) {
      preferredCandidate = firstSent;
      break;
    }
    if (!fallbackCandidate && !trimmed.startsWith('#')) {
      fallbackCandidate = firstSent;
    }
  }

  const chosen = preferredCandidate || fallbackCandidate;
  return chosen ? truncateClean(sanitizeAndRedact(chosen, 220), 150) : '';
}

function scanVaultStats(vaultDir) {
  const vaultReal = canonicalVaultDir(vaultDir);
  const vaultPrefix = vaultReal.endsWith(path.sep) ? vaultReal : vaultReal + path.sep;
  const canonDir = path.join(vaultReal, 'canon');
  let count = 0;
  let maxMtime = 0;
  const files = [];
  const manifestLines = [];

  const isInsideVault = (absPath) => {
    try {
      const real = fs.realpathSync(absPath);
      return real.startsWith(vaultPrefix);
    } catch {
      return false;
    }
  };

  (function walk(d) {
    let entries;
    try {
      const dst = fs.lstatSync(d);
      if (dst.isSymbolicLink() || !dst.isDirectory()) return;
      if (!isInsideVault(d)) return;
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        walk(p);
      } else if (e.isFile() && e.name.endsWith('.md')) {
        try {
          const st = fs.lstatSync(p);
          if (st.isSymbolicLink() || !st.isFile()) continue;
          const real = fs.realpathSync(p);
          if (!real.startsWith(vaultPrefix) || isSensitivePath(real, vaultReal)) continue;
          count++;
          const mt = Math.floor(st.mtimeMs);
          if (mt > maxMtime) maxMtime = mt;
          const rel = path.relative(vaultReal, real).replace(/\\/g, '/');
          manifestLines.push(`${rel}|${st.size}|${mt}`);
          files.push(real);
        } catch {}
      }
    }
  })(canonDir);

  const memDir = path.join(vaultReal, 'memory');
  try {
    const mst = fs.lstatSync(memDir);
    if (!mst.isSymbolicLink() && mst.isDirectory() && isInsideVault(memDir)) {
      for (const e of fs.readdirSync(memDir, { withFileTypes: true })) {
        if (e.isSymbolicLink() || !e.isFile() || !e.name.endsWith('.jsonl')) continue;
        const p = path.join(memDir, e.name);
        try {
          const st = fs.lstatSync(p);
          if (st.isSymbolicLink() || !st.isFile()) continue;
          const real = fs.realpathSync(p);
          if (!real.startsWith(vaultPrefix) || isSensitivePath(real, vaultReal)) continue;
          const mt = Math.floor(st.mtimeMs);
          if (mt > maxMtime) maxMtime = mt;
          manifestLines.push(`memory/${e.name}|${st.size}|${mt}`);
        } catch {}
      }
    }
  } catch {}

  manifestLines.sort();
  const fingerprint = crypto
    .createHash('sha1')
    .update(manifestLines.join('\n'))
    .digest('hex')
    .slice(0, 16);

  return { count, maxMtime, fingerprint, files };
}

function parseVaultMemoryJsonl(vaultDir) {
  const vaultReal = canonicalVaultDir(vaultDir);
  const memDir = path.join(vaultReal, 'memory');
  const instinctsById = new Map();
  const idlessInstinctRows = [];
  const expMap = new Map();

  let entries;
  try {
    const mst = fs.lstatSync(memDir);
    if (mst.isSymbolicLink() || !mst.isDirectory()) {
      return { instincts: [], experiences: [] };
    }
    entries = fs.readdirSync(memDir, { withFileTypes: true });
  } catch {
    return { instincts: [], experiences: [] };
  }

  const jsonlFiles = entries
    .filter((e) => !e.isSymbolicLink() && e.isFile() && e.name.endsWith('.jsonl'))
    .map((e) => e.name)
    .sort();

  for (const f of jsonlFiles) {
    const isInstinct = f.startsWith('instincts.');
    const isExp = f.startsWith('experiences.');
    if (!isInstinct && !isExp) continue;
    const raw = readVaultFileSafe(path.join(memDir, f), vaultReal, 8 * 1024 * 1024);
    if (raw === null) continue;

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
  const vaultReal = canonicalVaultDir(vaultDir);
  const { maxMtime, fingerprint, files } = precomputedStats || scanVaultStats(vaultReal);
  const canonRoot = path.join(vaultReal, 'canon');
  const lessons = [];
  const topicCounts = Object.create(null);
  let youtubeCount = 0;
  let githubCount = 0;

  for (const absPath of [...files].sort()) {
    const rawContent = readVaultFileSafe(absPath, vaultReal, 2 * 1024 * 1024);
    if (rawContent === null) continue;
    let realPath = absPath;
    try {
      realPath = fs.realpathSync(absPath);
    } catch {}
    const relPath = sanitizeAndRedact(path.relative(vaultReal, realPath).replace(/\\/g, '/'), 260);
    const rawTopic = path.relative(canonRoot, realPath).split(path.sep)[0] || 'general';
    const topic = FORBIDDEN_META_KEYS.has(rawTopic.toLowerCase())
      ? 'general'
      : sanitizeScope(rawTopic, 'general');
    const lineCount = rawContent ? rawContent.replace(/\r?\n$/, '').split(/\r?\n/).length : 0;
    const head = rawContent.slice(0, 4500);
    const meta = parseCanonFrontmatter(head);
    const source = sanitizePublicSourceUrl(meta.source || '');
    const sourceKey = canonicalizeSourceUrl(source);
    if (/youtu\.?be/i.test(source)) youtubeCount++;
    else if (/github\.com/i.test(source)) githubCount++;

    const slug = sanitizeScope(meta.slug || path.basename(realPath, '.md'), path.basename(realPath, '.md'));
    const title = sanitizeAndRedact(meta.title || path.basename(realPath, '.md'), 220);
    const headings = extractCanonHeadings(head);
    const rawKeywords = sanitizeAndRedact(meta.keywords || '', 300).trim();
    const keywordsAutoDerived = !rawKeywords;
    const keywords = keywordsAutoDerived ? deriveKeywordsFromLesson(slug, title, headings) : rawKeywords;
    const actionRule = extractActionRule(head, meta);

    topicCounts[topic] = (topicCounts[topic] || 0) + 1;
    lessons.push({
      slug,
      topic: sanitizeScope(meta.topic || topic, 'general'),
      title,
      source,
      sourceKey,
      author: sanitizeAndRedact(meta.author || '', 100),
      role: sanitizeAndRedact(meta.role || '', 100),
      keywords,
      keywordsAutoDerived,
      headings,
      actionRule,
      verdict: sanitizeAndRedact(meta.verdict || '', 40),
      repoFit: sanitizeAndRedact(meta.repo_fit || '', 320),
      lineCount,
      relPath,
      absPath: realPath,
    });
  }

  const { instincts, experiences } = parseVaultMemoryJsonl(vaultReal);
  return {
    schema_version: CACHE_SCHEMA_VERSION,
    vaultDir: vaultReal,
    remoteUrl: VAULT_REMOTE_URL,
    count: lessons.length,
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

  if (!opts.forceRebuild) {
    try {
      const rawCache = readRegularFileBounded(cachePath, 20 * 1024 * 1024);
      if (rawCache !== null) {
        const cached = JSON.parse(rawCache);
        if (
          cached &&
          typeof cached === 'object' &&
          cached.schema_version === CACHE_SCHEMA_VERSION &&
          cached.vaultDir === vaultDir &&
          cached.fingerprint === stats.fingerprint &&
          Array.isArray(cached.lessons) &&
          Array.isArray(cached.instincts) &&
          Array.isArray(cached.experiences)
        ) {
          return cached;
        }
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

function resolveVaultIndex(opts = {}) {
  if (opts && opts.vaultIndex && typeof opts.vaultIndex === 'object' && Array.isArray(opts.vaultIndex.lessons)) {
    const vi = opts.vaultIndex;
    return {
      ...vi,
      vaultDir: vi.vaultDir ?? null,
      instincts: Array.isArray(vi.instincts) ? vi.instincts : [],
      experiences: Array.isArray(vi.experiences) ? vi.experiences : [],
    };
  }
  return loadVaultIndex(opts);
}

function searchVault(query = '', opts = {}) {
  const idx = resolveVaultIndex(opts);
  if (!idx) return { connected: false, vaultDir: null, lessons: [], instincts: [], experiences: [] };

  let pool = idx.lessons;
  if (opts.topic) {
    const t = String(opts.topic).toLowerCase();
    pool = pool.filter((l) => String(l.topic || '').toLowerCase() === t);
  } else if (Array.isArray(opts.domains) && opts.domains.length > 0) {
    const allowed = new Set();
    for (const d of opts.domains) {
      const dk = String(d || '').toLowerCase();
      if (Object.hasOwn(DOMAIN_TOPIC_MAP, dk)) {
        for (const topic of DOMAIN_TOPIC_MAP[dk]) allowed.add(topic);
      }
    }
    if (allowed.size > 0) pool = pool.filter((l) => allowed.has(l.topic));
  } else if (opts.domain) {
    const dk = String(opts.domain).toLowerCase();
    if (Object.hasOwn(DOMAIN_TOPIC_MAP, dk)) {
      const allowed = new Set(DOMAIN_TOPIC_MAP[dk]);
      pool = pool.filter((l) => allowed.has(l.topic));
    }
  }

  const limit = Math.max(1, Math.min(50, Number(opts.limit) || 10));
  const rawQuery = String(query || '').trim();
  const strict = Boolean(opts.strict);

  if (strict) {
    pool = pool.filter((l) => !SKIP_STRICT_VERDICTS.has(String(l.verdict || '').trim().toUpperCase()));
  }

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
  const queryBigrams = extractQueryBigrams(rawQuery);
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
  const normAsciiPhraseField = (text) => stripDiacritics(text).replace(/[^a-z0-9]+/g, ' ').trim();
  const indexedPool = pool.map((l) => {
    const headingsList = Array.isArray(l.headings) ? l.headings : [];
    const headingsText = headingsList.join(' ');
    const titleW = extractFieldWords(l.title);
    const kwW = extractFieldWords(l.keywords);
    const slugW = extractFieldWords(l.slug);
    const topicW = extractFieldWords(l.topic);
    const repoFitW = extractFieldWords(l.repoFit);
    const authorW = extractFieldWords(l.author);
    const headingsW = extractFieldWords(headingsText);
    const phraseFields = [l.title, l.slug, l.keywords, ...headingsList]
      .map(normAsciiPhraseField)
      .filter(Boolean);
    const asciiPhraseText = phraseFields.length > 0 ? ` ${phraseFields.join(' | ')} ` : ' ';
    const docAscii = new Set([
      ...titleW.asciiSet,
      ...kwW.asciiSet,
      ...slugW.asciiSet,
      ...topicW.asciiSet,
      ...repoFitW.asciiSet,
      ...authorW.asciiSet,
      ...headingsW.asciiSet,
    ]);
    for (const w of docAscii) df.set(w, (df.get(w) || 0) + 1);
    return {
      item: l,
      titleW,
      kwW,
      slugW,
      topicW,
      repoFitW,
      authorW,
      headingsW,
      asciiPhraseText,
    };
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
      let headingHits = 0;
      let bigramHits = 0;
      let maxMatchedIdf = 0;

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
        const mH = titleDiacriticConflict ? 0 : matchFieldToken(entry.headingsW, tok, hasAccents);

        if (mT > 0 || mK > 0 || mS > 0 || mTp > 0 || mR > 0 || mA > 0 || mH > 0) {
          const idf = docCount >= 5 ? Math.log(1 + docCount / (1 + (df.get(tok.ascii) || 1))) : 1;
          if (idf > maxMatchedIdf) maxMatchedIdf = idf;
          const raw = mT * 4 + mK * 4 + mS * 3 + mH * 2 + mTp * 2 + mR * 1.5 + mA * 1;
          baseScore += raw;
          score += raw * idf;
          matchedCount++;
          if (mK > 0) kwHits++;
          if (mK >= 0.9) strongKwHits++;
          if (mT > 0) titleHits++;
          if (mS > 0) slugHits++;
          if (mH > 0) headingHits++;
        }
      }

      if (queryBigrams.length > 0 && matchedCount > 0) {
        for (const bg of queryBigrams) {
          if (entry.asciiPhraseText.includes(` ${bg} `)) {
            bigramHits++;
            score += 12;
            baseScore += 6;
          }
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
        headingHits,
        bigramHits,
        maxMatchedIdf,
        coverage,
      };
    })
    .filter((x) => (strict ? passesStrictRelevance(x, tokens, docCount) : x.score > 0))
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
  const out = execFileSync(
    'git',
    ['-c', 'core.fsmonitor=false', '-c', 'core.symlinks=false', '-C', vaultDir, 'pull', '--ff-only'],
    {
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  ).trim();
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

const PART_INCIDENT_PERCENTILE_RE = /\b(?:latency|percentile|tail|sla|slo|sev|incident|priority)\b/i;

function extractPartMarker(text) {
  const norm = normalizeVietnameseText(String(text || '').slice(0, 400));
  const explicit = norm.match(
    /(?:^|[\s\-_([:/])(?:part|phan|phần|tap|tập|ep|episode|chapter|chuong|chương|module|buoi|buổi|bai|bài)(?:[ \t]{0,3}[-_:#][ \t]{0,3}|[ \t]{1,3})?(\d{1,3})(?=$|[\s\-_)\]:/,.])/i
  );
  if (explicit) return `part:${Number(explicit[1])}`;
  if (!PART_INCIDENT_PERCENTILE_RE.test(norm)) {
    const shortP = norm.match(/(?:^|[\s\-_([:/])p([1-9]|1[0-9]|20)(?=$|[\s\-_)\]:/,.])/i);
    if (shortP) return `part:${Number(shortP[1])}`;
  }
  return '';
}

function extractSeriesKey(slug) {
  const s = String(slug || '').slice(0, 260).toLowerCase().trim();
  if (!s) return null;
  const m1 = s.match(/^([a-z0-9-]+?)-(?:p|part-?|module-?|ep-?|ch-?|chapter-?|lesson-?|bai-?|phan-?|tap-?)(\d{1,3})(?:-|$)/);
  if (m1) return { series: m1[1], part: Number(m1[2]) };
  const m2 = s.match(/^([a-z][a-z0-9-]*?)-(\d{2})(?:-|$)/);
  if (m2) return { series: m2[1], part: Number(m2[2]) };
  return null;
}

function buildSimilarityBag(fields) {
  const weights = new Map();
  const addTokens = (text, w) => {
    const norm = normalizeVietnameseText(text);
    for (const raw of norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
      if (VI_DIACRITIC_STOPWORDS.has(raw)) continue;
      const ascii = stripDiacritics(raw).replace(/[^a-z0-9]/g, '');
      if (ascii.length < 2 || /^\d+$/.test(ascii)) continue;
      if (ASCII_STOPWORDS.has(ascii) || AUTO_KW_NOISE.has(ascii)) continue;
      const prev = weights.get(ascii) || 0;
      if (w > prev) weights.set(ascii, w);
    }
  };
  for (const [text, weight] of fields) {
    if (text) addTokens(text, weight);
  }
  return weights;
}

function buildCorpusSimilarityIndex(lessons) {
  const df = new Map();
  const bags = lessons.map((l) => {
    const bag = buildSimilarityBag([
      [l.title, 1.5],
      [l.slug, 1.4],
      [l.keywords, 1.3],
      [Array.isArray(l.headings) ? l.headings.slice(0, 6).join(' ') : '', 0.8],
    ]);
    for (const tok of bag.keys()) {
      df.set(tok, (df.get(tok) || 0) + 1);
    }
    return { lesson: l, bag };
  });

  const N = Math.max(1, lessons.length);
  const idfOf = (tok) => Math.log(1 + N / (1 + (df.get(tok) || 1)));
  const vectors = bags.map(({ lesson, bag }) => {
    const vec = new Map();
    let normSq = 0;
    for (const [tok, tfW] of bag.entries()) {
      const w = tfW * idfOf(tok);
      vec.set(tok, w);
      normSq += w * w;
    }
    return { lesson, vec, norm: Math.sqrt(normSq) };
  });

  return { vectors, idfOf };
}

function computeVectorSimilarity(vecA, normA, vecB, normB, topicBonus = 0) {
  if (!normA || !normB || vecA.size === 0 || vecB.size === 0) {
    return { similarity: 0, sharedTokens: [] };
  }
  const [small, large] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
  let dot = 0;
  const sharedTokens = [];
  for (const [tok, wSmall] of small.entries()) {
    const wLarge = large.get(tok);
    if (wLarge !== undefined) {
      dot += wSmall * wLarge;
      sharedTokens.push(tok);
    }
  }
  if (sharedTokens.length === 0) return { similarity: 0, sharedTokens: [] };
  const cosine = dot / (normA * normB);
  const unionSize = vecA.size + vecB.size - sharedTokens.length;
  const jaccard = unionSize > 0 ? sharedTokens.length / unionSize : 0;
  const similarity = Math.min(1, 0.7 * cosine + 0.3 * jaccard + topicBonus);
  return { similarity, sharedTokens };
}

function clampThreshold(val, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0.1, Math.min(0.99, num));
}

function checkVaultDuplicate(input, opts = {}) {
  const idx = resolveVaultIndex(opts);
  const threshold = clampThreshold(opts.threshold, 0.45);
  if (!idx) {
    return {
      connected: false,
      verdict: 'NET_NEW',
      threshold,
      sourceKey: '',
      exactMatches: [],
      nearMatches: [],
    };
  }

  let rawUrl = '';
  let title = '';
  let keywords = '';
  let topic = '';
  if (typeof input === 'string') {
    const trimmed = input.slice(0, 2048).trim();
    if (/^https?:\/\//i.test(trimmed)) rawUrl = trimmed;
    else title = trimmed.slice(0, 500);
  } else if (input && typeof input === 'object') {
    rawUrl = String(input.url || '').slice(0, 2048).trim();
    title = String(input.title || '').slice(0, 500).trim();
    keywords = String(input.keywords || '').slice(0, 2000).trim();
    topic = String(input.topic || '').slice(0, 100).trim().toLowerCase();
  }

  const inputSourceKey = canonicalizeSourceUrl(rawUrl);

  // 1. Exact Source Match (with multi-part series awareness)
  if (inputSourceKey) {
    const exactHits = idx.lessons.filter((l) => l.sourceKey && l.sourceKey === inputSourceKey);
    if (exactHits.length > 0) {
      const inputPart = title ? extractPartMarker(title) : '';
      const hitParts = exactHits.map((h) => extractPartMarker(`${h.slug || ''} ${h.title || ''}`));
      const isDistinctMultiPart = Boolean(
        inputPart &&
        hitParts.every(Boolean) &&
        !hitParts.includes(inputPart)
      );
      return {
        connected: true,
        verdict: isDistinctMultiPart ? 'MULTI_PART' : 'EXACT_DUP',
        threshold,
        sourceKey: inputSourceKey,
        exactMatches: exactHits.map((m) => ({
          relPath: m.relPath,
          title: m.title,
          topic: m.topic,
          source: m.source,
          sourceKey: m.sourceKey,
          verdict: m.verdict,
        })),
        nearMatches: [],
      };
    }
  }

  // 2. Near-Duplicate Semantic/Lexical Match
  const inputBag = buildSimilarityBag([
    [title, 1.5],
    [keywords, 1.3],
  ]);
  if (inputBag.size === 0) {
    return {
      connected: true,
      verdict: 'NET_NEW',
      threshold,
      sourceKey: inputSourceKey,
      exactMatches: [],
      nearMatches: [],
    };
  }

  const { vectors, idfOf } = buildCorpusSimilarityIndex(idx.lessons);
  const inputVec = new Map();
  let inputNormSq = 0;
  for (const [tok, tfW] of inputBag.entries()) {
    const w = tfW * idfOf(tok);
    inputVec.set(tok, w);
    inputNormSq += w * w;
  }
  const inputNorm = Math.sqrt(inputNormSq);
  const minShared = inputVec.size <= 1 ? 1 : 2;
  const inputPart = title ? extractPartMarker(title) : '';

  const scored = [];
  for (const entry of vectors) {
    const bonus = topic && String(entry.lesson.topic || '').toLowerCase() === topic ? 0.05 : 0;
    const { similarity, sharedTokens } = computeVectorSimilarity(inputVec, inputNorm, entry.vec, entry.norm, bonus);
    if (sharedTokens.length < minShared || similarity < threshold) continue;
    // Skip distinct multi-part check when titles share a clear part difference
    const lessonPart = extractPartMarker(`${entry.lesson.slug || ''} ${entry.lesson.title || ''}`);
    if (inputPart && lessonPart && inputPart !== lessonPart) continue;
    scored.push({
      relPath: entry.lesson.relPath,
      title: entry.lesson.title,
      topic: entry.lesson.topic,
      source: entry.lesson.source,
      similarity: Math.round(similarity * 1000) / 1000,
      sharedTokens: sharedTokens.slice(0, 12),
    });
  }

  scored.sort((a, b) => b.similarity - a.similarity);
  const top3 = scored.slice(0, 3);
  return {
    connected: true,
    verdict: top3.length > 0 ? 'NEAR_DUP' : 'NET_NEW',
    threshold,
    sourceKey: inputSourceKey,
    exactMatches: [],
    nearMatches: top3,
  };
}

function auditVaultDuplicates(opts = {}) {
  const idx = resolveVaultIndex(opts);
  const threshold = clampThreshold(opts.threshold, 0.55);
  if (!idx) {
    return {
      connected: false,
      vaultDir: null,
      threshold,
      totalLessons: 0,
      emptyKeywordsCount: 0,
      missingSourceCount: 0,
      bloatedCount: 0,
      exactDuplicates: [],
      multiPartSeries: [],
      nearDuplicates: [],
      healthScore: 0,
      recommendations: ['Connect a Lesson Everyday vault via `harness vault connect <path>`.'],
    };
  }

  const totalLessons = idx.lessons.length;
  let emptyKeywordsCount = 0;
  let missingSourceCount = 0;
  let bloatedCount = 0;
  const bySourceKey = new Map();

  for (const l of idx.lessons) {
    if (l.keywordsAutoDerived || !l.keywords) emptyKeywordsCount++;
    if (!l.source) missingSourceCount++;
    if ((l.lineCount || 0) > 450) bloatedCount++;
    if (l.sourceKey) {
      const list = bySourceKey.get(l.sourceKey) || [];
      list.push(l);
      bySourceKey.set(l.sourceKey, list);
    }
  }

  const exactDuplicates = [];
  const multiPartSeries = [];

  for (const [sourceKey, group] of bySourceKey.entries()) {
    if (group.length < 2) continue;
    const partMarkers = group.map((l) => extractPartMarker(`${l.slug || ''} ${l.title || ''}`));
    const uniqueParts = new Set(partMarkers.filter(Boolean));
    const isValidMultiPart = uniqueParts.size === group.length;
    const summary = {
      sourceKey,
      source: group[0].source,
      count: group.length,
      lessons: group.map((l) => ({ relPath: l.relPath, title: l.title, topic: l.topic })),
    };
    if (isValidMultiPart) multiPartSeries.push(summary);
    else exactDuplicates.push(summary);
  }

  exactDuplicates.sort((a, b) => b.count - a.count || a.sourceKey.localeCompare(b.sourceKey));
  multiPartSeries.sort((a, b) => b.count - a.count || a.sourceKey.localeCompare(b.sourceKey));

  const { vectors } = buildCorpusSimilarityIndex(idx.lessons);
  const docCount = vectors.length;
  const seriesKeys = vectors.map((v) => extractSeriesKey(v.lesson.slug));
  const rawPostings = new Map();
  for (let i = 0; i < docCount; i++) {
    const vec = vectors[i].vec;
    if (vec.size === 0) continue;
    for (const tok of vec.keys()) {
      let list = rawPostings.get(tok);
      if (!list) {
        list = [];
        rawPostings.set(tok, list);
      }
      list.push(i);
    }
  }

  const maxPostingDf = docCount >= 40 ? Math.floor(docCount * 0.35) : docCount;
  const minCandidateShared = docCount >= 40 ? 3 : 2;
  const postings = new Map();
  for (const [tok, list] of rawPostings.entries()) {
    if (list.length < 2) continue;
    if (docCount >= 40 && list.length > maxPostingDf) continue;
    postings.set(tok, { list, cursor: 0 });
  }

  const sharedCounts = new Uint32Array(docCount);
  const touched = [];
  const nearPairs = [];

  for (let i = 0; i < docCount; i++) {
    const a = vectors[i];
    if (a.vec.size === 0) continue;
    touched.length = 0;

    for (const tok of a.vec.keys()) {
      const entry = postings.get(tok);
      if (!entry) continue;
      const list = entry.list;
      while (entry.cursor < list.length && list[entry.cursor] <= i) entry.cursor++;
      for (let k = entry.cursor; k < list.length; k++) {
        const j = list[k];
        if (sharedCounts[j] === 0) touched.push(j);
        sharedCounts[j]++;
      }
    }

    const sa = seriesKeys[i];
    for (let t = 0; t < touched.length; t++) {
      const j = touched[t];
      const c = sharedCounts[j];
      sharedCounts[j] = 0;
      if (c < minCandidateShared) continue;
      const b = vectors[j];
      if (a.lesson.sourceKey && a.lesson.sourceKey === b.lesson.sourceKey) continue;
      const sb = seriesKeys[j];
      if (sa && sb && sa.series === sb.series && sa.part !== sb.part) continue;
      const { similarity, sharedTokens } = computeVectorSimilarity(a.vec, a.norm, b.vec, b.norm, 0);
      if (sharedTokens.length < 3 || similarity < threshold) continue;
      nearPairs.push({
        similarity: Math.round(similarity * 1000) / 1000,
        sharedTokens: sharedTokens.slice(0, 10),
        a: { relPath: a.lesson.relPath, title: a.lesson.title, topic: a.lesson.topic, source: a.lesson.source },
        b: { relPath: b.lesson.relPath, title: b.lesson.title, topic: b.lesson.topic, source: b.lesson.source },
      });
    }
  }
  nearPairs.sort((x, y) => y.similarity - x.similarity);
  const nearDuplicates = nearPairs.slice(0, 30);

  let healthScore = 100;
  healthScore -= Math.min(30, exactDuplicates.length * 6);
  healthScore -= Math.min(25, nearDuplicates.length * 2);
  healthScore -= Math.min(15, missingSourceCount * 3);
  healthScore -= Math.min(15, Math.round((emptyKeywordsCount / Math.max(1, totalLessons)) * 25));
  healthScore -= Math.min(15, bloatedCount * 3);
  healthScore = Math.max(0, Math.min(100, healthScore));

  const recommendations = [];
  if (exactDuplicates.length > 0) {
    recommendations.push(`Review ${exactDuplicates.length} exact-source duplicate group(s): merge overlaps or narrow URLs to chapter/part subpaths.`);
  }
  if (nearDuplicates.length > 0) {
    recommendations.push(`Inspect ${nearDuplicates.length} near-duplicate pair(s) (similarity >= ${threshold}) for potential consolidation.`);
  }
  if (emptyKeywordsCount > 0) {
    recommendations.push(`Backfill explicit frontmatter keywords on ${emptyKeywordsCount} lesson(s) (auto-derived at index time until backfilled).`);
  }
  if (missingSourceCount > 0) {
    recommendations.push(`Add canonical source URLs to ${missingSourceCount} lesson(s).`);
  }
  if (bloatedCount > 0) {
    recommendations.push(`Split or compress ${bloatedCount} lesson(s) exceeding 450 lines.`);
  }
  if (recommendations.length === 0) {
    recommendations.push('Vault hygiene is clean: 0 exact duplicates, 0 high-overlap pairs, and complete metadata.');
  }

  return {
    connected: true,
    vaultDir: idx.vaultDir,
    threshold,
    totalLessons,
    emptyKeywordsCount,
    missingSourceCount,
    bloatedCount,
    exactDuplicates,
    multiPartSeries,
    nearDuplicates,
    healthScore,
    recommendations,
  };
}

module.exports = {
  VAULT_REMOTE_URL,
  DOMAIN_TOPIC_MAP,
  stripDiacritics,
  canonicalizeSourceUrl,
  extractPartMarker,
  extractSeriesKey,
  resolveVaultPath,
  setVaultPath,
  loadVaultIndex,
  searchVault,
  checkVaultDuplicate,
  auditVaultDuplicates,
  pullVault,
  buildVaultDigestSnippet,
};
