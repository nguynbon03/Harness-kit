#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { isSensitivePath } = require('../hooks/lib/security.cjs');

const ROOT = path.resolve(__dirname, '..');
const MAX_WALK_FILES = 12000;
const MAX_VISITED_ENTRIES = 50000;
const MAX_WALK_DEPTH = 14;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_PATTERN_LEN = 512;
const MAX_BRACE_EXPANSIONS = 64;
const MAX_REPORT_ITEMS = 200;
const MIN_TRUNCATION_LINE_FLOOR = 25;
const TRUNCATION_RATIO = 0.75;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ALWAYS_IGNORED_NAMES = new Set([
  '.git', 'node_modules', '__pycache__', '.venv', '.DS_Store',
  '.github', '.changeset', '.vscode', '.idea', 'dist', 'build', 'coverage',
]);

const ALWAYS_IGNORED_FILE_RE = /^(?:LICENSE|COPYING|CONTRIBUTING|CODE_OF_CONDUCT|CHANGELOG|SECURITY|CITATION|NOTICE|AUTHORS|MAINTAINERS|GOVERNANCE|ROADMAP)(?:\.[a-z0-9]+)?$|\.(?:pyc|pyo|map|lock)$/i;

const REUSABLE_PATH_RE = /(?:^|\/)(?:SKILL\.md|AGENTS\.md|ETHOS\.md|HARNESS\.md|program\.md|prompts\.py|skills\/|\.claude\/|\.agents\/|\.omp\/|\.codex\/|references\/|prompts\/|templates\/|hooks\/|commands\/|playbooks\/|scripts\/|agents\/|modes\/|sections\/|guides\/)/i;
const REUSABLE_EXT_RE = /\.(?:md|py|mjs|cjs|js|ts|sh|json|dot|html|css|toml|yaml|yml|template)$/i;

const GENERIC_BASENAMES = new Set([
  'readme.md', 'index.md', 'index.js', 'index.ts', 'index.mjs', 'index.cjs', 'index.html',
  'guide.md', 'config.json', 'config.yaml', 'config.yml', 'prompt.md', 'troubleshooting.md',
  'skill.md', 'examples.md', 'overview.md', 'notes.md',
]);

const CATCH_ALL_PATTERNS = new Set(['*', '**', '**/*', './**', './*', './**/*']);
const CATCH_ALL_PROBES = [
  'a/b.md',
  'a/b/c.md',
  'skills/x/scripts/run.py',
  '.claude/hooks/check.sh',
];

function normalizeRel(p) {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '');
}

function expandHome(p) {
  const s = String(p || '');
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(os.homedir(), s.slice(2));
  return s;
}

/**
 * Expand brace alternation `{a,b,c}` cleanly (preserving empty alternatives like `foo{,.bak}`),
 * capped to MAX_BRACE_EXPANSIONS to prevent combinatorial blowup.
 */
function expandBraces(pattern) {
  const norm = normalizeRel(pattern);
  if (norm.length > MAX_PATTERN_LEN) {
    throw new Error(`Glob pattern exceeds ${MAX_PATTERN_LEN} chars`);
  }
  let queue = [norm];
  while (true) {
    let changed = false;
    const next = [];
    for (const item of queue) {
      let searchFrom = 0;
      let expanded = false;
      while (searchFrom < item.length) {
        const open = item.indexOf('{', searchFrom);
        if (open === -1) break;
        let close = -1;
        let depth = 0;
        for (let i = open; i < item.length; i++) {
          if (item[i] === '{') depth++;
          else if (item[i] === '}') {
            depth--;
            if (depth === 0) { close = i; break; }
          }
        }
        if (close === -1) break;
        const body = item.slice(open + 1, close);
        // Check for a top-level comma inside this `{...}` span
        const alts = [];
        let cur = '';
        let nested = 0;
        let hasTopComma = false;
        for (let i = 0; i < body.length; i++) {
          const ch = body[i];
          if (ch === '{') { nested++; cur += ch; }
          else if (ch === '}') { nested--; cur += ch; }
          else if (ch === ',' && nested === 0) { hasTopComma = true; alts.push(cur); cur = ''; }
          else { cur += ch; }
        }
        if (!hasTopComma) {
          searchFrom = close + 1;
          continue;
        }
        alts.push(cur);
        const prefix = item.slice(0, open);
        const suffix = item.slice(close + 1);
        for (const a of alts) {
          if (next.length >= MAX_BRACE_EXPANSIONS) {
            throw new Error(`Glob brace expansion exceeds ${MAX_BRACE_EXPANSIONS} variants`);
          }
          next.push(prefix + a.trim() + suffix);
        }
        changed = true;
        expanded = true;
        break;
      }
      if (!expanded) next.push(item);
    }
    queue = next;
    if (!changed) break;
  }
  return queue;
}

// Linear-time O(N*M) wildcard matcher for a single brace-free glob variant against a normalized path.
// Supports globstar-dir (`**` + `/`), globstar (`**`), single-segment star (`*`), and `?`.
// 100% immune to ReDoS regardless of repeated wildcards.
function matchSingleGlob(rawPat, rawStr) {
  const pat = rawPat.toLowerCase().replace(/\*{3,}/g, '**').replace(/(?:\*\*\/){2,}/g, '**/');
  const str = rawStr.toLowerCase();
  const pLen = pat.length;
  const sLen = str.length;

  // Tokenize pattern into atomic matchers so DP is strictly O(tokens * sLen)
  const tokens = [];
  for (let i = 0; i < pLen; i++) {
    if (pat[i] === '*') {
      if (pat[i + 1] === '*') {
        if (pat[i + 2] === '/' && (i === 0 || pat[i - 1] === '/')) {
          tokens.push({ type: 'globstar_dir' });
          i += 2;
        } else {
          tokens.push({ type: 'globstar' });
          i += 1;
        }
      } else {
        tokens.push({ type: 'star' });
      }
    } else if (pat[i] === '?') {
      tokens.push({ type: 'qmark' });
    } else {
      tokens.push({ type: 'lit', ch: pat[i] });
    }
  }

  let prev = new Uint8Array(sLen + 1);
  prev[0] = 1;

  for (const tok of tokens) {
    const curr = new Uint8Array(sLen + 1);
    if (tok.type === 'globstar') {
      let seen = 0;
      for (let j = 0; j <= sLen; j++) {
        if (prev[j]) seen = 1;
        curr[j] = seen;
      }
    } else if (tok.type === 'globstar_dir') {
      // Matches zero chars OR any prefix ending with `/`
      let anyReachable = 0;
      for (let j = 0; j <= sLen; j++) {
        if (prev[j]) {
          curr[j] = 1;
          anyReachable = 1;
        }
        if (anyReachable && j > 0 && str[j - 1] === '/') {
          curr[j] = 1;
        }
      }
    } else if (tok.type === 'star') {
      let active = 0;
      for (let j = 0; j <= sLen; j++) {
        if (prev[j]) active = 1;
        if (active) curr[j] = 1;
        if (j < sLen && str[j] === '/') active = 0;
      }
    } else if (tok.type === 'qmark') {
      for (let j = 0; j < sLen; j++) {
        if (prev[j] && str[j] !== '/') curr[j + 1] = 1;
      }
    } else {
      for (let j = 0; j < sLen; j++) {
        if (prev[j] && str[j] === tok.ch) curr[j + 1] = 1;
      }
    }
    prev = curr;
  }
  return prev[sLen] === 1;
}

