#!/usr/bin/env node
'use strict';

/**
 * pstack-hygiene-gate.mjs — Deterministic Agent-Memory Hygiene Verifier Gate (read-only, zero-dep).
 *
 * Encodes Lauren Tan's (@poteto) Inverse Trust Pyramid & pstack rules (/correct, /no-comments, /no-prose):
 *   1. Unjustified lint/type suppressions (eslint-disable, @ts-ignore, @ts-nocheck, @ts-expect-error, noqa, type: ignore)
 *   2. Orphan workaround/debt comments (TODO, FIXME, HACK, XXX) without an owner or issue reference
 *   3. Bloated unstructured agent-facing root prose (AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .cursor/rules/*.mdc)
 *   4. Fragmented duplicate libraries in package.json (competing HTTP/form/state/CSS paradigms)
 *   5. Bloated procedural gate scripts (*-gate.* / *-check.*) exceeding --max-gate-lines (non-blocking advisory)
 *
 * Language-aware, string-literal-safe comment extraction ensures zero false positives on strings/regexes.
 *
 * Usage:
 *   node pstack-hygiene-gate.mjs [target-dir] [--json] [--strict] [--max-prose-bytes <N>] [--max-gate-lines <N>] [--help]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isSensitivePath } = require('../../../../hooks/lib/security.cjs');

const DEFAULT_MAX_PROSE_BYTES = 12288; // 12 KB
const DEFAULT_MAX_GATE_LINES = 450;
const GATE_SCRIPT_RE = /(?:^|\/)[a-z0-9._-]+-(?:gate|check)\.(?:js|cjs|mjs|ts|py)$/i;
const MAX_WALK_FILES = 2000;
const MAX_WALK_DEPTH = 10;
const MAX_FILE_BYTES = 512 * 1024;
const OPEN_SAFE_FLAGS =
  (fs.constants.O_RDONLY || 0) |
  (fs.constants.O_NOFOLLOW || 0) |
  (fs.constants.O_NONBLOCK || 0);

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'coverage', 'vendor',
  '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo',
  'references', 'fixtures', 'test-data', 'testdata', '.cache',
]);

const C_FAMILY_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.go', '.rs', '.java', '.kt', '.swift']);
const HASH_FAMILY_EXTS = new Set(['.py', '.rb']);
const PHP_EXTS = new Set(['.php']);
const CODE_EXTS = new Set([...C_FAMILY_EXTS, ...HASH_FAMILY_EXTS, ...PHP_EXTS]);

const AGENT_PROSE_NAMES = new Set([
  'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.cursorrules', '.clinerules',
]);

// Canonical pattern-fragmentation groups (harryha9x / Lauren Tan Rule #3: pick ONE canonical library, delete the rest)
// Each entry in `families` is a single canonical paradigm (e.g. redux + @reduxjs/toolkit count as 1 family, not 2).
const FRAGMENTATION_GROUPS = [
  {
    name: 'http-client',
    threshold: 3,
    families: [['axios'], ['got'], ['superagent'], ['ky'], ['node-fetch'], ['cross-fetch'], ['undici']],
  },
  {
    name: 'form-library',
    threshold: 2,
    families: [['formik'], ['react-hook-form'], ['react-final-form'], ['@tanstack/react-form'], ['redux-form']],
  },
  {
    name: 'state-manager',
    threshold: 3,
    families: [['redux', '@reduxjs/toolkit'], ['zustand'], ['jotai'], ['recoil'], ['mobx'], ['valtio']],
  },
  {
    name: 'css-paradigm',
    threshold: 3,
    families: [['styled-components'], ['@emotion/react'], ['jss'], ['aphrodite'], ['tailwindcss']],
  },
];

// Matches lint/type suppressions INSIDE extracted comment text only
const SUPPRESSION_BODY_RE = /^\s*(eslint-disable(?:-next-line|-line)?|@ts-(?:ignore|nocheck|expect-error)|noqa|type:\s*ignore)\b(.*)$/i;
// Common technical standards that look like ABC-123 but are NOT issue tickets
const NON_TICKET_STANDARDS_RE = /^(?:UTF|SHA|ISO|HTTP|HTTPS|TLS|SSL|AES|RSA|RFC|ANSI|IEEE|ASCII|ECMA|HTML|CSS|JSON|YAML|GRPC|SQL|OAuth|CVE)-\d+/i;

const TODO_BODY_RE = /^\s*\b(TODO|FIXME|HACK|XXX)\b(.*)$/;

function hasTicketOrUrl(text) {
  if (/https?:\/\/\S+/.test(text)) return true;
  if (/(?:^|\s)#[0-9]{1,8}\b/.test(text)) return true;
  for (const m of text.matchAll(/\b([A-Z]{2,10}-[0-9]{1,8})\b/g)) {
    if (!NON_TICKET_STANDARDS_RE.test(m[1])) return true;
  }
  return false;
}

function isSuppressionJustified(directive, rest) {
  const r = String(rest || '').trim();
  if (!r) return false;
  if (hasTicketOrUrl(r)) return true;
  // Require concrete reason text after `--` (e.g. `// eslint-disable-next-line no-console -- CLI reporter`)
  if (/--\s*\S{3,}/.test(r)) return true;
  // Python trailing `# reason` after `# type: ignore[misc]  # legacy stub` or `# noqa: E501 # long URL`
  if (/^(?:type:\s*ignore|noqa)$/i.test(directive) && /#\s*\S{3,}/.test(r)) return true;
  // Explicit `: two+ words` reason after `@ts-expect-error: third-party missing typedef` (excluding bare eslint rule names)
  if (/^@ts-/i.test(directive) && /^:?\s*[a-zA-Z]{3,}\s+[a-zA-Z]{3,}/.test(r)) return true;
  return false;
}

function isTodoOwned(rest) {
  const r = String(rest || '');
  if (/^\s*\(\s*[a-zA-Z0-9_@.-]{2,40}\s*\)/.test(r)) return true;
  return hasTicketOrUrl(r);
}

/**
 * Language-aware, string-literal-safe comment extractor.
 * Returns [{ line: 1-based, text: commentBodyWithoutDelimiters }] without leaking code after `*\/`.
 */
