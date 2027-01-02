#!/usr/bin/env node
'use strict';

/**
 * audit-diff.cjs — Deterministic Diff-Driven Audit Orchestrator (`harness audit-diff` & MCP `harness_audit_diff`).
 *
 * Eliminates LLM guesswork ("did the auditor remember to run the right scanners & open the right playbooks?"):
 *   1. Inspects real `git diff` / working tree (scoped cleanly to targetDir, including subdirectories & deletions,
 *      or explicit `--base <ref>` / `files` list) via execFileSync with safe git config flags (`core.fsmonitor=false`).
 *   2. Classifies every changed file across domains & risk classes (fe, be, payment, auth_security, hooks_runtime,
 *      db, cloudflare, gha_ci, devops, ai_mcp, data_etl, growth_seo, ts_types, tests, docs, deps).
 *   3. Deterministically EXECUTES the exact allowlisted read-only static scanners matching those files
 *      (`diff-unicode-bidi` FD-safe Trojan-Source scan, `pstack-hygiene-gate --strict`, `ecc-ioc-scan`,
 *      `sloplint --tier floor`, `motion-verify`, `cf-audit-advise --skip-symlinks`, `ecc-workflow-security`,
 *      `devops-gate`, `db-gate`, `payment-check`, `clean-arch-gate`, `codemode-mcp-gate`, `polars-check`, `security-gate`).
 *   4. Selects ONLY verified-on-disk Review Lenses (`ecc-lenses/`, `pstack/`) & AppSec/UI Playbooks
 *      (`claude-red/`, `cloudflare-audit/`, `ecc-security/`, `unslop/`, `taste-skill/`, `a11y-architect.md`).
 *   5. Computes deterministic `auditTier` (`tier-0`/`tier-1`/`tier-2`), `requiredVerifiers`, `recommendedSpecialists`,
 *      and a sanitized, ready-to-paste `caseBrief` evidence bundle for `code-reviewer`, `security-auditor`, and `ui-qa`.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const { runAllowlistedScript } = require('./gate-runner.cjs');
const { deriveProjectScope, redactSecrets } = require('./memory-engine.cjs');
const { recordActivation } = require('../hooks/lib/activation-telemetry.cjs');

const ROOT = path.resolve(__dirname, '..');
const MAX_CHANGED_FILES = 500;
const MAX_REL_PATH_CHARS = 300;
const SAFE_GIT_REF_RE = /^(?!-)[A-Za-z0-9._/@^~-]{1,120}$/;
const UNSAFE_PATH_CHARS_RE = /[\x00-\x1F\x7F-\x9F\p{Cf}\u{E0000}-\u{E007F}:]/u;
const WIN_RESERVED_SEG_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const GIT_SAFE_PREFIX = [
  '-c', 'core.fsmonitor=false',
  '-c', 'core.pager=cat',
  '-c', 'diff.external=',
  '-c', 'core.quotePath=false',
];
const SECRET_ENV_RE = /(?:API_KEY|TOKEN|SECRET|PASSWORD|PRIVATE_KEY|COOKIE|SESSION|^AWS_|^GITHUB_|^GH_|^OPENAI_|^ANTHROPIC_|^GEMINI_|^GOOGLE_API|^NODE_OPTIONS$|^BASH_ENV$|^ENV$|^LD_PRELOAD$|^DYLD_|^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|EXTERNAL_DIFF|SSH|SSH_COMMAND|PAGER|EDITOR|CONFIG_))/i;
// Trojan Source Bidi overrides, zero-width/invisible fillers, Unicode Tag & Variation Selectors Supplement (excludes ordinary emojis)
const TROJAN_UNICODE_RE = /[\u115F\u1160\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/u;

function sanitizeText(text, maxLen = 280) {
  return redactSecrets(String(text || ''))
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1F\x7F-\x9F\p{Cf}\u{E0000}-\u{E007F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function safeCanonical(p) {
  try { return fs.realpathSync(p); } catch { return path.resolve(p); }
}

function buildScrubbedGitEnv() {
  const clean = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (SECRET_ENV_RE.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

function assertSafeTargetDir(rawDir) {
  const input = String(rawDir || process.cwd());
  // Check sensitivity BEFORE existsSync to avoid sensitive-path existence oracles (e.g. ~/.ssh)
  const rawHit = isSensitivePath(input);
  if (rawHit) {
    throw new Error(`Blocked sensitive target directory: ${sanitizeText(rawHit, 120)}`);
  }
  const resolved = path.resolve(input);
  const resHit = isSensitivePath(resolved);
  if (resHit) {
    throw new Error(`Blocked sensitive target directory: ${sanitizeText(resHit, 120)}`);
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`Target directory does not exist: ${sanitizeText(rawDir, 120)}`);
  }
  const real = fs.realpathSync(resolved);
  const st = fs.statSync(real);
  if (!st.isDirectory()) {
    throw new Error(`Target path is not a directory: ${sanitizeText(rawDir, 120)}`);
  }
  const rootPath = path.parse(real).root;
  const homeReal = safeCanonical(os.homedir());
  if (real === rootPath || real === homeReal || homeReal.startsWith(real + path.sep)) {
    throw new Error(`Refusing broad root/home target directory: ${sanitizeText(real, 120)}`);
  }
  const realHit = isSensitivePath(real);
  if (realHit) {
    throw new Error(`Blocked sensitive target directory: ${sanitizeText(realHit, 120)}`);
  }
  return real;
}

function assertSafeGitRef(ref) {
  if (ref === undefined || ref === null || ref === '') return '';
  if (typeof ref !== 'string' || !SAFE_GIT_REF_RE.test(ref)) {
    throw new Error(`Invalid or unsafe git ref: ${sanitizeText(ref, 80)}`);
  }
  if (ref.includes('....') || ref.includes('//') || ref.startsWith('/') || ref.endsWith('/')) {
    throw new Error(`Invalid or unsafe git ref: ${sanitizeText(ref, 80)}`);
  }
  const rangeParts = ref.split(/\.{2,3}/);
  if (rangeParts.length > 2) {
    throw new Error(`Invalid or unsafe git ref: ${sanitizeText(ref, 80)}`);
  }
  for (const part of rangeParts) {
    if (!part || part.includes('..') || part.startsWith('/') || part.endsWith('/') || part.startsWith('-')) {
      throw new Error(`Invalid or unsafe git ref: ${sanitizeText(ref, 80)}`);
    }
  }
  return ref;
}

function normalizeCandidateRelPath(rawPath, targetReal) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return '';
  if (rawPath.length > MAX_REL_PATH_CHARS) return '';
  if (UNSAFE_PATH_CHARS_RE.test(rawPath)) return '';
  const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned || cleaned.startsWith('/')) return '';
  for (const seg of cleaned.split('/')) {
    if (!seg || seg === '.' || seg === '..') return '';
    if (WIN_RESERVED_SEG_RE.test(seg) || seg.endsWith('.') || seg.endsWith(' ')) return '';
  }
  const abs = path.resolve(targetReal, cleaned);
  const rel = path.relative(targetReal, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  if (rel.startsWith('.git/') || rel === '.git' || rel.startsWith('node_modules/') || rel.includes('/node_modules/')) {
    return '';
  }
  if (isSensitivePath(abs, targetReal) || isSensitivePath(rel, targetReal)) return '';
  return rel;
}

function runGitSafe(args, gitOpts) {
  return execFileSync('git', [...GIT_SAFE_PREFIX, ...args], gitOpts);
}

function remapGitRootPath(gitRootPath, gitTopReal, targetReal) {
  if (!gitRootPath || typeof gitRootPath !== 'string') return '';
  if (gitRootPath.length > MAX_REL_PATH_CHARS * 2 || UNSAFE_PATH_CHARS_RE.test(gitRootPath)) return '';
  const abs = path.resolve(gitTopReal, gitRootPath);
  const rel = path.relative(targetReal, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return normalizeCandidateRelPath(rel, targetReal);
}

function collectChangedFiles(targetReal, opts = {}) {
  const base = assertSafeGitRef(opts.base || '');

  // Explicit file list (strict fail-closed validation on EVERY element; honors explicit empty `[]`)
  if (Array.isArray(opts.files)) {
    const out = [];
    const seen = new Set();
    for (const rawFile of opts.files) {
      if (typeof rawFile !== 'string') {
        throw new Error('Every entry in files must be a string');
      }
      const rel = normalizeCandidateRelPath(rawFile, targetReal);
      if (!rel) {
        throw new Error(`Invalid, unsafe, or escaping file path: ${sanitizeText(rawFile, 120)}`);
      }
      // If file exists on disk, verify symlink does not escape targetReal or point to sensitive path
      const abs = path.resolve(targetReal, rel);
      try {
        const lst = fs.lstatSync(abs);
        if (lst.isSymbolicLink()) {
          const real = fs.realpathSync(abs);
          if (real !== targetReal && !real.startsWith(targetReal + path.sep)) {
            throw new Error(`Symlink escapes target directory: ${sanitizeText(rel, 120)}`);
          }
          if (isSensitivePath(real, targetReal)) {
            throw new Error(`Blocked sensitive symlink target: ${sanitizeText(rel, 120)}`);
          }
        }
      } catch (err) {
        if (err && /escapes target|Blocked sensitive/.test(err.message)) throw err;
      }
      if (!seen.has(rel)) {
        seen.add(rel);
        out.push(rel);
        if (out.length >= MAX_CHANGED_FILES) break;
      }
    }
    return {
      source: 'explicit',
      files: out.sort(),
      deletedFiles: [],
      truncated: opts.files.length > MAX_CHANGED_FILES,
    };
  }

  const gitOpts = {
    cwd: targetReal,
    env: buildScrubbedGitEnv(),
    encoding: 'utf8',
    timeout: 8000,
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  };

  // Resolve canonical git repo root once so subdirectory audits remap git-root-relative paths accurately
  let gitTopReal = '';
  try {
    const rawTop = runGitSafe(['rev-parse', '--show-toplevel'], gitOpts).trim();
    if (!rawTop) return { source: 'non-git', files: [], deletedFiles: [], truncated: false };
    gitTopReal = safeCanonical(rawTop);
  } catch (err) {
    const stderr = String(err && err.stderr || err && err.message || '');
    if (/not a git repository/i.test(stderr) && !base) {
      return { source: 'non-git', files: [], deletedFiles: [], truncated: false };
    }
    throw new Error(`git rev-parse failed: ${sanitizeText(stderr, 160)}`);
  }

  const found = new Set();
  const deleted = new Set();
  let source = base ? `git-diff:${base}` : 'working-tree';
  let truncated = false;
  const addGitPath = (rawGitPath, isDeleted = false) => {
    const rel = remapGitRootPath(rawGitPath, gitTopReal, targetReal);
    if (!rel) return;
    if (found.size >= MAX_CHANGED_FILES) {
      truncated = true;
      return;
    }
    found.add(rel);
    if (isDeleted) deleted.add(rel);
  };

  // 1. Base ref diff (including deletions 'D' so deleted auth/security/CI/tests are audited!)
  if (base) {
    try {
      const diffRaw = runGitSafe(['diff', '--name-status', '--diff-filter=ACMRD', '-z', base, '--', '.'], gitOpts);
      const tokens = diffRaw.split('\0');
      for (let i = 0; i < tokens.length; i++) {
        const status = tokens[i];
        if (!status) continue;
        if (status.startsWith('R') || status.startsWith('C')) {
          const nextDest = tokens[i + 2];
          if (nextDest) addGitPath(nextDest, false);
          i += 2;
        } else {
          const nextPath = tokens[i + 1];
          if (nextPath) addGitPath(nextPath, status === 'D');
          i += 1;
        }
      }
    } catch (err) {
      throw new Error(`git diff against "${base}" failed: ${sanitizeText(err.stderr || err.message, 160)}`);
    }
  }

  // 2. Working-tree changes (staged, unstaged, untracked non-ignored, and deletions scoped to '.')
  try {
    const statusRaw = runGitSafe(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'], gitOpts);
    const tokens = statusRaw.split('\0');
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok || tok.length < 4) continue;
      const xy = tok.slice(0, 2);
      const p1 = tok.slice(3);
      if (xy.includes('R') || xy.includes('C')) {
        addGitPath(p1, false);
        i++;
      } else {
        addGitPath(p1, xy.includes('D'));
      }
    }
  } catch (err) {
    throw new Error(`git status failed: ${sanitizeText(err.stderr || err.message, 160)}`);
  }

  // 3. If working tree has ZERO changes (including zero deletions) & no explicit base, fall back to latest commit
  if (found.size === 0 && !base) {
    try {
      const headDiff = runGitSafe(['diff', '--name-status', '--diff-filter=ACMRD', '-z', 'HEAD~1', 'HEAD', '--', '.'], gitOpts);
      const tokens = headDiff.split('\0');
      for (let i = 0; i < tokens.length; i++) {
        const status = tokens[i];
        if (!status) continue;
        if (status.startsWith('R') || status.startsWith('C')) {
          const nextDest = tokens[i + 2];
          if (nextDest) addGitPath(nextDest, false);
          i += 2;
        } else {
          const nextPath = tokens[i + 1];
          if (nextPath) addGitPath(nextPath, status === 'D');
          i += 1;
        }
      }
      if (found.size > 0) source = 'last-commit';
    } catch {
      // Single-commit repo or unborn HEAD — fall back to diff-tree --root of HEAD scoped to '.'
      try {
        const treeFiles = runGitSafe(['diff-tree', '--root', '--no-commit-id', '--name-only', '--diff-filter=ACMRD', '-r', '-z', 'HEAD', '--', '.'], gitOpts);
        for (const entry of treeFiles.split('\0')) addGitPath(entry, false);
        if (found.size > 0) source = 'initial-commit';
      } catch {}
    }
  }

  return {
    source,
    files: [...found].sort(),
    deletedFiles: [...deleted].sort(),
    truncated,
  };
}

function classifyChangedFiles(files) {
  const tags = new Set();
  const byTag = Object.create(null);
  const addTag = (tag, file) => {
    tags.add(tag);
    if (!byTag[tag]) byTag[tag] = [];
    byTag[tag].push(file);
  };

  let codeFileCount = 0;
  let nonDocFileCount = 0;

  for (const file of files) {
    const lower = file.toLowerCase();
    const isDoc = /\.(?:md|mdx|txt|rst)$/i.test(lower);
    const isTest = /(?:^|\/)(?:tests?|__tests__|spec|e2e)\//.test(lower) || /\.(?:test|spec)\.[a-z0-9]+$/i.test(lower);
    const isCode = /\.(?:js|cjs|mjs|ts|tsx|jsx|py|go|rs|java|kt|rb|php|sql|prisma|css|scss|less|html|htm|vue|svelte|astro|sh|bash|ya?ml|toml|json|jsonc)$/i.test(lower)
      || /(?:^|\/)dockerfile(?:\.[a-z0-9_-]+)?$/i.test(lower);

    if (isDoc) {
      addTag('docs', file);
      continue;
    }
    if (isTest) addTag('tests', file);
    nonDocFileCount++;
    if (isCode && !isTest) codeFileCount++;

    if (/(?:^|\/)(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|pyproject\.toml|cargo\.(?:toml|lock)|go\.(?:mod|sum))$/i.test(lower)) {
      addTag('deps', file);
    }
    const isFeFile = /\.(?:tsx|jsx|css|scss|less|html|htm|vue|svelte|astro)$/i.test(lower)
      || /(?:^|\/)(?:components|pages|views|styles|frontend)\//.test(lower);
    if (isFeFile) {
      addTag('fe', file);
    }
    if (/\.(?:ts|tsx)$/i.test(lower) || /(?:^|\/)tsconfig(?:\.[^/]+)?\.json$/i.test(lower)) {
      addTag('ts_types', file);
    }
    if (/\.(?:sql|prisma)$/i.test(lower) || /(?:^|\/)(?:migrations?|prisma|drizzle)\//.test(lower) || /schema\.(?:sql|prisma|ts|js)$/i.test(lower)) {
      addTag('db', file);
    }
    if (/(?:^|\/)wrangler\.(?:toml|jsonc?)$/i.test(lower) || /(?:cloudflare|durable[-_]?object|worker)/i.test(lower)) {
      addTag('cloudflare', file);
    }
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(lower)) {
      addTag('gha_ci', file);
    }
    if (/(?:^|\/)(?:dockerfile(?:\.[a-z0-9_-]+)?|docker-compose\.ya?ml|\.gitlab-ci\.yml|nginx[^/]*\.conf|haproxy\.cfg)$/i.test(lower)
      || /(?:^|\/)(?:k8s|helm|terraform|infra|nginx)\//.test(lower)) {
      addTag('devops', file);
    }
    if (/(?:payment|stripe|vietqr|sepay|checkout|billing|webhook|wallet|ledger|invoice)/i.test(lower)) {
      addTag('payment', file);
    }
    if (/(?:^|\/)(?:auth|security|rbac|acl|oauth|jwt|crypto|session|cookie|guard|policy|permission|sanitizer|redact)/i.test(lower)
      || /(?:auth|security|rbac|oauth|jwt|webhook|guard)\.[a-z0-9]+$/i.test(lower)) {
      addTag('auth_security', file);
    }
    if (/^hooks\//.test(lower)
      || /^scripts\/(?:mcp-server|gate-runner|memory-engine|intent-router|daily-improve|audit-diff|installer|absorb-audit|doctor)\.cjs$/i.test(lower)
      || /^bin\/harness$/i.test(lower)) {
      addTag('hooks_runtime', file);
    }
    if (/(?:^|\/)(?:api|routes?|controllers?|services?|server|backend|handlers?|middleware)\//.test(lower)
      || (!isTest && !isFeFile && /\.(?:js|cjs|mjs|ts|py|go|rs|php|rb)$/i.test(lower))) {
      if (!/\.(?:tsx|jsx|css|scss|html)$/i.test(lower)) addTag('be', file);
    }
    if (/(?:mcp|agent|rag|llm|prompt|cognee|graphify|embedding|vector)/i.test(lower)) {
      addTag('ai_mcp', file);
    }
    if (/(?:polars|etl|parquet|duckdb|remotion|ffmpeg|media)/i.test(lower)) {
      addTag('data_etl', file);
    }
    if (/(?:seo|sitemap|robots|humanizer|copywriting|landing)/i.test(lower)) {
      addTag('growth_seo', file);
    }
  }

  return {
    tags: [...tags].sort(),
    byTag,
    codeFileCount,
    nonDocFileCount,
    totalFiles: files.length,
  };
}

function existingPlaybooks(relPaths) {
  const out = [];
  const seen = new Set();
  for (const rel of relPaths) {
    if (seen.has(rel)) continue;
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) {
      seen.add(rel);
      out.push(rel);
    }
  }
  return out;
}

function computeAuditPlan(classified, targetReal) {
  const tagSet = new Set(classified.tags);
  const hasCodeChanges = classified.nonDocFileCount > 0;
  const activeDomains = ['fe', 'be', 'db', 'devops', 'gha_ci', 'cloudflare', 'auth_security', 'payment', 'ai_mcp', 'data_etl', 'growth_seo']
    .filter((d) => tagSet.has(d));

  const highRiskTouch =
    tagSet.has('auth_security') ||
    tagSet.has('payment') ||
    tagSet.has('db') ||
    tagSet.has('cloudflare') ||
    tagSet.has('hooks_runtime') ||
    tagSet.has('gha_ci') ||
    tagSet.has('devops') ||
    tagSet.has('ai_mcp');

  let auditTier = 'tier-0';
  if (!hasCodeChanges) {
    auditTier = 'tier-0';
  } else if (classified.codeFileCount >= 6 || activeDomains.length >= 2 || highRiskTouch) {
    auditTier = 'tier-2';
  } else if (classified.codeFileCount >= 3 || tagSet.has('fe') || tagSet.has('be') || tagSet.has('data_etl') || tagSet.has('growth_seo')) {
    auditTier = 'tier-1';
  }

  const requiredVerifiers = [];
  if (auditTier === 'tier-2') {
    requiredVerifiers.push('code-reviewer', 'security-auditor');
    if (tagSet.has('fe')) requiredVerifiers.push('ui-qa');
  } else if (auditTier === 'tier-1') {
    requiredVerifiers.push('code-reviewer');
    if (tagSet.has('fe')) requiredVerifiers.push('ui-qa');
  }

  const specialists = new Set(requiredVerifiers);
  if (tagSet.has('fe')) specialists.add('frontend-engineer');
  if (tagSet.has('be') || tagSet.has('payment') || tagSet.has('ai_mcp') || tagSet.has('hooks_runtime')) specialists.add('backend-architect');
  if (tagSet.has('db')) specialists.add('database-optimizer');
  if (tagSet.has('devops') || tagSet.has('gha_ci') || tagSet.has('cloudflare')) specialists.add('devops-automator');
  if (tagSet.has('data_etl')) specialists.add('media-producer');
  if (tagSet.has('growth_seo')) specialists.add('growth-strategist');
  if (tagSet.has('tests') || (hasCodeChanges && !tagSet.has('tests'))) specialists.add('tester');
  if (tagSet.has('docs') && !hasCodeChanges) specialists.add('docs-manager');

  // Mandatory allowlisted read-only scanners selected deterministically from diff tags
  const scanners = [];
  const addScanner = (scriptId, args, reason) => {
    if (scanners.some((s) => s.scriptId === scriptId)) return;
    scanners.push({ scriptId, args, reason });
  };

  const isKitSelfRepo = safeCanonical(targetReal) === safeCanonical(ROOT);
  if (hasCodeChanges) {
    addScanner('pstack-hygiene-gate', ['--json', '--strict'], 'Agent-memory hygiene (suppressions, orphan TODOs, prose bloat, fragmentation)');
  }
  if (tagSet.has('deps') || tagSet.has('auth_security') || tagSet.has('hooks_runtime') || tagSet.has('cloudflare') || auditTier === 'tier-2') {
    addScanner('ecc-ioc-scan', ['--json'], 'Offline supply-chain malware & compromised package IOC scan');
  }
  if (tagSet.has('fe')) {
    addScanner('sloplint', ['--json', '--tier', 'floor'], 'Anti-AI-slop static HTML/CSS/JSX/TSX design check (floor tier)');
    addScanner('motion-verify', [], '60fps GPU-composited motion & prefers-reduced-motion check');
  }
  if (tagSet.has('cloudflare')) {
    addScanner('cf-audit-advise', ['--skip-symlinks'], 'Cloudflare security audit framework & attack-class advisor');
  }
  if (tagSet.has('gha_ci')) {
    addScanner('ecc-workflow-security', [], 'GitHub Actions workflow security audit (pull_request_target, id-token, checkout)');
  }
  if (tagSet.has('devops')) {
    addScanner('devops-gate', [], 'Dockerfile & CI/CD hardening gate');
  }
  if (tagSet.has('db')) {
    addScanner('db-gate', [], 'SQL / migration / RLS / pagination gate');
  }
  if (tagSet.has('payment')) {
    addScanner('payment-check', [], 'Payment HMAC, integer-money & atomic balance verifier');
  }
  if (tagSet.has('ai_mcp')) {
    addScanner('codemode-mcp-gate', [], 'MCP config secret / tool-bloat / shell-SQL exposure audit');
  }
  if (tagSet.has('data_etl') && (classified.byTag.data_etl || []).some((f) => f.endsWith('.py'))) {
    addScanner('polars-check', [], 'Polars eager OOM & schema safety audit');
  }
  if (tagSet.has('growth_seo') && tagSet.has('fe')) {
    addScanner('seo-audit-check', [], 'Deterministic SEO & AEO HTML/metadata audit');
  }
  if ((tagSet.has('auth_security') || tagSet.has('payment')) && !isKitSelfRepo) {
    addScanner('security-gate', [], 'OWASP & secret-hygiene verifier gate');
  }
  if (tagSet.has('be') && !isKitSelfRepo && fs.existsSync(path.join(targetReal, 'src'))) {
    addScanner('clean-arch-gate', ['--json'], 'Clean Architecture & DDD boundary gate');
  }

  // Exact verified-on-disk Review Lenses & Security/UI Playbooks per Verifier Role
  const crCandidates = [];
  if (hasCodeChanges) {
    crCandidates.push(
      'workflows/harness-review/references/ecc-lenses/silent-failure-hunter.md',
      'workflows/harness-review/references/pstack/blast-radius/SKILL.md',
      'workflows/harness-review/references/ecc-lenses/pr-test-analyzer.md'
    );
  }
  if (tagSet.has('ts_types')) crCandidates.push('workflows/harness-review/references/ecc-lenses/type-design-analyzer.md');
  if (tagSet.has('db') || tagSet.has('be') || tagSet.has('data_etl')) {
    crCandidates.push('workflows/harness-review/references/ecc-lenses/performance-optimizer.md');
  }
  const beDbFiles = [...(classified.byTag.be || []), ...(classified.byTag.db || [])];
  const isBulkOrMigration =
    beDbFiles.some((f) => /(?:bulk|upload|import|export|queue|worker|excel|xlsx|csv|migration|batch)/i.test(f)) ||
    (classified.byTag.db || []).some((f) => /(?:^|\/)migrations?\//i.test(f));
  if (isBulkOrMigration) {
    crCandidates.push('skills/domains/harness-be/references/enterprise-sa/large-data-queue-last-and-bulk-io.md');
  }
  if (tagSet.has('docs') || tagSet.has('hooks_runtime')) {
    crCandidates.push('workflows/harness-review/references/ecc-lenses/comment-analyzer.md');
  }

  const secCandidates = [];
  if (auditTier === 'tier-2' || highRiskTouch) {
    secCandidates.push(
      'skills/core/security-floor/SKILL.md',
      'skills/domains/harness-security/references/ecc-security/the-security-guide.md'
    );
  }
  if (tagSet.has('auth_security')) {
    secCandidates.push(
      'skills/domains/harness-security/references/claude-red/skills/auth/offensive-jwt.md',
      'skills/domains/harness-security/references/claude-red/skills/web/offensive-idor.md'
    );
  }
  if (tagSet.has('be') || tagSet.has('payment')) {
    secCandidates.push(
      'skills/domains/harness-security/references/claude-red/skills/api/offensive-api-security.md',
      'skills/domains/harness-security/references/claude-red/skills/web/offensive-race-condition.md'
    );
  }
  if (tagSet.has('hooks_runtime')) {
    secCandidates.push(
      'skills/domains/harness-security/references/claude-red/skills/exploit-dev/offensive-toctou.md',
      'skills/domains/harness-security/references/ecc-security/agent-security-hardening/SKILL.md'
    );
  }
  if (tagSet.has('cloudflare')) {
    secCandidates.push('skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/SKILL.md');
  }
  if (tagSet.has('gha_ci') || tagSet.has('devops')) {
    secCandidates.push(
      'skills/domains/harness-security/references/claude-red/skills/cicd/offensive-cicd-pipeline.md',
      'skills/domains/harness-security/references/claude-red/skills/container/offensive-container-escape.md'
    );
  }
  const devopsAuthFiles = [...(classified.byTag.devops || []), ...(classified.byTag.auth_security || [])];
  const bePaymentFiles = [...(classified.byTag.be || []), ...(classified.byTag.payment || [])];
  if (
    devopsAuthFiles.some((f) => /(?:nginx|firewall|vlan|vneid|mtls|hmac|webhook|docker|infra|k8s|terraform)/i.test(f)) ||
    bePaymentFiles.some((f) => /(?:nginx|firewall|vlan|vneid|mtls|hmac|webhook)/i.test(f))
  ) {
    secCandidates.push('skills/domains/harness-devops/references/enterprise-network-vn-compliance.md');
  }
  if (tagSet.has('db')) {
    secCandidates.push('skills/domains/harness-security/references/claude-red/skills/web/offensive-sqli.md');
  }
  if (tagSet.has('fe')) {
    secCandidates.push('skills/domains/harness-security/references/claude-red/skills/web/offensive-xss.md');
  }
  if (tagSet.has('ai_mcp')) {
    secCandidates.push('skills/domains/harness-security/references/claude-red/skills/ai/offensive-ai-security.md');
  }
  if (tagSet.has('deps')) {
    secCandidates.push('skills/domains/harness-security/references/claude-red/skills/supply-chain/offensive-supply-chain.md');
  }

  const uiCandidates = [];
  if (tagSet.has('fe')) {
    uiCandidates.push(
      'skills/domains/harness-fe/references/unslop/SKILL.md',
      'skills/domains/harness-fe/references/taste-skill/SKILL.md',
      'skills/domains/harness-fe/references/ecc-fe/a11y-architect.md'
    );
  }

  return {
    auditTier,
    requiredVerifiers,
    recommendedSpecialists: [...specialists].sort(),
    selectedScanners: scanners,
    requiredPlaybooks: {
      'code-reviewer': existingPlaybooks(crCandidates),
      'security-auditor': existingPlaybooks(secCandidates),
      'ui-qa': existingPlaybooks(uiCandidates),
    },
  };
}

/**
 * FD-safe (O_NOFOLLOW | O_NONBLOCK + fstatSync) Trojan Source Bidi / invisible smuggling scanner
 * scoped strictly to changed files (including Markdown/agent instruction files).
 */