function compileGlobMatcher(glob) {
  const variants = expandBraces(glob);
  return {
    variants,
    test(input) {
      const norm = normalizeRel(input);
      return variants.some((v) => matchSingleGlob(v, norm));
    },
  };
}

function isCatchAllExclusion(pattern, matcher) {
  const m = matcher || compileGlobMatcher(pattern);
  for (const v of m.variants) {
    const collapsed = normalizeRel(v).replace(/\*{3,}/g, '**').replace(/(?:\*\*\/){2,}/g, '**/');
    if (CATCH_ALL_PATTERNS.has(collapsed) || /^[*?./]+$/.test(collapsed)) return true;
  }
  return CATCH_ALL_PROBES.every((probe) => m.test(probe));
}

/**
 * Bounded regex converter kept for backwards-compatible callers; delegates actual matching
 * safely via linear-time `compileGlobMatcher` when used internally.
 */
function globToRegExp(glob) {
  const matcher = compileGlobMatcher(glob);
  return {
    test: (input) => matcher.test(input),
    source: normalizeRel(glob),
  };
}

function assertSafeContainedPath(rootDir, relPath) {
  if (typeof relPath !== 'string' || !relPath.trim() || path.isAbsolute(relPath) || relPath.includes('\0')) {
    return { ok: false, reason: `invalid relative path "${relPath}"` };
  }
  const rawNorm = String(relPath).replace(/\\/g, '/');
  const segs = rawNorm.split('/').filter(Boolean);
  if (segs.length === 0 || segs.every((s) => s === '.')) {
    return { ok: false, reason: `root/empty relative path not allowed: "${relPath}"` };
  }
  if (segs.some((s) => s === '..' || FORBIDDEN_KEYS.has(s))) {
    return { ok: false, reason: `path traversal or forbidden segment in "${relPath}"` };
  }

  const rootReal = fs.realpathSync(rootDir);
  const full = path.resolve(rootReal, relPath);
  if (full === rootReal || !full.startsWith(rootReal + path.sep)) {
    return { ok: false, reason: `path escapes or equals repository root: "${relPath}"` };
  }

  // Use lstatSync FIRST so broken symlinks are distinguished from missing files
  let lst;
  try {
    lst = fs.lstatSync(full);
  } catch {
    return { ok: false, reason: `missing on disk: "${relPath}"` };
  }

  let real;
  try {
    real = fs.realpathSync(full);
  } catch (e) {
    return { ok: false, reason: `${lst.isSymbolicLink() ? 'broken symlink' : 'unreadable path'}: "${relPath}" (${e.code || e.message})` };
  }

  if (real === rootReal || !real.startsWith(rootReal + path.sep)) {
    return { ok: false, reason: `symlink escapes repository root: "${relPath}"` };
  }
  const sensHit = isSensitivePath(real, rootReal);
  if (sensHit) {
    return { ok: false, reason: `sensitive path blocked in manifest: "${relPath}" (${sensHit})` };
  }
  return { ok: true, full, real };
}

/**
 * Stream-safe, size-capped, TOCTOU-resistant line counter (counts `0x0a` directly on Buffer,
 * matching `wc -l` semantics without allocating a split-string array).
 */
function countFileLines(filePath, opts = {}) {
  const flags = fs.constants.O_RDONLY | (opts.noFollow && fs.constants.O_NOFOLLOW ? fs.constants.O_NOFOLLOW : 0);
  let fd;
  try {
    fd = fs.openSync(filePath, flags);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return { ok: false, lines: 0, size: 0, reason: 'not a regular file' };
    if (st.size === 0) return { ok: true, lines: 0, size: 0 };
    if (st.size > MAX_FILE_BYTES) {
      return { ok: false, lines: 0, size: st.size, reason: `exceeds ${MAX_FILE_BYTES} byte safety cap` };
    }
    const buf = Buffer.allocUnsafe(st.size);
    let offset = 0;
    while (offset < st.size) {
      const n = fs.readSync(fd, buf, offset, st.size - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    const slice = offset === st.size ? buf : buf.subarray(0, offset);
    if (slice.length === 0) return { ok: true, lines: 0, size: 0 };
    let nl = 0;
    for (let i = 0; i < slice.length; i++) {
      if (slice[i] === 0x0a) nl++;
    }
    const lines = slice[slice.length - 1] === 0x0a ? nl : nl + 1;
    return { ok: true, lines, size: slice.length };
  } catch (e) {
    return { ok: false, lines: 0, size: 0, reason: e.code || e.message };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

/**
 * Extract Section A (KEEP) repositories from docs/CHERRY_PICK_MATRIX.md.
 */
function parseKeepReposFromMatrix(rootDir = ROOT) {
  const matrixPath = path.join(rootDir, 'docs', 'CHERRY_PICK_MATRIX.md');
  if (!fs.existsSync(matrixPath)) {
    return { ok: false, error: 'Missing docs/CHERRY_PICK_MATRIX.md', repos: [], duplicates: [] };
  }
  const lines = fs.readFileSync(matrixPath, 'utf8').split(/\r?\n/);
  let inSectionA = false;
  const repos = [];
  const seenKeys = new Set();
  const duplicates = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^##\s+A\./i.test(line)) { inSectionA = true; continue; }
    if (inSectionA && /^##\s+/.test(line)) { inSectionA = false; continue; }
    if (!inSectionA || !line.startsWith('|')) continue;

    const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.length < 3) continue;
    const id = Number(cells[0]);
    if (!Number.isInteger(id) || id <= 0) continue;

    const repoCell = cells[1];
    const urlMatch = repoCell.match(/https?:\/\/[^\s)>"'`\]]+/i);
    const labelMatch = repoCell.match(/`([^`]+)`/);
    const url = urlMatch ? urlMatch[0] : '';
    let repo = labelMatch ? labelMatch[1] : repoCell.replace(/\[|\]|\([^)]*\)/g, '').trim();
    let canonicalKey = repo.toLowerCase();
    if (url) {
      try {
        const u = new URL(url);
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        const segs = u.pathname.split('/').filter(Boolean);
        if (host === 'gitlab.com') {
          const dashIdx = segs.indexOf('-');
          const repoSegs = (dashIdx >= 0 ? segs.slice(0, dashIdx) : segs).slice(0, 6);
          if (repoSegs.length >= 2) {
            repoSegs[repoSegs.length - 1] = repoSegs[repoSegs.length - 1].replace(/\.git$/i, '');
            repo = repoSegs.join('/');
            canonicalKey = `${host}/${repo}`.toLowerCase();
          }
        } else if (segs.length >= 2) {
          const rName = segs[1].replace(/\.git$/i, '');
          repo = `${segs[0]}/${rName}`;
          canonicalKey = `${host}/${repo}`.toLowerCase();
        }
      } catch {}
    }
    if (seenKeys.has(canonicalKey)) {
      duplicates.push(`DUPLICATE_MATRIX_KEEP_REPO: #${id} ${repo} (${canonicalKey})`);
    } else {
      seenKeys.add(canonicalKey);
    }
    repos.push({ id, repo, sourceUrl: url || repo, canonicalKey });
  }
  return { ok: true, repos, duplicates };
}

function loadManifest(rootDir = ROOT) {
  const manifestPath = path.join(rootDir, 'docs', 'ABSORB_MANIFEST.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, error: 'Missing docs/ABSORB_MANIFEST.json', data: null };
  }
  try {
    const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.repos)) {
      return { ok: false, error: 'docs/ABSORB_MANIFEST.json must contain a "repos" array', data: null };
    }
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: `Invalid JSON in docs/ABSORB_MANIFEST.json: ${e.message}`, data: null };
  }
}

