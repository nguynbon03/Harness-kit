/**
 * hyperframes-inspector.mjs — Static security, determinism & timeline-bounds guard for HyperFrames projects.
 */

import path from 'node:path';
import {
  CTRL_CHAR_RE,
  sanitizeForLog,
  hasInvalidPathChars,
  toPosixRel,
  isWithinRoot,
  safeRealpath,
  safeStat,
  safeReaddir,
  readRegularFileBounded,
} from './guard-fs-utils.mjs';

const MAX_HYPERFRAMES_FILE_BYTES = 2 * 1024 * 1024;
const MAX_WALK_DEPTH = 32;
const MAX_WALK_FILES = 5000;
const MAX_FINDINGS_PER_FILE = 100;

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache']);
const HYPERFRAMES_EXT_RE = /\.(?:html?|xhtml|svg|xml|mjs|cjs|js|jsx|ts|tsx|css)$/i;
const MARKUP_EXT_RE = /\.(?:html?|xhtml|svg|xml)$/i;
const CSS_EXT_RE = /\.css$/i;
const CSS_TRANSITION_RE = /(?:^|[;{\s])(transition(?:-property|-duration)?)\s*:\s*([^;}{"\n]{1,120})/gim;

function buildLineOffsets(text) {
  const offsets = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) offsets.push(i + 1);
  }
  return offsets;
}

function offsetToLine(lineOffsets, idx) {
  let lo = 0;
  let hi = lineOffsets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineOffsets[mid] <= idx) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, hi + 1);
}

function stripHtmlCommentsPreservingLines(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
}

function decodeNumericEntitiesPreservingLines(text) {
  return text.replace(/&#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}));?/g, (_full, hex, dec) => {
    const cp = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
    if (!Number.isFinite(cp) || cp < 0x20 || cp > 0x10ffff) return ' ';
    if (cp === 10 || cp === 13) return ' ';
    return String.fromCodePoint(cp);
  });
}