function scanChangedFilesUnicode(targetReal, files) {
  const start = Date.now();
  const hits = [];
  let scanned = 0;
  const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);

  for (const rel of files) {
    const abs = path.resolve(targetReal, rel);
    let fd = -1;
    try {
      const lst = fs.lstatSync(abs);
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 2 * 1024 * 1024) continue;
      const real = fs.realpathSync(abs);
      if (!real.startsWith(targetReal + path.sep) || isSensitivePath(real, targetReal)) continue;

      fd = fs.openSync(real, openFlags);
      const fst = fs.fstatSync(fd);
      if (!fst.isFile() || fst.size > 2 * 1024 * 1024) continue;

      scanned++;
      const buf = Buffer.allocUnsafe(fst.size);
      let offset = 0;
      while (offset < fst.size) {
        const n = fs.readSync(fd, buf, offset, fst.size - offset, offset);
        if (n <= 0) break;
        offset += n;
      }
      const text = buf.toString('utf8', 0, offset);
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (TROJAN_UNICODE_RE.test(lines[i])) {
          hits.push(`${sanitizeText(rel, 120)}:${i + 1}`);
          if (hits.length >= 10) break;
        }
      }
      if (hits.length >= 10) break;
    } catch {
      // Deleted or unreadable file safely skipped
    } finally {
      if (fd >= 0) {
        try { fs.closeSync(fd); } catch {}
      }
    }
  }
  const ok = hits.length === 0;
  return {
    scriptId: 'diff-unicode-bidi',
    reason: 'Diff-scoped FD-safe Trojan Source Bidi / zero-width / Unicode tag smuggling check',
    ok,
    skipped: false,
    exitCode: ok ? 0 : 1,
    durationMs: Date.now() - start,
    summary: ok
      ? `Clean (${scanned} changed file(s) scanned, 0 Bidi/invisible smuggling chars)`
      : sanitizeText(`Trojan Source / invisible Unicode detected at: ${hits.join(', ')}`, 280),
  };
}