/**
 * Scan top-level SKILL.md entrypoints and direct workflow/skill reference wrappers
 * for `"Call the Skill tool with \"<name>\""` pointing to a nonexistent skill/reference.
 */
function scanDanglingThinWrappers(rootDir = ROOT) {
  const errors = [];
  const validSkills = new Set();
  const scanTargets = [];

  for (const base of ['workflows', 'skills']) {
    const abs = path.join(rootDir, base);
    if (!fs.existsSync(abs)) continue;
    (function walk(dir, depth) {
      if (depth > MAX_WALK_DEPTH) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (ALWAYS_IGNORED_NAMES.has(e.name) || e.isSymbolicLink()) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (fs.existsSync(path.join(p, 'SKILL.md'))) {
            validSkills.add(e.name.toLowerCase());
            validSkills.add(e.name.toLowerCase().replace(/^harness-/, 'harness:'));
          }
          walk(p, depth + 1);
        } else if (e.isFile() && e.name.endsWith('.md')) {
          const rel = normalizeRel(path.relative(rootDir, p));
          if (/^(?:workflows\/[^/]+\/references\/[^/]+\.md|skills\/(?:core|domains)\/[^/]+\/references\/[^/]+\.md)$/.test(rel)) {
            validSkills.add(e.name.replace(/\.md$/i, '').toLowerCase());
            scanTargets.push({ file: p, rel, isTopEntry: false });
          } else if (/^(?:workflows\/[^/]+\/SKILL\.md|skills\/(?:core|domains)\/[^/]+\/SKILL\.md)$/.test(rel)) {
            scanTargets.push({ file: p, rel, isTopEntry: true });
          }
        }
      }
    })(abs, 0);
  }

  const wrapperRe = /Call the `?(?:Skill|skill)`? tool with ["'`]([a-zA-Z0-9:_-]+)["'`]/g;
  for (const { file, rel, isTopEntry } of scanTargets) {
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split(/\r?\n/).length;
    if (!isTopEntry && lines > 25) continue;
    for (const m of raw.matchAll(wrapperRe)) {
      const target = m[1].toLowerCase();
      const targetDash = target.replace(/^harness:/, 'harness-');
      if (
        !validSkills.has(target) &&
        !validSkills.has(targetDash) &&
        ![...validSkills].some((s) => s.endsWith(`-${targetDash}`))
      ) {
        errors.push(`DANGLING_THIN_WRAPPER: ${rel} delegates to missing skill "${m[1]}"`);
      }
    }
  }
  return errors;
}

/**
 * Mode 1 (Offline): Validate complete parity between docs/CHERRY_PICK_MATRIX.md (Section A KEEP),
 * docs/ABSORB_MANIFEST.json (targets, requiredFiles, minLines, excludedPatterns, upstreamMap),
 * and actual verbatim files on disk.
 */