function extractComments(content, ext) {
  const allowSlash = C_FAMILY_EXTS.has(ext) || PHP_EXTS.has(ext);
  const allowHash = HASH_FAMILY_EXTS.has(ext) || PHP_EXTS.has(ext);
  const allowBacktick = ext === '.js' || ext === '.jsx' || ext === '.ts' || ext === '.tsx' || ext === '.mjs' || ext === '.cjs' || ext === '.go';
  const comments = [];
  const lines = content.split(/\r?\n/);

  let inBlock = false;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const len = line.length;
    let i = 0;
    let quote = null;

    if (inBlock) {
      const endIdx = line.indexOf('*/');
      if (endIdx >= 0) {
        comments.push({ line: lineIdx + 1, text: line.slice(0, endIdx).replace(/^\s*\*\s?/, '') });
        inBlock = false;
        i = endIdx + 2;
      } else {
        comments.push({ line: lineIdx + 1, text: line.replace(/^\s*\*\s?/, '') });
        continue;
      }
    }

    while (i < len) {
      const ch = line[i];
      if (quote) {
        if (ch === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || (allowBacktick && ch === '`')) {
        quote = ch;
        i++;
        continue;
      }
      if (allowSlash && ch === '/' && line[i + 1] === '/') {
        comments.push({ line: lineIdx + 1, text: line.slice(i + 2) });
        break;
      }
      if (allowSlash && ch === '/' && line[i + 1] === '*') {
        const endIdx = line.indexOf('*/', i + 2);
        if (endIdx >= 0) {
          comments.push({ line: lineIdx + 1, text: line.slice(i + 2, endIdx) });
          i = endIdx + 2;
          continue;
        }
        comments.push({ line: lineIdx + 1, text: line.slice(i + 2) });
        inBlock = true;
        break;
      }
      if (allowHash && ch === '#') {
        comments.push({ line: lineIdx + 1, text: line.slice(i + 1) });
        break;
      }
      i++;
    }
  }
  return comments;
}

function printHelp() {
  console.log([
    'Usage: pstack-hygiene-gate.mjs [target-dir] [options]',
    '',
    'Read-only deterministic Agent-Memory Hygiene Gate (pstack /correct + /no-comments + /no-prose).',
    '',
    'Options:',
    '  --json                   Emit machine-readable JSON report',
    '  --strict                 Exit 1 if any finding is detected (default: exit 0 advisory)',
    `  --max-prose-bytes <N>    Byte threshold for root agent prose bloat (default: ${DEFAULT_MAX_PROSE_BYTES})`,
    `  --max-gate-lines <N>     Advisory line budget for *-gate/*-check scripts (default: ${DEFAULT_MAX_GATE_LINES})`,
    '  -h, --help               Show this help text',
  ].join('\n'));
}