/**
 * Normalize `sloplint --json --tier floor` output identically to `gate-runner.cjs` `runDomainFe`:
 * ignore Hallmark-only Gate 20 on non-Hallmark projects and treat exit-2 "no FE files" cleanly.
 */
function normalizeSloplintResult(res) {
  const stdoutText = typeof res._stdout === 'string' ? res._stdout : String(res.output || '');
  const rawOutput = String(res.output || '');
  if (!res.ok && res.exitCode === 2 && /no \.html, \.css/i.test(rawOutput)) {
    return { ok: true, exitCode: 0, summary: 'No FE UI files (.html/.css/.jsx/.tsx/.vue/.svelte/.astro) matched by sloplint' };
  }
  let parsed = null;
  try {
    const jsonStart = stdoutText.indexOf('{');
    const jsonEnd = stdoutText.lastIndexOf('}');
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      parsed = JSON.parse(stdoutText.slice(jsonStart, jsonEnd + 1));
    }
  } catch {}
  if (parsed && Array.isArray(parsed.findings)) {
    const filesCount = parsed.summary && typeof parsed.summary.files === 'number' ? parsed.summary.files : 0;
    const blocking = parsed.findings.filter(
      (f) => f && (f.grade === 'FAIL' || f.grade === 'REFLEX') && String(f.gate) !== '20'
    );
    if (blocking.length === 0) {
      const warns = parsed.summary && typeof parsed.summary.warns === 'number' ? parsed.summary.warns : 0;
      const warnSuffix = warns > 0 ? `, ${warns} advisory warn(s)` : '';
      return { ok: true, exitCode: 0, summary: `Clean (${filesCount} FE file(s) scanned, 0 floor violations${warnSuffix})` };
    }
    const preview = blocking
      .slice(0, 4)
      .map((b) => `[gate ${b.gate}] ${sanitizeText(b.file, 80)}:${Number(b.line) || 0} ${sanitizeText(b.evidence, 80)}`)
      .join('; ');
    return {
      ok: false,
      exitCode: 1,
      summary: sanitizeText(`${blocking.length} sloplint violation(s): ${preview}`, 280),
    };
  }
  return {
    ok: Boolean(res.ok),
    exitCode: typeof res.exitCode === 'number' ? res.exitCode : (res.ok ? 0 : 1),
    summary: sanitizeText(rawOutput, 280) || 'ok',
  };
}