function auditAbsorbManifest(rootDir = ROOT) {
  const errors = [];
  const warnings = [];
  const matrixRes = parseKeepReposFromMatrix(rootDir);
  if (!matrixRes.ok) {
    return { ok: false, mode: 'manifest', repoCount: 0, matrixKeepCount: 0, checkedFiles: 0, errors: [matrixRes.error], warnings };
  }
  if (matrixRes.duplicates.length > 0) {
    errors.push(...matrixRes.duplicates);
  }

  const manifestRes = loadManifest(rootDir);
  if (!manifestRes.ok) {
    return { ok: false, mode: 'manifest', repoCount: 0, matrixKeepCount: matrixRes.repos.length, checkedFiles: 0, errors: [manifestRes.error], warnings };
  }

  const manifest = manifestRes.data;
  const byKey = new Map();
  const seenIds = new Set();
  let checkedFiles = 0;

  for (const entry of manifest.repos) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push('Manifest contains non-object repo entry');
      continue;
    }
    const label = entry.repo || `#${entry.id}`;
    if (!Number.isInteger(entry.id) || entry.id <= 0) {
      errors.push(`Manifest entry "${label}" has invalid integer id`);
    } else if (seenIds.has(entry.id)) {
      errors.push(`Duplicate manifest repo id: ${entry.id} (${label})`);
    } else {
      seenIds.add(entry.id);
    }

    const key = String(entry.canonicalKey || entry.repo || '').toLowerCase().trim();
    if (!key) {
      errors.push(`Manifest entry #${entry.id} missing canonicalKey`);
      continue;
    }
    if (byKey.has(key)) {
      errors.push(`Duplicate manifest canonicalKey: "${key}"`);
      continue;
    }
    byKey.set(key, entry);

    if (entry.archiveStatus !== undefined) {
      const VALID_ARCHIVE_STATUSES = new Set(['active', 'detached-harvested']);
      if (typeof entry.archiveStatus !== 'string' || !VALID_ARCHIVE_STATUSES.has(entry.archiveStatus)) {
        errors.push(`[${label}] invalid archiveStatus "${entry.archiveStatus}" (allowed: active, detached-harvested)`);
      } else if (entry.archiveStatus === 'detached-harvested') {
        if (typeof entry.archiveNote !== 'string' || entry.archiveNote.trim().length < 12) {
          errors.push(`[${label}] archiveStatus="detached-harvested" requires archiveNote (>= 12 chars)`);
        }
      }
    }

    const resolvedTargets = [];
    if (!Array.isArray(entry.localTargets) || entry.localTargets.length === 0) {
      errors.push(`[${label}] localTargets must be a non-empty array`);
    } else {
      for (const tgt of entry.localTargets) {
        const chk = assertSafeContainedPath(rootDir, tgt);
        if (!chk.ok) errors.push(`[${label}] localTarget invalid: ${chk.reason}`);
        else resolvedTargets.push(chk.real);
      }
    }

    if (!Array.isArray(entry.requiredFiles) || entry.requiredFiles.length === 0) {
      errors.push(`[${label}] requiredFiles must be a non-empty array`);
    } else {
      for (const rf of entry.requiredFiles) {
        if (!rf || typeof rf.path !== 'string') {
          errors.push(`[${label}] malformed requiredFiles entry`);
          continue;
        }
        checkedFiles++;
        const chk = assertSafeContainedPath(rootDir, rf.path);
        if (!chk.ok) {
          errors.push(`[${label}] requiredFile missing: ${chk.reason}`);
          continue;
        }
        const counted = countFileLines(chk.real);
        if (!counted.ok) {
          errors.push(`[${label}] requiredFile unreadable (${counted.reason}): ${rf.path}`);
          continue;
        }
        if (counted.size === 0) {
          errors.push(`[${label}] requiredFile is empty (0 bytes): ${rf.path}`);
          continue;
        }
        if (rf.minLines !== undefined) {
          if (!Number.isInteger(rf.minLines) || rf.minLines <= 0) {
            errors.push(`[${label}] requiredFile ${rf.path} has invalid minLines (${rf.minLines}; must be positive integer)`);
          } else if (counted.lines < rf.minLines) {
            errors.push(`[${label}] TRUNCATED file ${rf.path}: ${counted.lines} lines < required minLines ${rf.minLines}`);
          }
        }
      }
    }

    // Validate upstreamMap entries strictly (target exists, regular file, resides within localTargets)
    if (entry.upstreamMap !== undefined) {
      if (!entry.upstreamMap || typeof entry.upstreamMap !== 'object' || Array.isArray(entry.upstreamMap)) {
        errors.push(`[${label}] upstreamMap must be a plain object`);
      } else {
        for (const [upKey, localVal] of Object.entries(entry.upstreamMap)) {
          if (!upKey || FORBIDDEN_KEYS.has(upKey) || upKey.includes('..') || path.isAbsolute(upKey)) {
            errors.push(`[${label}] invalid upstreamMap key "${upKey}"`);
            continue;
          }
          const chk = assertSafeContainedPath(rootDir, localVal);
          if (!chk.ok) {
            errors.push(`[${label}] broken upstreamMap target for "${upKey}": ${chk.reason}`);
            continue;
          }
          let st;
          try { st = fs.statSync(chk.real); } catch { st = null; }
          if (!st || !st.isFile()) {
            errors.push(`[${label}] upstreamMap target for "${upKey}" is not a regular file: ${localVal}`);
            continue;
          }
          const insideTarget = resolvedTargets.some((tReal) => chk.real === tReal || chk.real.startsWith(tReal + path.sep));
          if (!insideTarget) {
            errors.push(`[${label}] upstreamMap target "${localVal}" is outside declared localTargets`);
          }
        }
      }
    }

    if (entry.excludedPatterns !== undefined) {
      if (!Array.isArray(entry.excludedPatterns)) {
        errors.push(`[${label}] excludedPatterns must be an array`);
      } else {
        for (const ex of entry.excludedPatterns) {
          if (!ex || typeof ex.pattern !== 'string' || !ex.pattern.trim()) {
            errors.push(`[${label}] excludedPatterns item missing pattern`);
            continue;
          }
          let matcher;
          try {
            matcher = compileGlobMatcher(ex.pattern);
          } catch (e) {
            errors.push(`[${label}] invalid exclusion pattern "${ex.pattern}": ${e.message}`);
            continue;
          }
          if (isCatchAllExclusion(ex.pattern, matcher)) {
            errors.push(`[${label}] forbidden catch-all exclusion pattern "${ex.pattern}"`);
            continue;
          }
          if (typeof ex.reason !== 'string' || ex.reason.trim().length < 8) {
            errors.push(`[${label}] excludedPatterns "${ex.pattern}" missing rationale (reason >= 8 chars)`);
          }
        }
      }
    }

    if (entry.includePatterns !== undefined) {
      if (!Array.isArray(entry.includePatterns)) {
        errors.push(`[${label}] includePatterns must be an array`);
      } else {
        for (const pat of entry.includePatterns) {
          if (typeof pat !== 'string' || !pat.trim()) {
            errors.push(`[${label}] includePatterns item must be a non-empty string`);
            continue;
          }
          try {
            compileGlobMatcher(pat);
          } catch (e) {
            errors.push(`[${label}] invalid includePattern "${pat}": ${e.message}`);
          }
        }
      }
    }
  }

  // Bidirectional parity check: CHERRY_PICK_MATRIX Section A <-> ABSORB_MANIFEST.json (including ID alignment)
  const matrixKeys = new Set();
  for (const mr of matrixRes.repos) {
    matrixKeys.add(mr.canonicalKey);
    const hit = byKey.get(mr.canonicalKey);
    if (!hit) {
      errors.push(`UNTRACKED_KEEP_REPO: #${mr.id} ${mr.repo} (${mr.canonicalKey}) is in docs/CHERRY_PICK_MATRIX.md Section A but missing from docs/ABSORB_MANIFEST.json`);
    } else if (hit.id !== mr.id) {
      errors.push(`MATRIX_ID_DRIFT: ${mr.repo} has id #${mr.id} in CHERRY_PICK_MATRIX.md vs #${hit.id} in ABSORB_MANIFEST.json`);
    }
  }
  for (const [k, entry] of byKey.entries()) {
    if (!matrixKeys.has(k)) {
      errors.push(`STALE_MANIFEST_REPO: ${entry.repo} (${k}) is in docs/ABSORB_MANIFEST.json but not in docs/CHERRY_PICK_MATRIX.md Section A`);
    }
  }

  errors.push(...scanDanglingThinWrappers(rootDir));

  return {
    ok: errors.length === 0,
    mode: 'manifest',
    repoCount: manifest.repos.length,
    matrixKeepCount: matrixRes.repos.length,
    checkedFiles,
    errors,
    warnings,
  };
}

function walkReusableFiles(baseDir, opts = {}) {
  const rootReal = fs.realpathSync(baseDir);
  const files = [];
  const visitedDirs = new Set([rootReal]);
  let visitedEntries = 0;
  let truncated = false;
  let truncatedReason = '';
  const extraMatchers = Array.isArray(opts.includeMatchers) ? opts.includeMatchers : [];
  const forcedPaths = opts.forcedPaths instanceof Set ? opts.forcedPaths : new Set();

  (function walk(dir, relPrefix, depth) {
    if (truncated) return;
    if (depth > MAX_WALK_DEPTH) {
      truncated = true;
      truncatedReason = `walk depth exceeded ${MAX_WALK_DEPTH}`;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const e of entries) {
      visitedEntries++;
      if (visitedEntries > MAX_VISITED_ENTRIES) {
        truncated = true;
        truncatedReason = `visited entries exceeded ${MAX_VISITED_ENTRIES}`;
        return;
      }
      if (files.length >= MAX_WALK_FILES) {
        truncated = true;
        truncatedReason = `matched files exceeded ${MAX_WALK_FILES}`;
        return;
      }
      if (ALWAYS_IGNORED_NAMES.has(e.name)) continue;
      if (opts.skipSymlinks && e.isSymbolicLink()) continue;

      const full = path.join(dir, e.name);
      const rel = relPrefix ? `${relPrefix}/${e.name}` : e.name;

      let real;
      let st;
      try {
        real = fs.realpathSync(full);
        if (real !== rootReal && !real.startsWith(rootReal + path.sep)) continue;
        // Trust-boundary check on EVERY child dir/file BEFORE recursing or reading
        if (isSensitivePath(real, rootReal)) continue;
        st = fs.statSync(real);
      } catch {
        continue;
      }

      if (st.isDirectory()) {
        if (visitedDirs.has(real)) continue;
        visitedDirs.add(real);
        walk(real, rel, depth + 1);
      } else if (st.isFile()) {
        if (ALWAYS_IGNORED_FILE_RE.test(e.name)) continue;
        if (opts.onlyReusable) {
          const relLower = rel.toLowerCase();
          const isForced = forcedPaths.has(relLower);
          const extOk = REUSABLE_EXT_RE.test(e.name) || e.name === 'task-start' || e.name === 'task-done';
          const pathOk = REUSABLE_PATH_RE.test(rel) || extraMatchers.some((m) => m.test(rel));
          if (!isForced && (!extOk || !pathOk)) continue;
        }
        files.push({ rel, full: real, size: st.size, lines: null });
      }
    }
  })(rootReal, '', 0);

  return { files, truncated, truncatedReason };
}