export const HYPERFRAMES_RULES = Object.freeze([
  {
    code: 'HF_REMOTE_RESOURCE',
    category: 'security',
    scope: 'all',
    message: 'Remote URL/origin resource or importmap inside HyperFrames composition risks SSRF or arbitrary remote code execution during headless Chrome render; vendor assets locally.',
    regex:
      /(?:\b(?:src|href|data|poster|action|formaction|srcset|xlink:href)\s*=\s*(?:["']\s*)?(?:https?:|\/\/|wss?:|ftp:)|@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:|\/\/)|url\s*\(\s*["']?\s*(?:https?:|\/\/)|\bimport\s*(?:\(\s*["']\s*(?:https?:|\/\/)|[^;\n]{0,160}\bfrom\s+["']\s*(?:https?:|\/\/))|<script\b[^<>]{0,400}\btype\s*=\s*["']?\s*importmap\b)/gi,
  },
  {
    code: 'HF_FORBIDDEN_TAG',
    category: 'security',
    scope: 'markup',
    message: 'Forbidden HTML/SVG tag or redirect (<base>, <iframe>, <object>, <embed>, meta refresh, srcdoc) can hijack relative paths or execute remote/nested content.',
    regex: /(?:<(?:base|iframe|object|embed)\b|<meta\b[^<>]{0,400}\bhttp-equiv\s*=\s*["']?\s*refresh\b|\bsrcdoc\s*=)/gi,
  },
  {
    code: 'HF_DANGEROUS_URI_SCHEME',
    category: 'security',
    scope: 'all',
    message: 'Executable or opaque URI scheme (javascript:, vbscript:, data:text/html|javascript|svg, blob:) is forbidden in HyperFrames compositions.',
    regex: /(?:\b(?:javascript|vbscript)\s*:|\bdata\s*:\s*(?:text\/(?:html|javascript)|application\/(?:javascript|ecmascript|x-javascript)|image\/svg\+xml)|\bblob\s*:)/gi,
  },
  {
    code: 'HF_UNSAFE_LOCAL_PATH',
    category: 'security',
    scope: 'all',
    message: 'Composition references file:// URI, parent traversal (../ or %2e%2e), or absolute filesystem path outside project assets.',
    regex: /(?:\bfile\s*:\/\/|(?:^|[\s"'=(/\\])(?:\.\.|%2e%2e)(?:[/\\]|%2f|%5c)|\b(?:src|href|data|poster)\s*=\s*(?:["']\s*)?(?:\/(?!\/)|[A-Za-z]:[\\/])|url\s*\(\s*["']?\s*(?:\/(?!\/)|[A-Za-z]:[\\/]))/gi,
  },
  {
    code: 'HF_DYNAMIC_EVAL',
    category: 'security',
    scope: 'all',
    message: 'Dynamic code execution or unsafe DOM script injection (eval, Function, constructor.constructor, innerHTML, document.write, setTimeout, createElement("script")) is forbidden.',
    regex: /(?:\beval\b|['"`]\s*eval\s*['"`]|\bFunction\s*\(|constructor\s*\.\s*constructor\b|document\s*\.\s*(?:write|writeln)\s*\(|createElement\s*\(\s*['"`]\s*script\s*['"`]|\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bsetTimeout\s*\()/g,
  },
  {
    code: 'HF_INLINE_EVENT_HANDLER',
    category: 'security',
    scope: 'markup',
    message: 'Inline DOM event handler (onload=, onerror=, etc.) is forbidden in HyperFrames markup.',
    regex: /<[a-z][^<>]{0,400}\s+on[a-z]{2,24}\s*=/gi,
  },
  {
    code: 'HF_LIVE_NETWORK_CALL',
    category: 'security',
    scope: 'all',
    message: 'Live network or worker sink (fetch, XMLHttpRequest, WebSocket, sendBeacon, EventSource, RTCPeerConnection, Worker, importScripts) causes SSRF risk and non-deterministic renders.',
    regex: /(?:\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|EventSource\b|RTCPeerConnection\b|Worker\s*\(|importScripts\b)|navigator\s*\.\s*sendBeacon\b|['"`]\s*fetch\s*['"`])/g,
  },
  {
    code: 'HF_NONDETERMINISTIC_RNG',
    category: 'determinism',
    scope: 'author',
    message: 'Math.random() breaks frame-to-frame reproducibility; use a seeded PRNG instead.',
    regex: /\bMath\.random\s*\(/g,
  },
  {
    code: 'HF_WALLCLOCK_TIMER',
    category: 'determinism',
    scope: 'author',
    message: 'Wall-clock time or setInterval breaks HyperFrames virtual-time capture; drive timing via data-start/data-duration or GSAP timeline.',
    regex: /\b(?:Date\.now\s*\(|new\s+Date\s*\(|setInterval\s*\()/g,
  },
]);

function checkCssTransitions(relFile, text, lineOffsets, isCssFile, isMarkup, findings) {
  const scanSegment = (segmentText, baseOffset) => {
    const cleaned = segmentText.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    CSS_TRANSITION_RE.lastIndex = 0;
    let m;
    while ((m = CSS_TRANSITION_RE.exec(cleaned)) !== null) {
      const prop = m[1].toLowerCase();
      const val = m[2].trim().toLowerCase();
      if (val === 'none' || val === 'initial' || val === 'unset' || (prop === 'transition-duration' && /^0(?:m?s)?$/.test(val))) continue;
      if (prop === 'transition' && /^none\b/.test(val)) continue;
      findings.push({
        severity: 'FAIL',
        code: 'HF_CSS_TRANSITION',
        category: 'determinism',
        file: relFile,
        line: offsetToLine(lineOffsets, baseOffset + m.index),
        message: 'CSS transition causes non-seekable frame jitter; use seekable GSAP timeline or explicit frame interpolation.',
      });
    }
  };

  if (isCssFile) { scanSegment(text, 0); return; }
  if (!isMarkup) return;

  const styleBlockRe = /<style\b[^<>]{0,200}>([\s\S]*?)<\/style>/gi;
  let sm;
  while ((sm = styleBlockRe.exec(text)) !== null) {
    scanSegment(sm[1], sm.index + sm[0].indexOf('>') + 1);
  }
  const inlineStyleRe = /\bstyle\s*=\s*(?:"([^"]{1,1000})"|'([^']{1,1000})')/gi;
  let im;
  while ((im = inlineStyleRe.exec(text)) !== null) {
    scanSegment(im[1] ?? im[2] ?? '', im.index);
  }
}

function extractAttrValue(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function parseNonNegativeSeconds(raw) {
  if (raw === null) return { present: false, valid: true, value: null };
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(raw)) return { present: true, valid: false, value: NaN };
  const num = Number(raw);
  return { present: true, valid: Number.isFinite(num) && num >= 0, value: num };
}

function checkHyperframesHtmlBounds(relFile, textNoComments, lineOffsets, findings) {
  const tagRegex = /<[a-z][^<>]{0,4096}>/gi;
  const roots = [];
  const timedTags = [];

  let m;
  while ((m = tagRegex.exec(textNoComments)) !== null) {
    const tag = m[0];
    const hasComp = /\bdata-composition-id\s*=/i.test(tag);
    const hasStart = /\bdata-start\s*=/i.test(tag);
    const hasDur = /\bdata-duration\s*=/i.test(tag);
    if (!hasComp && !hasStart && !hasDur) continue;

    const line = offsetToLine(lineOffsets, m.index);
    const startParsed = parseNonNegativeSeconds(extractAttrValue(tag, 'data-start'));
    const durParsed = parseNonNegativeSeconds(extractAttrValue(tag, 'data-duration'));

    if (!startParsed.valid || !durParsed.valid) {
      findings.push({
        severity: 'FAIL',
        code: 'HF_INVALID_TIMELINE_ATTR',
        category: 'determinism',
        file: relFile,
        line,
        message: 'data-start / data-duration must be finite non-negative decimal numbers (seconds).',
      });
      continue;
    }

    if (hasComp) {
      if (!durParsed.present) {
        findings.push({
          severity: 'FAIL',
          code: 'HF_MISSING_ROOT_DURATION',
          category: 'determinism',
          file: relFile,
          line,
          message: 'Root composition container with data-composition-id is missing data-duration.',
        });
      } else {
        roots.push({ index: m.index, line, duration: durParsed.value });
      }
    } else if (startParsed.present || durParsed.present) {
      timedTags.push({
        index: m.index,
        line,
        start: startParsed.present ? startParsed.value : 0,
        duration: durParsed.present ? durParsed.value : 0,
      });
    }
  }

  if (roots.length === 0) return;

  let rootCursor = 0;
  for (const clip of timedTags) {
    while (rootCursor + 1 < roots.length && roots[rootCursor + 1].index < clip.index) rootCursor += 1;
    const activeRoot = roots[rootCursor];
    if (clip.index < activeRoot.index) continue;
    const endSec = clip.start + clip.duration;
    if (endSec > activeRoot.duration + 1e-6) {
      findings.push({
        severity: 'FAIL',
        code: 'HF_CLIP_EXCEEDS_ROOT_DURATION',
        category: 'determinism',
        file: relFile,
        line: clip.line,
        message: `Clip window (${clip.start}s + ${clip.duration}s = ${endSec.toFixed(2)}s) exceeds root data-duration (${activeRoot.duration}s); raise root data-duration first.`,
      });
    }
  }
}

function walkHyperframesFiles(rootRealPath, currentDir, depth, out, findings) {
  if (depth > MAX_WALK_DEPTH) {
    findings.push({
      severity: 'FAIL',
      code: 'MAX_DEPTH_EXCEEDED',
      file: sanitizeForLog(toPosixRel(rootRealPath, currentDir) || '.'),
      line: 1,
      message: `Directory nesting exceeded safe limit (${MAX_WALK_DEPTH}).`,
    });
    return;
  }

  const entries = safeReaddir(currentDir, findings, toPosixRel(rootRealPath, currentDir) || '.');
  if (!entries) return;

  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    const rel = toPosixRel(rootRealPath, full);

    if (CTRL_CHAR_RE.test(entry.name)) {
      findings.push({ severity: 'FAIL', code: 'INVALID_PATH', file: sanitizeForLog(rel), line: 1, message: 'Filename contains control characters.' });
      continue;
    }

    if (entry.isSymbolicLink()) {
      const real = safeRealpath(full);
      const escapes = !real || !isWithinRoot(rootRealPath, real);
      findings.push({
        severity: 'FAIL',
        code: escapes ? 'SYMLINK_ESCAPE' : 'SYMLINK_DISALLOWED',
        category: 'security',
        file: sanitizeForLog(rel),
        line: 1,
        message: escapes
          ? 'Symlink is broken or escapes HyperFrames project root.'
          : 'Symlinks are disallowed inside HyperFrames compositions to prevent extension masking.',
      });
      continue;
    }

    if (SKIP_DIRS.has(entry.name)) continue;

    if (entry.isDirectory()) {
      walkHyperframesFiles(rootRealPath, full, depth + 1, out, findings);
    } else if (entry.isFile() && HYPERFRAMES_EXT_RE.test(entry.name)) {
      if (out.length >= MAX_WALK_FILES) {
        findings.push({
          severity: 'FAIL',
          code: 'MAX_FILES_EXCEEDED',
          file: sanitizeForLog(rel),
          line: 1,
          message: `Scanned file count exceeded safe limit (${MAX_WALK_FILES}).`,
        });
        return;
      }
      out.push(full);
    }
  }
}

export function inspectHyperframesDir(projectDirInput) {
  const findings = [];
  const warnings = [];
  const meta = { mode: 'hyperframes', projectDir: sanitizeForLog(projectDirInput), filesScanned: 0 };

  if (hasInvalidPathChars(projectDirInput)) {
    findings.push({ severity: 'FAIL', code: 'INVALID_PATH', message: 'Path is empty or contains control characters.' });
    return { ok: false, findings, warnings, meta };
  }

  const rootRealPath = safeRealpath(path.resolve(projectDirInput));
  const rootStat = rootRealPath ? safeStat(rootRealPath) : null;
  if (!rootRealPath || !rootStat || !rootStat.isDirectory()) {
    findings.push({
      severity: 'FAIL',
      code: 'MISSING_PROJECT_DIR',
      message: `Project directory not found: ${sanitizeForLog(projectDirInput)}`,
    });
    return { ok: false, findings, warnings, meta };
  }

  const files = [];
  walkHyperframesFiles(rootRealPath, rootRealPath, 0, files, findings);
  files.sort();
  meta.filesScanned = files.length;

  if (files.length === 0 && findings.length === 0) {
    findings.push({
      severity: 'FAIL',
      code: 'NO_HYPERFRAMES_FILES_FOUND',
      message: 'No scannable HyperFrames composition files (.html/.svg/.js/.ts/.css) found in directory.',
    });
    return { ok: false, findings, warnings, meta };
  }

  for (const full of files) {
    const rel = toPosixRel(rootRealPath, full);
    const readRes = readRegularFileBounded(full, MAX_HYPERFRAMES_FILE_BYTES);
    if (!readRes.ok) {
      findings.push({
        severity: 'FAIL',
        code: readRes.code === 'OVERSIZED_FILE' ? 'OVERSIZED_COMPOSITION_FILE' : readRes.code,
        file: sanitizeForLog(rel),
        line: 1,
        message: readRes.message,
      });
      continue;
    }

    const rawText = readRes.buffer.toString('utf8');
    const isMarkup = MARKUP_EXT_RE.test(rel);
    const isCssFile = CSS_EXT_RE.test(rel);
    const isVendored = rel === 'vendor' || rel.startsWith('vendor/') || rel.includes('/vendor/');

    const markupClean = isMarkup ? stripHtmlCommentsPreservingLines(rawText) : rawText;
    const scanText = isMarkup ? decodeNumericEntitiesPreservingLines(markupClean) : markupClean;
    const lineOffsets = buildLineOffsets(scanText);

    let fileFindingCount = 0;
    for (const rule of HYPERFRAMES_RULES) {
      if (rule.scope === 'markup' && !isMarkup) continue;
      if (rule.scope === 'author' && isVendored) continue;

      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(scanText)) !== null) {
        findings.push({
          severity: 'FAIL',
          code: rule.code,
          category: rule.category,
          file: sanitizeForLog(rel),
          line: offsetToLine(lineOffsets, match.index),
          message: rule.message,
        });
        fileFindingCount += 1;
        if (fileFindingCount >= MAX_FINDINGS_PER_FILE) break;
        if (match[0].length === 0) rule.regex.lastIndex += 1;
      }
      if (fileFindingCount >= MAX_FINDINGS_PER_FILE) break;
    }

    if (!isVendored && fileFindingCount < MAX_FINDINGS_PER_FILE) {
      checkCssTransitions(sanitizeForLog(rel), markupClean, buildLineOffsets(markupClean), isCssFile, isMarkup, findings);
    }
    if (isMarkup && fileFindingCount < MAX_FINDINGS_PER_FILE) {
      checkHyperframesHtmlBounds(sanitizeForLog(rel), markupClean, buildLineOffsets(markupClean), findings);
    }
  }

  return { ok: findings.length === 0, findings, warnings, meta };
}