function summarizeScannerOutput(raw) {
  const clean = sanitizeText(raw, 280);
  return clean || 'ok';
}

function buildAuditCaseBrief(report) {
  const safeFiles = report.changedFiles.slice(0, 20).map((f) => sanitizeText(f, 120));
  const lines = [
    `[Audit-Diff Evidence Bundle] tier=${report.auditTier} | source=${sanitizeText(report.diffSource, 80)} | files=${report.changedFiles.length} | scanners=${report.scannersPassed ? 'ALL_PASS' : `${report.failedScanners.length}_FAILED`}`,
    `Changed files (${report.changedFiles.length}${report.truncated ? ', truncated' : ''}): ${safeFiles.join(', ')}${report.changedFiles.length > 20 ? ` (+${report.changedFiles.length - 20} more)` : ''}`,
    `Risk tags: ${report.tags.join(', ') || 'none'} | Required verifiers: ${report.requiredVerifiers.join(', ') || 'none (tier-0)'}`,
  ];
  if (report.deletedFiles && report.deletedFiles.length > 0) {
    lines.push(`Deleted files (${report.deletedFiles.length}): ${report.deletedFiles.slice(0, 10).map((f) => sanitizeText(f, 120)).join(', ')}`);
  }

  if (report.executedScanners.length > 0) {
    lines.push('Executed deterministic scanners:');
    for (const s of report.executedScanners) {
      const badge = s.skipped ? 'PLAN' : (s.ok ? 'PASS' : 'FAIL');
      lines.push(`  - [${badge}] ${s.scriptId} (exit=${s.exitCode}, ${s.durationMs}ms): ${sanitizeText(s.summary, 240)}`);
    }
  }

  for (const role of ['code-reviewer', 'security-auditor', 'ui-qa']) {
    const pbs = report.requiredPlaybooks[role] || [];
    if (pbs.length > 0) {
      lines.push(`Mandatory playbooks for ${role} (MUST read_file before PASS):`);
      for (const pb of pbs) lines.push(`  - ${pb}`);
    }
  }

  return lines.join('\n');
}