function getLazyLines(fileInfo, noFollow = false) {
  if (fileInfo.lines !== null) return fileInfo.lines;
  const res = countFileLines(fileInfo.full, { noFollow });
  fileInfo.lines = res.ok ? res.lines : 0;
  fileInfo.lineReadError = res.ok ? '' : res.reason;
  return fileInfo.lines;
}

function indexLocalTargets(rootDir, localTargets) {
  const byRelSuffix = new Map();
  const byBasename = new Map();
  const rootReal = fs.realpathSync(rootDir);

  const addFile = (absPath, isSingleFileTarget = false) => {
    const rel = normalizeRel(path.relative(rootReal, absPath));
    const lowerRel = rel.toLowerCase();
    if (byRelSuffix.has(lowerRel)) return;
    const info = { rel, full: absPath, lines: null, isSingleFileTarget };
    byRelSuffix.set(lowerRel, info);
    const base = path.basename(lowerRel);
    if (!byBasename.has(base)) byBasename.set(base, []);
    byBasename.get(base).push(info);
  };

  for (const tgt of localTargets) {
    const chk = assertSafeContainedPath(rootDir, tgt);
    if (!chk.ok) continue;
    let st;
    try { st = fs.statSync(chk.real); } catch { continue; }
    if (st.isFile()) {
      addFile(chk.real, true);
    } else if (st.isDirectory()) {
      const walked = walkReusableFiles(chk.real, { onlyReusable: false, skipSymlinks: true });
      for (const f of walked.files) addFile(f.full, false);
    }
  }
  return { byRelSuffix, byBasename };
}

function trailingSegmentScore(upParts, localParts) {
  let score = 0;
  while (
    score < upParts.length &&
    score < localParts.length &&
    upParts[upParts.length - 1 - score] === localParts[localParts.length - 1 - score]
  ) {
    score++;
  }
  return score;
}