function parseCliArgs(argv) {
  const opts = {
    targetDir: process.cwd(),
    json: false,
    strict: false,
    maxProseBytes: DEFAULT_MAX_PROSE_BYTES,
    maxGateLines: DEFAULT_MAX_GATE_LINES,
    help: false,
  };
  let sawPositional = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
      return opts;
    }
    if (a === '--json') { opts.json = true; continue; }
    if (a === '--strict') { opts.strict = true; continue; }
    if (a === '--max-prose-bytes') {
      const val = Number(argv[++i]);
      if (!Number.isFinite(val) || val < 512) {
        throw new Error('Invalid --max-prose-bytes value (must be >= 512)');
      }
      opts.maxProseBytes = Math.floor(val);
      continue;
    }
    if (a.startsWith('--max-prose-bytes=')) {
      const val = Number(a.slice('--max-prose-bytes='.length));
      if (!Number.isFinite(val) || val < 512) {
        throw new Error('Invalid --max-prose-bytes value (must be >= 512)');
      }
      opts.maxProseBytes = Math.floor(val);
      continue;
    }
    if (a === '--max-gate-lines' || a.startsWith('--max-gate-lines=')) {
      const raw = a === '--max-gate-lines' ? argv[++i] : a.slice('--max-gate-lines='.length);
      const val = Number(raw);
      if (!Number.isFinite(val) || val < 80) {
        throw new Error('Invalid --max-gate-lines value (must be >= 80)');
      }
      opts.maxGateLines = Math.floor(val);
      continue;
    }
    if (a.startsWith('-')) {
      throw new Error(`Unknown flag: ${a}`);
    }
    if (!sawPositional) {
      opts.targetDir = a;
      sawPositional = true;
    } else {
      throw new Error(`Unexpected extra positional argument: ${a}`);
    }
  }
  return opts;
}