function runAuditDiff(rawTargetDir, opts = {}) {
  const targetReal = assertSafeTargetDir(rawTargetDir || process.cwd());
  const diff = collectChangedFiles(targetReal, { base: opts.base, files: opts.files });
  const classified = classifyChangedFiles(diff.files);
  const plan = computeAuditPlan(classified, targetReal);

  const executedScanners = [];
  const failedScanners = [];

  // Always check changed files (including Markdown/agent docs!) for Trojan Source Bidi/invisible Unicode smuggling
  if (diff.files.length > 0) {
    if (opts.planOnly) {
      executedScanners.push({
        scriptId: 'diff-unicode-bidi',
        reason: 'Diff-scoped FD-safe Trojan Source Bidi / zero-width / Unicode tag smuggling check',
        ok: true,
        skipped: true,
        exitCode: 0,
        durationMs: 0,
        summary: 'plan-only (not executed)',
      });
    } else {
      const uni = scanChangedFilesUnicode(targetReal, diff.files);
      executedScanners.push(uni);
      if (!uni.ok) failedScanners.push(uni.scriptId);
    }
  }

  for (const sc of plan.selectedScanners) {
    if (opts.planOnly) {
      executedScanners.push({
        scriptId: sc.scriptId,
        reason: sc.reason,
        ok: true,
        skipped: true,
        exitCode: 0,
        durationMs: 0,
        summary: 'plan-only (not executed)',
      });
      continue;
    }
    try {
      const isSloplint = sc.scriptId === 'sloplint';
      const res = runAllowlistedScript(sc.scriptId, sc.args, {
        cwd: targetReal,
        timeout: Number(opts.timeout) || 30_000,
        ...(isSloplint ? { captureStdout: true, maxBuffer: 10 * 1024 * 1024 } : {}),
      });
      const norm = isSloplint
        ? normalizeSloplintResult(res)
        : {
            ok: Boolean(res.ok),
            exitCode: typeof res.exitCode === 'number' ? res.exitCode : (res.ok ? 0 : 1),
            summary: summarizeScannerOutput(res.output),
          };
      delete res._stdout;
      const entry = {
        scriptId: sc.scriptId,
        reason: sc.reason,
        ok: norm.ok,
        skipped: false,
        exitCode: norm.exitCode,
        durationMs: Number(res.durationMs) || 0,
        summary: norm.summary,
      };
      executedScanners.push(entry);
      if (!entry.ok) failedScanners.push(sc.scriptId);
      if (!opts.skipTelemetry) {
        try {
          recordActivation({
            op: 'script_run',
            harness: opts.harness || 'audit-diff',
            repo: deriveProjectScope(targetReal),
            attrs: { scriptId: sc.scriptId, exitCode: entry.exitCode },
          });
        } catch {}
      }
    } catch (err) {
      const entry = {
        scriptId: sc.scriptId,
        reason: sc.reason,
        ok: false,
        skipped: false,
        exitCode: 1,
        durationMs: 0,
        summary: sanitizeText(err.message, 220),
      };
      executedScanners.push(entry);
      failedScanners.push(sc.scriptId);
    }
  }

  const scannersPassed = failedScanners.length === 0;
  const report = {
    ok: !opts.strict || scannersPassed,
    scannersPassed,
    targetDir: targetReal,
    scope: deriveProjectScope(targetReal),
    diffSource: diff.source,
    truncated: diff.truncated,
    changedFiles: diff.files,
    deletedFiles: diff.deletedFiles,
    tags: classified.tags,
    auditTier: plan.auditTier,
    requiredVerifiers: plan.requiredVerifiers,
    recommendedSpecialists: plan.recommendedSpecialists,
    requiredPlaybooks: plan.requiredPlaybooks,
    executedScanners,
    failedScanners,
  };
  report.caseBrief = buildAuditCaseBrief(report);
  return report;
}