function findLocalMatchPass(upRel, localIndex, upstreamMapNormalized, claimed, pass) {
  const normUp = normalizeRel(upRel);
  const lowerUp = normUp.toLowerCase();
  const upParts = lowerUp.split('/');
  const base = upParts[upParts.length - 1];
  const parent = upParts.length >= 2 ? upParts[upParts.length - 2] : '';
  const isAvailable = (c) => !claimed.has(c.rel.toLowerCase());

  // Pass 1: Explicit upstreamMap override (always authoritative)
  if (pass === 1) {
    if (upstreamMapNormalized.has(lowerUp)) {
      const mapped = upstreamMapNormalized.get(lowerUp);
      if (localIndex.byRelSuffix.has(mapped)) {
        return { hit: localIndex.byRelSuffix.get(mapped), viaMap: true };
      }
    }
    return null;
  }

  // Pass 2: High-specificity matches (nested SKILL.md parent/flattened match, or basename with parent+ segment match score >= 2)
  if (pass === 2) {
    if (base === 'skill.md' && parent) {
      const skillCands = (localIndex.byBasename.get('skill.md') || []).filter(isAvailable);
      const exactParent = skillCands.find((c) => {
        const p = c.rel.toLowerCase().split('/');
        const cParent = p.length >= 2 ? p[p.length - 2] : '';
        return cParent === parent || cParent.endsWith(`-${parent}`) || cParent.endsWith(`_${parent}`);
      });
      if (exactParent) return { hit: exactParent, viaMap: false };

      const flatCandidates = (localIndex.byBasename.get(`${parent}.md`) || []).filter(isAvailable);
      if (flatCandidates.length > 0) return { hit: flatCandidates[0], viaMap: false };
      for (const [bName, list] of localIndex.byBasename.entries()) {
        if (bName.endsWith(`-${parent}.md`) || bName === `${parent}.md`) {
          const avail = list.find(isAvailable);
          if (avail) return { hit: avail, viaMap: false };
        }
      }
      return null;
    }

    if (base !== 'skill.md') {
      const candidates = (localIndex.byBasename.get(base) || []).filter(isAvailable);
      let best = null;
      let bestScore = -1;
      for (const c of candidates) {
        const score = trailingSegmentScore(upParts, c.rel.toLowerCase().split('/'));
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (best && bestScore >= 2) {
        return { hit: best, viaMap: false };
      }
    }
    return null;
  }

  // Pass 3: Lower-specificity fallbacks (root SKILL.md shallowest unclaimed, score===1 non-generic basename, or -<base> prefix)
  if (pass === 3) {
    if (base === 'skill.md' && !parent) {
      const skillCands = (localIndex.byBasename.get('skill.md') || []).filter(isAvailable);
      if (skillCands.length > 0) {
        skillCands.sort((a, b) => a.rel.split('/').length - b.rel.split('/').length || a.rel.localeCompare(b.rel));
        return { hit: skillCands[0], viaMap: false };
      }
      return null;
    }

    if (base !== 'skill.md') {
      const candidates = (localIndex.byBasename.get(base) || []).filter(isAvailable);
      const isGeneric = GENERIC_BASENAMES.has(base);
      if (candidates.length > 0 && (!isGeneric || upParts.length === 1 || candidates.some((c) => c.isSingleFileTarget))) {
        const chosen = isGeneric && upParts.length > 1
          ? candidates.find((c) => c.isSingleFileTarget)
          : candidates[0];
        if (chosen) return { hit: chosen, viaMap: false };
      }
      if (!isGeneric) {
        for (const [bName, list] of localIndex.byBasename.entries()) {
          if (bName.endsWith(`-${base}`)) {
            const avail = list.find(isAvailable);
            if (avail) return { hit: avail, viaMap: false };
          }
        }
      }
    }
  }
  return null;
}

function isDangerousUpstreamRoot(realDir) {
  const parsedRoot = path.parse(realDir).root;
  if (realDir === parsedRoot) return 'filesystem root is not allowed as --upstream';
  const homeReal = fs.existsSync(os.homedir()) ? fs.realpathSync(os.homedir()) : path.resolve(os.homedir());
  if (realDir === homeReal) return 'home directory is not allowed as --upstream';
  if (homeReal.startsWith(realDir + path.sep)) return 'ancestor of home directory is not allowed as --upstream';
  return '';
}

/**
 * Mode 2 (Live Upstream Diff): Walk a cloned upstream repo (including hidden .claude/.agents/.omp/.codex)
 * and assert every eligible reusable file is absorbed verbatim (line ratio >= 0.75) or explicitly excluded.
 */
function auditUpstreamRepo(upstreamDir, repoSlug, rootDir = ROOT, opts = {}) {
  if (typeof upstreamDir !== 'string' || !upstreamDir.trim() || upstreamDir.includes('\0')) {
    return { ok: false, mode: 'upstream', errors: ['--upstream <dir> is required'] };
  }
  if (typeof repoSlug !== 'string' || !repoSlug.trim()) {
    return { ok: false, mode: 'upstream', errors: ['--repo <owner/name> is required with --upstream'] };
  }
  const expanded = expandHome(upstreamDir.trim());
  const sensRaw = isSensitivePath(expanded);
  if (sensRaw) {
    return { ok: false, mode: 'upstream', errors: [`Blocked sensitive path in --upstream: ${sensRaw}`] };
  }

  const absUpstream = path.resolve(expanded);
  let realUpstream;
  try {
    realUpstream = fs.realpathSync(absUpstream);
    if (!fs.statSync(realUpstream).isDirectory()) {
      return { ok: false, mode: 'upstream', errors: ['Upstream path is not a directory'] };
    }
  } catch {
    const manifestLookup = loadManifest(rootDir);
    if (manifestLookup.ok) {
      const slugNorm = repoSlug.trim().toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/+$/, '').replace(/\.git$/, '');
      const archived = manifestLookup.data.repos.find((r) => {
        const k = String(r.canonicalKey || '').toLowerCase();
        const n = String(r.repo || '').toLowerCase();
        return r.archiveStatus === 'detached-harvested' && (k === slugNorm || n === slugNorm);
      });
      if (archived) {
        return {
          ok: false,
          mode: 'upstream',
          repo: repoSlug,
          archivedSource: true,
          errors: [
            `ARCHIVED_LOCAL_SOURCE: "${archived.repo}" is marked detached-harvested (${archived.archiveNote || 'retired local source'}) and upstream path does not exist on disk. Offline \`harness absorb-audit\` verifies its standalone verbatim files inside harness-kit.`,
          ],
        };
      }
    }
    return { ok: false, mode: 'upstream', errors: [opts.redactPaths ? 'Upstream directory not found' : `Upstream directory not found: ${absUpstream}`] };
  }

  const sensReal = isSensitivePath(realUpstream);
  if (sensReal) {
    return { ok: false, mode: 'upstream', errors: [`Blocked sensitive path in --upstream: ${sensReal}`] };
  }
  const dangerRoot = isDangerousUpstreamRoot(realUpstream);
  if (dangerRoot) {
    return { ok: false, mode: 'upstream', errors: [`Blocked unsafe --upstream directory: ${dangerRoot}`] };
  }

  const manifestRes = loadManifest(rootDir);
  if (!manifestRes.ok) {
    return { ok: false, mode: 'upstream', errors: [manifestRes.error] };
  }

  const slugNorm = repoSlug.trim().toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/+$/, '').replace(/\.git$/, '');
  const matches = manifestRes.data.repos.filter((r) => {
    const k = String(r.canonicalKey || '').toLowerCase();
    const n = String(r.repo || '').toLowerCase();
    if (k === slugNorm || n === slugNorm) return true;
    return slugNorm.includes('/') && k.endsWith('/' + slugNorm);
  });

  if (matches.length === 0) {
    return {
      ok: false,
      mode: 'upstream',
      repo: repoSlug,
      errors: [`Repo "${repoSlug}" is not registered in docs/ABSORB_MANIFEST.json — add its manifest record before finishing /harness:absorb`],
    };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      mode: 'upstream',
      repo: repoSlug,
      errors: [`AMBIGUOUS_REPO_SLUG: "${repoSlug}" matches multiple manifest entries (${matches.map((m) => m.repo).join(', ')})`],
    };
  }
  const entry = matches[0];

  const patternErrors = [];
  const excludeMatchers = [];
  for (const e of (entry.excludedPatterns || [])) {
    if (!e || typeof e.pattern !== 'string' || !e.pattern.trim()) {
      patternErrors.push(`INVALID_EXCLUSION_PATTERN: empty exclusion pattern in ${entry.repo}`);
      continue;
    }
    try {
      const m = compileGlobMatcher(e.pattern);
      if (isCatchAllExclusion(e.pattern, m)) {
        patternErrors.push(`FORBIDDEN_CATCH_ALL_EXCLUSION: "${e.pattern}" in ${entry.repo}`);
        continue;
      }
      excludeMatchers.push(m);
    } catch (err) {
      patternErrors.push(`INVALID_EXCLUSION_PATTERN: "${e.pattern}" (${err.message})`);
    }
  }
  const includeMatchers = [];
  for (const p of (entry.includePatterns || [])) {
    if (typeof p !== 'string' || !p.trim()) {
      patternErrors.push(`INVALID_INCLUDE_PATTERN: empty includePattern in ${entry.repo}`);
      continue;
    }
    try {
      includeMatchers.push(compileGlobMatcher(p));
    } catch (err) {
      patternErrors.push(`INVALID_INCLUDE_PATTERN: "${p}" (${err.message})`);
    }
  }

  const upstreamMapNormalized = new Map();
  const forcedPaths = new Set();
  if (entry.upstreamMap && typeof entry.upstreamMap === 'object' && !Array.isArray(entry.upstreamMap)) {
    for (const [k, v] of Object.entries(entry.upstreamMap)) {
      if (typeof v === 'string') {
        const nk = normalizeRel(k).toLowerCase();
        upstreamMapNormalized.set(nk, normalizeRel(v).toLowerCase());
        forcedPaths.add(nk);
      }
    }
  }

  const walked = walkReusableFiles(realUpstream, {
    onlyReusable: true,
    skipSymlinks: true,
    includeMatchers,
    forcedPaths,
  });
  const upstreamFiles = walked.files;
  const localIndex = indexLocalTargets(rootDir, entry.localTargets || []);

  const missing = [];
  const truncated = [];
  const extraErrors = [...patternErrors];
  const claimed = new Set();
  let matched = 0;
  let excluded = 0;

  if (walked.truncated) {
    extraErrors.push(`WALK_TRUNCATED: upstream scan stopped early (${walked.truncatedReason})`);
  }
  if (upstreamFiles.length === 0) {
    extraErrors.push('EMPTY_UPSTREAM_SCAN: 0 eligible reusable files found in upstream directory');
  }

  // Filter exclusions and read upstream line counts first
  const activeFiles = [];
  for (const uf of upstreamFiles) {
    if (excludeMatchers.some((m) => m.test(uf.rel))) {
      excluded++;
      continue;
    }
    const upLines = getLazyLines(uf, true);
    if (uf.lineReadError) {
      extraErrors.push(`UNREADABLE_UPSTREAM_FILE: ${uf.rel} (${uf.lineReadError})`);
      continue;
    }
    activeFiles.push({ uf, upLines, localHit: null });
  }

  // Specificity-first 3-pass matching (prevents root SKILL.md or low-score basenames stealing exact parent matches)
  for (const pass of [1, 2, 3]) {
    for (const item of activeFiles) {
      if (item.localHit) continue;
      const matchRes = findLocalMatchPass(item.uf.rel, localIndex, upstreamMapNormalized, claimed, pass);
      if (matchRes && matchRes.hit) {
        item.localHit = matchRes.hit;
        claimed.add(matchRes.hit.rel.toLowerCase());
      }
    }
  }

  for (const { uf, upLines, localHit } of activeFiles) {
    if (!localHit) {
      missing.push({ upstreamPath: uf.rel, lines: upLines });
      continue;
    }
    const localLines = getLazyLines(localHit, false);
    if (localHit.lineReadError) {
      extraErrors.push(`UNREADABLE_LOCAL_FILE: ${localHit.rel} (${localHit.lineReadError})`);
      continue;
    }
    if (upLines > 0 && localLines === 0) {
      truncated.push({
        upstreamPath: uf.rel,
        upstreamLines: upLines,
        localPath: localHit.rel,
        localLines: 0,
      });
      continue;
    }
    if (upLines >= MIN_TRUNCATION_LINE_FLOOR && localLines < Math.floor(upLines * TRUNCATION_RATIO)) {
      truncated.push({
        upstreamPath: uf.rel,
        upstreamLines: upLines,
        localPath: localHit.rel,
        localLines,
      });
      continue;
    }
    matched++;
  }

  if (upstreamFiles.length > 0 && matched === 0 && missing.length === 0 && truncated.length === 0 && extraErrors.length === 0) {
    extraErrors.push(`ALL_UPSTREAM_EXCLUDED: all ${excluded} scanned upstream files were excluded (0 matched verbatim)`);
  }

  const allErrors = [
    ...extraErrors,
    ...missing.map((m) => `MISSING_UPSTREAM_FILE: ${m.upstreamPath} (${m.lines}L) not absorbed into ${entry.repo} targets`),
    ...truncated.map((t) => `TRUNCATED_UPSTREAM_FILE: ${t.upstreamPath} (${t.upstreamLines}L) -> ${t.localPath} (${t.localLines}L < ${Math.round(TRUNCATION_RATIO * 100)}%)`),
  ];

  const out = {
    ok: allErrors.length === 0,
    mode: 'upstream',
    repo: entry.repo,
    scannedReusable: upstreamFiles.length,
    matched,
    excluded,
    totalMissing: missing.length,
    totalTruncated: truncated.length,
    totalErrors: allErrors.length,
    missing: missing.slice(0, MAX_REPORT_ITEMS),
    truncated: truncated.slice(0, MAX_REPORT_ITEMS),
    errors: allErrors.slice(0, MAX_REPORT_ITEMS),
  };
  if (!opts.redactPaths) out.upstreamDir = realUpstream;
  return out;
}