function sanitizeTerminalText(str) {
  return String(str ?? '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x9d[^\x07\x9c\x1b]*(?:\x07|\x9c|\x1b\\)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1F\x7F-\x9F\p{Cf}\u115F\u1160\u180E\u3164\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu, '');
}

function statRegularFileSafe(filePath) {
  let fd = -1;
  try {
    fd = fs.openSync(filePath, OPEN_SAFE_FLAGS);
    const st = fs.fstatSync(fd);
    return st.isFile() ? st : null;
  } catch {
    return null;
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function readRegularFileSafe(filePath, maxBytes) {
  let fd = -1;
  try {
    fd = fs.openSync(filePath, OPEN_SAFE_FLAGS);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
    const chunks = [];
    let total = 0;
    const chunkSize = Math.min(st.size, 65536);
    while (true) {
      const buf = Buffer.allocUnsafe(Math.min(chunkSize, maxBytes - total + 1));
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      total += n;
      if (total > maxBytes) return null;
      chunks.push(n === buf.length ? buf : buf.subarray(0, n));
    }
    return total > 0 ? Buffer.concat(chunks, total).toString('utf8') : null;
  } catch {
    return null;
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function assertSafeTargetRoot(targetDir) {
  const rootReal = fs.realpathSync(path.resolve(targetDir));
  const rootStat = fs.statSync(rootReal);
  if (!rootStat.isDirectory()) {
    throw new Error(`Target is not a directory: ${targetDir}`);
  }
  const parsedRoot = path.parse(rootReal).root;
  const homeReal = fs.realpathSync(os.homedir());
  if (rootReal === parsedRoot || rootReal === homeReal || homeReal.startsWith(rootReal + path.sep)) {
    throw new Error(`Refusing broad root/home target directory: ${rootReal}`);
  }
  const sensHit = isSensitivePath(rootReal);
  if (sensHit) {
    throw new Error(`Blocked sensitive target directory: ${sensHit}`);
  }
  return rootReal;
}

function scanRepo(targetDir, opts) {
  const rootReal = assertSafeTargetRoot(targetDir);

  const findings = [];
  const advisories = [];
  let scannedCodeFiles = 0;
  let scannedProseFiles = 0;
  let truncated = false;

  const checkProseFile = (absPath, relPath) => {
    const st = statRegularFileSafe(absPath);
    if (!st) return;
    const real = fs.realpathSync(absPath);
    if (!real.startsWith(rootReal + path.sep)) return;
    if (isSensitivePath(real, rootReal)) return;
    scannedProseFiles++;
    if (st.size > opts.maxProseBytes) {
      findings.push({
        rule: 'AGENT_PROSE_BLOAT',
        severity: 'MEDIUM',
        file: relPath,
        line: 1,
        detail: `${st.size} bytes exceeds ${opts.maxProseBytes}B budget — run /no-prose & /correct to move enforceable rules into types/lints/tests`,
      });
    }
  };

  // Check root agent prose files & .cursor/rules/*.mdc (with full ancestor symlink verification)
  for (const name of AGENT_PROSE_NAMES) {
    const p = path.join(rootReal, name);
    if (!fs.existsSync(p)) continue;
    try {
      checkProseFile(p, name);
    } catch {}
  }

  const cursorDir = path.join(rootReal, '.cursor');
  const cursorRulesDir = path.join(cursorDir, 'rules');
  if (fs.existsSync(cursorDir) && fs.existsSync(cursorRulesDir)) {
    try {
      const cStat = fs.lstatSync(cursorDir);
      const rStat = fs.lstatSync(cursorRulesDir);
      if (!cStat.isSymbolicLink() && cStat.isDirectory() && !rStat.isSymbolicLink() && rStat.isDirectory()) {
        const realRulesDir = fs.realpathSync(cursorRulesDir);
        if (realRulesDir.startsWith(rootReal + path.sep) && !isSensitivePath(realRulesDir, rootReal)) {
          for (const e of fs.readdirSync(realRulesDir, { withFileTypes: true })) {
            if (e.isSymbolicLink() || !e.isFile() || !/\.(?:md|mdc)$/i.test(e.name)) continue;
            checkProseFile(path.join(realRulesDir, e.name), `.cursor/rules/${e.name}`);
          }
        }
      }
    } catch {}
  }

  function walk(dir, relPrefix, depth) {
    if (depth > MAX_WALK_DEPTH) {
      truncated = true;
      return;
    }
    if (scannedCodeFiles >= MAX_WALK_FILES) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (scannedCodeFiles >= MAX_WALK_FILES) {
        truncated = true;
        return;
      }
      if (e.isSymbolicLink()) continue;
      const abs = path.join(dir, e.name);
      const rel = relPrefix ? `${relPrefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name) || e.name.startsWith('.')) continue;
        walk(abs, rel, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (!CODE_EXTS.has(ext)) continue;
      if (isSensitivePath(abs, rootReal)) continue;

      const content = readRegularFileSafe(abs, MAX_FILE_BYTES);
      if (content === null) continue;
      scannedCodeFiles++;

      if (GATE_SCRIPT_RE.test(rel)) {
        const lineCount = (content.endsWith('\n') ? content.slice(0, -1) : content).split(/\r?\n/).length;
        if (lineCount > opts.maxGateLines) {
          advisories.push({
            rule: 'GATE_PARSER_BLOAT',
            severity: 'ADVISORY',
            file: rel,
            line: 1,
            lines: lineCount,
            detail: `${lineCount} lines exceeds ${opts.maxGateLines}L gate budget — freeze stable code and prefer 15-25L declarative Tree-sitter YAML rules in rules/ast-grep/rules/*.yml over hand-rolled parsers`,
          });
        }
      }

      const comments = extractComments(content, ext);
      for (const c of comments) {
        const supMatch = SUPPRESSION_BODY_RE.exec(c.text);
        if (supMatch) {
          if (!isSuppressionJustified(supMatch[1], supMatch[2])) {
            findings.push({
              rule: 'SUPPRESSION_NO_REASON',
              severity: 'HIGH',
              file: rel,
              line: c.line,
              detail: `Unjustified ${supMatch[1]} suppression without reason/issue link (comment-sicko / /correct)`,
            });
          }
          continue;
        }
        const todoMatch = TODO_BODY_RE.exec(c.text);
        if (todoMatch) {
          if (!isTodoOwned(todoMatch[2])) {
            findings.push({
              rule: 'ORPHAN_TODO_WORKAROUND',
              severity: 'LOW',
              file: rel,
              line: c.line,
              detail: `Orphan ${todoMatch[1]} without owner/issue reference — resolve or delete so agents stop cloning workarounds`,
            });
          }
        }
      }
    }
  }

  walk(rootReal, '', 0);

  // Check root package.json for fragmented duplicate libraries (Rule #3: canonicalize to 1 pattern)
  const pkgPath = path.join(rootReal, 'package.json');
  if (!isSensitivePath(pkgPath, rootReal)) {
    try {
      const rawPkg = readRegularFileSafe(pkgPath, MAX_FILE_BYTES);
      if (rawPkg !== null) {
        const realPkg = fs.realpathSync(pkgPath);
        if (realPkg.startsWith(rootReal + path.sep) && !isSensitivePath(realPkg, rootReal)) {
          const pkg = JSON.parse(rawPkg);
          const deps = pkg && typeof pkg.dependencies === 'object' && pkg.dependencies && !Array.isArray(pkg.dependencies)
            ? Object.keys(pkg.dependencies)
            : [];
          const depSet = new Set(deps);
          for (const grp of FRAGMENTATION_GROUPS) {
            const matchedFamilies = grp.families
              .map((fam) => fam.filter((p) => depSet.has(p)))
              .filter((hits) => hits.length > 0);
            if (matchedFamilies.length >= grp.threshold) {
              const present = matchedFamilies.map((hits) => hits.join('+'));
              findings.push({
                rule: 'PATTERN_FRAGMENTATION',
                severity: 'MEDIUM',
                file: 'package.json',
                line: 1,
                detail: `${matchedFamilies.length} competing ${grp.name} paradigms (${present.join(', ')}) — pick ONE canonical pattern and remove the rest so agents stop randomly cloning mixed conventions`,
              });
            }
          }
        }
      }
    } catch {}
  }

  const byRule = {
    SUPPRESSION_NO_REASON: findings.filter((f) => f.rule === 'SUPPRESSION_NO_REASON').length,
    ORPHAN_TODO_WORKAROUND: findings.filter((f) => f.rule === 'ORPHAN_TODO_WORKAROUND').length,
    AGENT_PROSE_BLOAT: findings.filter((f) => f.rule === 'AGENT_PROSE_BLOAT').length,
    PATTERN_FRAGMENTATION: findings.filter((f) => f.rule === 'PATTERN_FRAGMENTATION').length,
  };

  return {
    ok: !opts.strict || findings.length === 0,
    scannedCodeFiles,
    scannedProseFiles,
    truncated,
    totalFindings: findings.length,
    byRule,
    findings: findings.slice(0, 100),
    advisoryCount: advisories.length,
    advisories: advisories.slice(0, 100),
  };
}

function main() {
  let opts;
  try {
    opts = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[FAIL] ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  let report;
  try {
    report = scanRepo(opts.targetDir, opts);
  } catch (err) {
    console.error(`[FAIL] ${err.message}`);
    process.exit(2);
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const status = report.ok ? 'PASS' : 'FAIL';
    console.log(
      `[${status}] pstack-hygiene-gate: ${report.scannedCodeFiles} code file(s), ${report.scannedProseFiles} agent prose file(s) scanned | ` +
      `${report.totalFindings} finding(s) (suppressions=${report.byRule.SUPPRESSION_NO_REASON}, orphanTodos=${report.byRule.ORPHAN_TODO_WORKAROUND}, proseBloat=${report.byRule.AGENT_PROSE_BLOAT}, fragmentation=${report.byRule.PATTERN_FRAGMENTATION})`
    );
    const shown = report.findings.slice(0, 20);
    for (const f of shown) {
      console.log(`  - [${f.severity}] ${f.rule} ${sanitizeTerminalText(f.file)}:${f.line} — ${sanitizeTerminalText(f.detail)}`);
    }
    if (report.totalFindings > shown.length) {
      console.log(`  ... and ${report.totalFindings - shown.length} more finding(s)`);
    }
    if (report.advisoryCount > 0) {
      for (const a of report.advisories.slice(0, 10)) {
        console.log(`  - [${a.severity}] ${a.rule} ${sanitizeTerminalText(a.file)}:${a.line} — ${sanitizeTerminalText(a.detail)}`);
      }
      if (report.advisoryCount > 10) console.log(`  ... and ${report.advisoryCount - 10} more advisory(ies)`);
    }
  }
  process.exit(report.ok ? 0 : 1);
}

main();