function printAuditDiffReport(rep) {
  const badge = rep.scannersPassed ? 'PASS' : `${rep.failedScanners.length} FAIL`;
  console.log(`=== Harness Audit-Diff (${badge} | tier=${rep.auditTier} | source=${sanitizeText(rep.diffSource, 80)} | files=${rep.changedFiles.length}) ===`);
  console.log(`  • Target:       ${sanitizeText(rep.targetDir, 180)} (scope: ${sanitizeText(rep.scope, 64)})`);
  console.log(`  • Risk tags:    ${rep.tags.join(', ') || 'none'}`);
  console.log(`  • Verifiers:    ${rep.requiredVerifiers.join(', ') || 'none (tier-0)'}`);
  console.log(`  • Specialists:  ${rep.recommendedSpecialists.join(', ') || 'none'}`);

  if (rep.executedScanners.length > 0) {
    console.log('\n--- Mandatory Scanners (Diff-Matched) ---');
    for (const s of rep.executedScanners) {
      const icon = s.skipped ? 'PLAN' : (s.ok ? 'PASS' : 'FAIL');
      console.log(`  [${icon}] ${s.scriptId.padEnd(24)} (${s.durationMs}ms, exit=${s.exitCode}) — ${sanitizeText(s.summary, 240)}`);
    }
  } else {
    console.log('\n--- Mandatory Scanners ---\n  (none — no files changed)');
  }

  const anyPb = ['code-reviewer', 'security-auditor', 'ui-qa'].some((r) => (rep.requiredPlaybooks[r] || []).length > 0);
  if (anyPb) {
    console.log('\n--- Mandatory Playbooks & Lenses (Verified on Disk) ---');
    for (const role of ['code-reviewer', 'security-auditor', 'ui-qa']) {
      const list = rep.requiredPlaybooks[role] || [];
      if (list.length === 0) continue;
      console.log(`  ${role}:`);
      for (const pb of list) console.log(`    - ${pb}`);
    }
  }
}