const SAFE_GIT_REF_RE = /^(?:[0-9a-f]{7,40}|HEAD(?:~\d{1,3})?)$/i;

/**
 * Generate a transparent Before-vs-After Absorption Report + Grouped 7-Layer Inventory
 * + Optional Live Smoke Execution for any tracked KEEP repo (so nothing absorbed is a black box).
 */
function generateAbsorbReport(repoQuery, rootDir = ROOT, opts = {}) {
  const realRoot = fs.realpathSync(rootDir);
  const manifestRes = loadManifest(realRoot);
  if (!manifestRes.ok) return { ok: false, mode: 'report', errors: [manifestRes.error] };

  const q = String(repoQuery || '').trim().toLowerCase();
  const entry = manifestRes.data.repos.find((r) => {
    const k = String(r.canonicalKey || '').toLowerCase();
    const n = String(r.repo || '').toLowerCase();
    return n === q || k === q || k.endsWith('/' + q) || String(r.id) === q;
  });
  if (!entry) {
    return { ok: false, mode: 'report', errors: [`Repo "${repoQuery}" not found in docs/ABSORB_MANIFEST.json`] };
  }

  // 1. Group absorbed files by target layer/bucket (from upstreamMap when present, else localTargets walk)
  const bucketMap = new Map();
  const addFile = (relPath) => {
    const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = norm.split('/');
    const bucket = parts[0] === 'skills'
      ? parts.slice(0, 3).join('/')
      : parts[0] === 'workflows'
        ? parts.slice(0, 2).join('/')
        : parts.slice(0, 2).join('/');
    const refIdx = parts.indexOf('references');
    const itemLabel = refIdx >= 0 && parts[refIdx + 2]
      ? parts[refIdx + 2]
      : parts[parts.length - 1];
    if (!bucketMap.has(bucket)) bucketMap.set(bucket, { files: [], items: new Set() });
    const rec = bucketMap.get(bucket);
    rec.files.push(norm);
    rec.items.add(itemLabel);
  };

  const mapEntries = entry.upstreamMap && typeof entry.upstreamMap === 'object'
    ? Object.values(entry.upstreamMap)
    : [];
  if (mapEntries.length > 0) {
    for (const loc of mapEntries) addFile(loc);
  } else {
    for (const tgt of (entry.localTargets || [])) {
      const chk = assertSafeContainedPath(realRoot, tgt);
      if (!chk.ok) continue;
      const st = fs.statSync(chk.real);
      if (st.isFile()) {
        addFile(path.relative(realRoot, chk.real));
      } else if (st.isDirectory()) {
        const walked = collectFilesSafe(chk.real, { maxFiles: 2000, maxDepth: 8 });
        for (const f of walked.files) addFile(path.relative(realRoot, f.abs));
      }
    }
  }

  const layers = [...bucketMap.entries()]
    .sort((a, b) => b[1].files.length - a[1].files.length || a[0].localeCompare(b[0]))
    .map(([bucket, rec]) => ({
      bucket,
      fileCount: rec.files.length,
      items: [...rec.items].sort(),
    }));
  const totalAbsorbedFiles = layers.reduce((sum, l) => sum + l.fileCount, 0);

  // 2. Summarize exclusion categories
  const exclReasons = new Map();
  for (const ex of (entry.excludedPatterns || [])) {
    const reason = String(ex.reason || 'Excluded').trim();
    exclReasons.set(reason, (exclReasons.get(reason) || 0) + 1);
  }
  const excludedSummary = [...exclReasons.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([reason, patternCount]) => ({ reason, patternCount }));

  // 3. Active 7-layer execution wiring
  let activation = null;
  try {
    const { buildActivationGraph } = require('./activation-graph.cjs');
    const graph = buildActivationGraph(realRoot);
    const hit = graph.repos.find((r) => r.repo === entry.repo);
    if (hit) {
      activation = {
        status: hit.activationStatus,
        commands: hit.commands,
        coreSkills: hit.coreSkills,
        agents: hit.agents,
        domainGates: hit.domainGates,
        hooks: hit.hooks,
        allowlistedScripts: hit.allowlistedScripts,
      };
    }
  } catch {}

  // 4. Optional Before-vs-After git diff summary when --base <sha> is supplied
  let gitDiff = null;
  if (opts.base) {
    if (!SAFE_GIT_REF_RE.test(opts.base)) {
      return { ok: false, mode: 'report', errors: [`Invalid --base git ref "${opts.base}" (expected 7-40 hex SHA or HEAD~N)`] };
    }
    try {
      const modRaw = execFileSync('git', ['diff', '--stat', '--diff-filter=M', `${opts.base}..HEAD`], {
        cwd: realRoot,
        encoding: 'utf8',
        timeout: 8000,
      }).trim();
      const addedCount = execFileSync('git', ['diff', '--name-only', '--diff-filter=A', `${opts.base}..HEAD`], {
        cwd: realRoot,
        encoding: 'utf8',
        timeout: 8000,
      }).trim().split('\n').filter(Boolean).length;
      gitDiff = {
        base: opts.base,
        addedFiles: addedCount,
        modifiedStat: modRaw.split('\n').slice(0, 35),
      };
    } catch (err) {
      return { ok: false, mode: 'report', errors: [`git diff failed for --base ${opts.base}: ${err.message}`] };
    }
  }

  // 5. Optional Live Smoke Execution of every allowlisted script belonging to this repo
  const smokeResults = [];
  if (opts.smoke && activation && activation.allowlistedScripts.length > 0) {
    const { runAllowlistedScript, ALLOWLISTED_SCRIPTS } = require('./gate-runner.cjs');
    const smokeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-absorb-smoke-'));
    try {
      fs.writeFileSync(path.join(smokeDir, 'package.json'), '{"name":"absorb-smoke-clean","version":"1.0.0"}\n');
      for (const sid of activation.allowlistedScripts) {
        const meta = ALLOWLISTED_SCRIPTS[sid];
        const sArgs = (meta && meta.allowedFlags && meta.allowedFlags.has('--help') && !meta.defaultArgs)
          ? ['--help']
          : [];
        try {
          const r = runAllowlistedScript(sid, sArgs, { cwd: smokeDir });
          smokeResults.push({
            scriptId: sid,
            ok: r.exitCode === 0,
            exitCode: r.exitCode,
            durationMs: r.durationMs,
            preview: String(r.output || '').split('\n')[0].slice(0, 120),
          });
        } catch (err) {
          smokeResults.push({
            scriptId: sid,
            ok: false,
            exitCode: 1,
            durationMs: 0,
            preview: String(err.message || err).slice(0, 120),
          });
        }
      }
    } finally {
      fs.rmSync(smokeDir, { recursive: true, force: true });
    }
  }

  const smokeFailures = smokeResults.filter((s) => !s.ok);
  return {
    ok: smokeFailures.length === 0,
    mode: 'report',
    repo: entry.repo,
    id: entry.id,
    totalAbsorbedFiles,
    requiredFilesCount: (entry.requiredFiles || []).length,
    excludedPatternCount: (entry.excludedPatterns || []).length,
    layers,
    excludedSummary,
    activation,
    gitDiff,
    smokeResults,
    errors: smokeFailures.map((f) => `SMOKE_FAIL: ${f.scriptId} exited ${f.exitCode}: ${f.preview}`),
  };
}