function runAuditDiffCli(rawArgs) {
  let values;
  let positionals;
  try {
    const parsed = parseArgs({
      args: rawArgs,
      allowPositionals: true,
      strict: true,
      options: {
        base: { type: 'string' },
        json: { type: 'boolean', default: false },
        strict: { type: 'boolean', default: false },
        'plan-only': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (err) {
    console.error(`[FAIL] ${sanitizeText(err.message, 180)}`);
    return 2;
  }

  if (values.help) {
    console.log([
      'Usage: harness audit-diff [target-dir] [--base <git-ref>] [--plan-only] [--json] [--strict] [-h|--help]',
      '',
      'Deterministic Diff-Driven Audit Orchestrator:',
      '  1. Inspects git working tree / diff against --base <ref> (or latest commit if clean)',
      '  2. Classifies changed files across domains & risk classes (fe, be, payment, auth, db, cloudflare, gha_ci, devops, ai_mcp, hooks)',
      '  3. Automatically executes the exact allowlisted read-only scanners matching the diff',
      '  4. Outputs exact verified-on-disk playbooks/lenses, required verifiers & ready Case Brief for code-reviewer/security-auditor/ui-qa',
    ].join('\n'));
    return 0;
  }

  if (positionals.length > 1) {
    console.error(`[FAIL] Unexpected extra positional arguments: ${sanitizeText(positionals.slice(1).join(' '), 120)}`);
    return 2;
  }

  let report;
  try {
    report = runAuditDiff(positionals[0] || process.cwd(), {
      base: values.base,
      planOnly: values['plan-only'],
      strict: values.strict,
    });
  } catch (err) {
    console.error(`[FAIL] ${sanitizeText(err.message, 180)}`);
    return 2;
  }

  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printAuditDiffReport(report);
  }
  return report.ok ? 0 : 1;
}

if (require.main === module) {
  process.exit(runAuditDiffCli(process.argv.slice(2)));
}

module.exports = {
  runAuditDiff,
  runAuditDiffCli,
  collectChangedFiles,
  classifyChangedFiles,
  computeAuditPlan,
  normalizeSloplintResult,
  assertSafeTargetDir,
  assertSafeGitRef,
  normalizeCandidateRelPath,
};