function runAbsorbAuditCli(rawArgs, rootDir = ROOT) {
  let values;
  try {
    const parsed = parseArgs({
      args: rawArgs,
      allowPositionals: false,
      strict: true,
      options: {
        upstream: { type: 'string' },
        repo: { type: 'string' },
        report: { type: 'string' },
        base: { type: 'string' },
        smoke: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    values = parsed.values;
  } catch (err) {
    console.error(`[FAIL] Invalid absorb-audit arguments: ${err.message}`);
    console.error('Usage: harness absorb-audit [--upstream <cloned-dir> --repo <owner/name>] [--report <owner/name> [--base <sha>] [--smoke]] [--json]');
    return 1;
  }

  if (values.help) {
    console.log('Usage: harness absorb-audit [--upstream <cloned-dir> --repo <owner/name>] [--report <owner/name> [--base <sha>] [--smoke]] [--json]');
    return 0;
  }

  if (values.report !== undefined) {
    const rep = generateAbsorbReport(values.report, rootDir, { base: values.base, smoke: values.smoke });
    if (values.json) {
      console.log(JSON.stringify(rep, null, 2));
      return rep.ok ? 0 : 1;
    }
    if (!rep.ok && !rep.repo) {
      for (const e of rep.errors) console.error(`[FAIL] ${e}`);
      return 1;
    }
    console.log(`=== Absorb Before-vs-After & Inventory Report: #${rep.id} ${rep.repo} ===`);
    console.log(`  • Absorbed verbatim files: ${rep.totalAbsorbedFiles} (locked requiredFiles: ${rep.requiredFilesCount}, excludedPatterns: ${rep.excludedPatternCount})`);
    if (rep.activation) {
      console.log(`  • Activation status:       ${rep.activation.status}`);
      console.log(`  • Commands / Agents:       ${rep.activation.commands.join(', ')} -> [${rep.activation.agents.join(', ')}]`);
      console.log(`  • Live Runtime Wiring:     hooks=[${rep.activation.hooks.join(', ') || 'none'}] | gates=[${rep.activation.domainGates.join(', ') || 'none'}] | scripts=[${rep.activation.allowlistedScripts.join(', ') || 'none'}]`);
    }
    console.log('\n--- Grouped 7-Layer Absorbed Inventory ---');
    for (const l of rep.layers) {
      console.log(`  ${l.bucket.padEnd(36)} (${String(l.fileCount).padStart(3)} files): ${l.items.slice(0, 12).join(', ')}${l.items.length > 12 ? ` (+${l.items.length - 12} more)` : ''}`);
    }
    if (rep.gitDiff) {
      console.log(`\n--- Git Before-vs-After Diff (${rep.gitDiff.base}..HEAD, +${rep.gitDiff.addedFiles} new files) ---`);
      for (const line of rep.gitDiff.modifiedStat) console.log(`  ${line}`);
    }
    if (rep.smokeResults.length > 0) {
      console.log('\n--- Live 1-Run Smoke Execution Proof ---');
      for (const s of rep.smokeResults) {
        console.log(`  [${s.ok ? 'PASS' : 'FAIL'}] ${s.scriptId.padEnd(24)} exit=${s.exitCode} (${s.durationMs}ms) ${s.preview}`);
      }
    }
    return rep.ok ? 0 : 1;
  }

  if (values.repo !== undefined && values.upstream === undefined) {
    console.error('[FAIL] --repo requires --upstream <cloned-dir>');
    return 1;
  }
  if (values.upstream !== undefined && !values.repo) {
    console.error('[FAIL] --upstream requires --repo <owner/name>');
    return 1;
  }

  const res = values.upstream !== undefined
    ? auditUpstreamRepo(values.upstream, values.repo, rootDir)
    : auditAbsorbManifest(rootDir);

  if (values.json) {
    console.log(JSON.stringify(res, null, 2));
  } else if (res.mode === 'upstream') {
    if (res.ok) {
      console.log(`[PASS] Upstream verbatim audit [${res.repo}]: ${res.matched} matched verbatim, ${res.excluded} explicitly excluded, 0 missing, 0 truncated.`);
    } else {
      const total = res.totalErrors ?? res.errors.length;
      console.error(`[FAIL] Upstream verbatim audit [${res.repo || 'unknown'}]: ${total} gap(s) found`);
      for (const e of res.errors.slice(0, 40)) console.error(`  - ${e}`);
      if (total > 40) console.error(`  ... (+${total - 40} more)`);
    }
  } else if (res.ok) {
    console.log(`[PASS] Verbatim Absorption Manifest verified: ${res.repoCount}/${res.matrixKeepCount} KEEP repos tracked, ${res.checkedFiles} required verbatim files intact (0 missing, 0 truncated, 0 dangling stubs).`);
  } else {
    console.error(`[FAIL] Verbatim Absorption Manifest audit failed (${res.errors.length} issue(s)):`);
    for (const e of res.errors.slice(0, 40)) console.error(`  - ${e}`);
    if (res.errors.length > 40) console.error(`  ... (+${res.errors.length - 40} more)`);
  }
  return res.ok ? 0 : 1;
}

if (require.main === module) {
  process.exit(runAbsorbAuditCli(process.argv.slice(2)));
}

module.exports = {
  auditAbsorbManifest,
  auditUpstreamRepo,
  generateAbsorbReport,
  parseKeepReposFromMatrix,
  loadManifest,
  scanDanglingThinWrappers,
  compileGlobMatcher,
  globToRegExp,
  runAbsorbAuditCli,
  countFileLines,
};
