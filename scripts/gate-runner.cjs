'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { findBin } = require('./check-clis.cjs');
const { checkCommitProgressSync } = require('../hooks/lib/progress-sync.cjs');
const { sanitizeAndRedact } = require('./memory-engine.cjs');
const { isSensitivePath, resolveNearestRealpath } = require('../hooks/lib/security.cjs');

const ROOT = path.resolve(__dirname, '..');
const AST_GREP_CONFIG = path.join(ROOT, 'rules', 'ast-grep', 'sgconfig.yml');
const GITLEAKS_CONFIG = path.join(ROOT, 'rules', 'gitleaks.toml');
const OSV_CONFIG = path.join(ROOT, 'rules', 'osv-scanner.toml');

const BLOCKED_SCRIPT_FLAGS = [
  '--html', '--persist', '--output-dir', '--out', '-o',
  '--yes', '-y', '--fetch-sources', '--accept-symlinks', '--write', '--fix',
  '--before', '--kept', '--render', '--url', '--force', '--approve', '--reverify',
  '--claim', '--release', '--bind', '--shell', '--cleanup', '--compare-run',
  '--refresh-pricing', '--export-dir', '--cache-dir', '--allow-outside', '--unsafe-open',
];
// Blocks argparse prefix abbreviations (--pe, --outp, --htm...) and attached short flags (-o/tmp, -y...)
const BLOCKED_FLAG_PREFIX_RE = /^(?:-(?:o|y)|--(?:html|pe|per|pers|out|yes|fetch|accept|write|fix|page|before|kept|render|url|force|approve|reverify|claim|release|bind|shell|cleanup|compare-run|refresh-pricing|export-dir|cache-dir|allow-outside|unsafe-open))/i;

const ALLOWLISTED_SCRIPTS = {
  'inspect-pr-checks': {
    domain: 'devops',
    runtime: 'python3',
    relPath: 'skills/domains/harness-devops/references/gh-fix-ci/scripts/inspect_pr_checks.py',
    description: 'Inspect failing GitHub Actions PR checks and extract failure logs (read-only)',
  },
  'fetch-pr-comments': {
    domain: 'review',
    runtime: 'python3',
    relPath: 'workflows/harness-review/references/gh-address-comments/scripts/fetch_comments.py',
    description: 'Fetch GitHub PR review threads via GraphQL for structured resolution (read-only)',
  },
  'audit-extract': {
    domain: 'research',
    runtime: 'python3',
    relPath: 'skills/core/power-tools/references/audit-session-metrics/scripts/audit-extract.py',
    description: 'Extract deterministic agent session metrics JSON digest (read-only)',
  },
  'ui-ux-search': {
    domain: 'fe',
    runtime: 'python3',
    relPath: 'skills/domains/harness-fe/references/ui-ux-pro-max/scripts/search.py',
    description: 'Search 15 UI/UX design-system intelligence CSV databases (read-only)',
    allowedFlags: new Set(['-d', '--domain', '-s', '--stack', '-n', '--max-results', '--json', '-ds', '--design-system', '-p', '--project-name', '-f', '--format', '-h', '--help']),
  },
  'threejs-search': {
    domain: 'fe',
    runtime: 'python3',
    relPath: 'skills/domains/harness-fe/references/threejs/scripts/search.py',
    description: 'Search Three.js API & example catalog CSVs (read-only)',
  },
  'validate-harness': {
    domain: 'init',
    runtime: 'node',
    relPath: 'workflows/harness-init/scripts/validate-harness.mjs',
    description: '5-subsystem structural harness readiness scorer (read-only JSON/text)',
  },
  'cf-audit-advise': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/advise.cjs',
    description: 'Cloudflare Security Audit attack-class & framework advisor (read-only)',
    allowedFlags: new Set(['--skip-symlinks', '--repo', '--json', '-h', '--help']),
    dirFlags: new Set(['--repo']),
  },
  'cf-audit-deps': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/deps/scan-deps.cjs',
    description: 'Cloudflare Security Audit dependency manifest & lockfile analyzer (read-only)',
  },
  'vn-humanizer-check': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/growth-seo-cro/scripts/vn-humanizer-check.mjs',
    description: 'Vietnamese anti-AI-slop naturalness & rhythm verifier (read-only)',
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : ['--self-check']),
  },
  'seo-audit-check': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/growth-seo-cro/scripts/seo-audit-check.mjs',
    description: 'Deterministic SEO & AEO HTML/metadata audit check (read-only)',
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'remotion-verify': {
    domain: 'data',
    runtime: 'node',
    relPath: 'skills/domains/harness-data/references/media-studio/scripts/vendor/remotion-director-verify.cjs',
    description: 'Verify Remotion craft rules and project Remotion dependencies (read-only)',
  },
  'agent-reach-audit': {
    domain: 'mmo',
    runtime: 'node',
    relPath: 'skills/domains/harness-mmo/references/agent-reach/scripts/agent-reach-audit.cjs',
    description: 'Verify Agent-Reach CLI & multi-platform skill integrity (read-only)',
  },
  'payment-check': {
    domain: 'be',
    runtime: 'node',
    relPath: 'skills/domains/harness-be/references/payment-vietqr-stripe/scripts/payment-check.mjs',
    description: 'Deterministic payment HMAC, integer-money, and atomic-balance verifier (read-only)',
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'db-gate': {
    domain: 'db',
    runtime: 'node',
    relPath: 'skills/domains/harness-db/references/db-sql-tuning/scripts/db-gate.mjs',
    description: 'Deterministic SQL, migration, RLS, and pagination gate (read-only)',
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'devops-gate': {
    domain: 'devops',
    runtime: 'node',
    relPath: 'skills/domains/harness-devops/references/cloudflare-docker-deploy/scripts/devops-gate.mjs',
    description: 'Deterministic Dockerfile & CI/CD hardening gate (read-only)',
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'security-gate': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/owasp-defense/scripts/security-gate.mjs',
    description: 'Deterministic OWASP & secret-hygiene verifier gate (read-only)',
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'sloplint': {
    domain: 'fe',
    runtime: 'node',
    relPath: 'skills/domains/harness-fe/references/hallmark-themes/vendor/scripts/sloplint.mjs',
    description: 'Static anti-AI-slop HTML/CSS/JSX/TSX design linter (read-only static mode)',
    allowedFlags: new Set(['--genre', '--scope', '--stage', '--tier', '--json', '-h', '--help']),
    valueFlags: new Set(['--genre', '--scope', '--stage', '--tier']),
    defaultArgs: (safeCwd, safeArgs) => {
      if (safeArgs.some((a) => a === '-h' || a === '--help')) return safeArgs;
      const valFlags = new Set(['--genre', '--scope', '--stage', '--tier']);
      let hasPos = false;
      for (let i = 0; i < safeArgs.length; i++) {
        if (valFlags.has(safeArgs[i])) { i++; continue; }
        if (!safeArgs[i].startsWith('-')) { hasPos = true; break; }
      }
      return hasPos ? safeArgs : [safeCwd, ...safeArgs];
    },
  },
  'motion-verify': {
    domain: 'fe',
    runtime: 'node',
    relPath: 'skills/domains/harness-fe/references/motion-3d/scripts/motion-verify.cjs',
    description: '60fps GPU-composited transition & prefers-reduced-motion verifier (read-only)',
    allowedFlags: new Set(['--self-check']),
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'design-md-presets': {
    domain: 'fe',
    runtime: 'node',
    relPath: 'skills/domains/harness-fe/scripts/use-brand-design-md.cjs',
    description: 'List 84 brand DESIGN.md presets, 5 archetypes, or verify existing DESIGN.md (read-only)',
    allowedFirstArgs: new Set(['list', '--list', 'archetypes', '--archetypes', 'verify', '--verify']),
    allowedFlags: new Set(['--list', '--archetypes', '--verify']),
    maxArgs: 2,
  },
  'unslop-gate-lint': {
    domain: 'fe',
    runtime: 'node',
    relPath: 'skills/domains/harness-fe/references/unslop/scripts-extra/gate-lint.mjs',
    description: 'Static linter for Unslop verification ledgers (read-only, never executes CHECK)',
    allowedFlags: new Set(['--strict', '--json', '-h', '--help']),
  },
  'clean-arch-gate': {
    domain: 'be',
    runtime: 'node',
    relPath: 'skills/domains/harness-be/scripts/clean-arch-gate.cjs',
    description: 'Sub-30ms Clean Architecture, Hex-DDD boundary & Kent Beck design gate (read-only)',
    allowedFlags: new Set(['--json', '--strict', '-h', '--help']),
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'analyze-complexity': {
    domain: 'build',
    runtime: 'python3',
    relPath: 'workflows/harness-build/references/refactor/scripts/analyze-complexity.py',
    description: 'Analyze cyclomatic complexity and file modularity metrics (read-only)',
    allowedFlags: new Set(['-d', '--dir', '-v', '--verbose', '-j', '--json', '-h', '--help']),
  },
  'detect-smells': {
    domain: 'build',
    runtime: 'python3',
    relPath: 'workflows/harness-build/references/refactor/scripts/detect-smells.py',
    description: 'Detect code smells, long functions, and deep nesting statically (read-only)',
    allowedFlags: new Set(['-d', '--dir', '-v', '--verbose', '-j', '--json', '-h', '--help']),
  },
  'ponytail-verify': {
    domain: 'build',
    runtime: 'node',
    relPath: 'skills/core/ponytail/scripts/ponytail-verify.cjs',
    description: 'Verify Ponytail minimal YAGNI discipline and zero bloat regressions (read-only)',
    allowedFlags: new Set([]),
    maxArgs: 1,
  },
  'factory-maskara-scan': {
    domain: 'build',
    runtime: 'node',
    relPath: 'workflows/harness-build/scripts/factory-maskara-gate.mjs',
    description: 'Factory Maskara governance, task-check, triage-check, and secret scan (read-only modes)',
    allowedFirstArgs: new Set(['--self-check', 'govern-check', 'scan', 'task-check', 'triage-check', '-h', '--help']),
    allowedFlags: new Set(['--self-check', '-h', '--help']),
    blockedPositionals: new Set(['redact']),
  },
  'compare-complexity': {
    domain: 'review',
    runtime: 'python3',
    relPath: 'workflows/harness-review/references/claude-howto-review/scripts/compare-complexity.py',
    description: 'Compare code complexity delta between two file snapshots (read-only)',
    allowedFlags: new Set(['-h', '--help']),
    maxArgs: 2,
  },
  'ship-check': {
    domain: 'ship',
    runtime: 'node',
    relPath: 'workflows/harness-ship/scripts/ship-check.mjs',
    description: 'Pre-ship release hygiene and PR-body readiness verifier (read-only)',
    allowedFlags: new Set(['--pr-body', '-h', '--help']),
  },
  'property-checker-demo': {
    domain: 'tdd',
    runtime: 'node',
    relPath: 'skills/core/tdd/scripts/property-checker.mjs',
    description: 'Explicit-state property invariant model checker (pure in-memory, 0 disk I/O)',
    allowedFlags: new Set(['--json', '-h', '--help']),
    maxArgs: 2,
  },
  'unslop-text': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/unslop-text/scripts/unslop.mjs',
    description: 'Analyze and lint prose for AI-slop clichés, voice, and claims (read-only modes)',
    allowedFirstArgs: new Set(['lint', 'voice', 'plan', 'audit', 'check', 'claims', 'diff', 'words', 'rules', 'profiles', 'demo', '-h', '--help', '--version']),
    allowedFlags: new Set([
      '--profile', '--level', '--format', '--column', '--all-strings', '--json', '--max',
      '--fail-above', '--summary', '--full', '--max-growth', '--strict', '--chunk', '--min',
      '-h', '--help', '--version',
    ]),
    blockedPositionals: new Set(['begin', 'finish', 'restore', 'strings', 'apply']),
  },
  'cf-validate-findings': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/validate-findings.cjs',
    description: 'Validate structured Cloudflare security audit findings JSON against repo (read-only)',
    allowedFlags: new Set(['--repo', '-h', '--help']),
  },
  'session-metrics-read': {
    domain: 'retro',
    runtime: 'python3',
    relPath: 'skills/core/power-tools/references/session-metrics/scripts/session-metrics.py',
    description: 'Read-only session token, cache, and cost telemetry inspector',
    allowedFlags: new Set([
      '-h', '--help', '-l', '--list', '-s', '--session', '--slug', '-p', '--project-cost',
      '-q', '--quiet', '--include-subagents', '--no-include-subagents', '--no-cache',
      '--no-self-cost', '--invariants', '--tz', '--utc-offset',
    ]),
  },
  'harness2-provenance': {
    domain: 'retro',
    runtime: 'python3',
    relPath: 'workflows/harness-retro/references/harness2/scripts/check_provenance.py',
    description: 'Verify SHA-256 provenance of harness2 benchmark & refinement assets (read-only)',
    allowedFlags: new Set([]),
    maxArgs: 0,
  },
  'pstack-hygiene-gate': {
    domain: 'verification-gate',
    runtime: 'node',
    relPath: 'skills/core/verification-gate/scripts/pstack-hygiene-gate.mjs',
    description: 'Agent-memory hygiene verifier checking unjustified lint/type suppressions, orphan TODOs & agent prose bloat (read-only)',
    allowedFlags: new Set(['--json', '--strict', '--max-prose-bytes', '--max-gate-lines', '-h', '--help']),
    valueFlags: new Set(['--max-prose-bytes', '--max-gate-lines']),
    maxArgs: 7,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => {
      if (safeArgs.some((a) => a === '-h' || a === '--help')) return safeArgs;
      let hasPos = false;
      for (let i = 0; i < safeArgs.length; i++) {
        if (safeArgs[i] === '--max-prose-bytes' || safeArgs[i] === '--max-gate-lines') { i++; continue; }
        if (!safeArgs[i].startsWith('-')) { hasPos = true; break; }
      }
      return hasPos ? safeArgs : [safeCwd, ...safeArgs];
    },
  },
  'ecc-ioc-scan': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/ecc-security/scripts/scan-supply-chain-iocs.js',
    description: 'Offline supply-chain malware & compromised package IOC scanner for lockfiles & node_modules (read-only)',
    allowedFlags: new Set(['--root', '--json', '-h', '--help']),
    dirFlags: new Set(['--root']),
    defaultArgs: (safeCwd, safeArgs) => {
      const hasRootOrHelp = safeArgs.some((a) => a === '--root' || a.startsWith('--root=') || a === '-h' || a === '--help');
      return hasRootOrHelp ? safeArgs : ['--root', safeCwd, ...safeArgs];
    },
  },
  'ecc-workflow-security': {
    domain: 'devops',
    runtime: 'node',
    relPath: 'skills/domains/harness-devops/references/ecc-devops/scripts/validate-workflow-security.js',
    description: 'Static GitHub Actions workflow security auditor (pull_request_target, persist-credentials, id-token)',
    allowedFlags: new Set([]),
    maxArgs: 0,
    envBuilder: (safeCwd) => {
      const wfDir = path.join(safeCwd, '.github', 'workflows');
      if (fs.existsSync(wfDir)) {
        const realWf = fs.realpathSync(wfDir);
        if (realWf !== safeCwd && !realWf.startsWith(safeCwd + path.sep)) {
          throw new Error('Refusing symlinked .github/workflows outside target directory');
        }
        if (isSensitivePath(realWf, safeCwd)) {
          throw new Error('Blocked sensitive .github/workflows path');
        }
        if (fs.statSync(realWf).isDirectory()) {
          for (const entry of fs.readdirSync(realWf, { withFileTypes: true })) {
            if (!/\.(?:yml|yaml)$/i.test(entry.name) || !entry.isSymbolicLink()) continue;
            const full = path.join(realWf, entry.name);
            let targetAbs = resolveNearestRealpath(full);
            try {
              targetAbs = fs.realpathSync(full);
            } catch {
              try { targetAbs = path.resolve(realWf, fs.readlinkSync(full)); } catch {}
            }
            if (!targetAbs.startsWith(safeCwd + path.sep) || isSensitivePath(targetAbs, safeCwd)) {
              throw new Error(`Refusing symlinked workflow file escaping target directory: ${entry.name}`);
            }
          }
        }
      }
      return { ECC_WORKFLOWS_DIR: wfDir };
    },
  },
  'ecc-docs-audit': {
    domain: 'init',
    runtime: 'python3',
    relPath: 'skills/core/writing-for-agents/references/ecc-guides/docs-governance/scripts/audit-docs.py',
    description: 'Deterministic docs-governance auditor checking artifact roles, ADR indexes & module doc integrity (read-only)',
    allowedFlags: new Set(['--root', '--scope', '--module', '--log-threshold', '-h', '--help']),
    dirFlags: new Set(['--root']),
    relSubpathFlags: new Set(['--module']),
  },
  'ecc-unicode-safety': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/core/writing-for-agents/references/ecc-ci/check-unicode-safety.js',
    description: 'Scan code & markdown in target dir for invisible Bidi, zero-width & variation-selector smuggling (read-only)',
    allowedFlags: new Set([]),
    maxArgs: 0,
    envBuilder: (safeCwd) => ({ ECC_UNICODE_SCAN_ROOT: safeCwd }),
  },
  'codemode-mcp-gate': {
    domain: 'ai',
    runtime: 'node',
    relPath: 'skills/domains/harness-ai/references/codemode-mcp/scripts/codemode-mcp-gate.mjs',
    description: 'Audit MCP JSON configs for hardcoded API keys, tool bloat (>12 tools) & unsafe shell/SQL exposure (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : (hasMcpConfigFile(safeCwd) ? [safeCwd] : ['--self-check'])),
  },
  'cognee-check': {
    domain: 'ai',
    runtime: 'node',
    relPath: 'skills/domains/harness-ai/references/cognee-graphrag/scripts/cognee-check.mjs',
    description: 'Verify Cognee GraphRAG local CLI/Python availability & target workspace readiness (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'polars-check': {
    domain: 'data',
    runtime: 'node',
    relPath: 'skills/domains/harness-data/references/polars-analytics/scripts/polars-check.mjs',
    description: 'Audit Python Polars ETL pipelines for eager OOM anti-patterns & schema safety (read-only)',
    allowedFlags: new Set([]),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'media-memory-gate': {
    domain: 'data',
    runtime: 'node',
    relPath: 'skills/domains/harness-data/references/media-studio/scripts/media-memory-gate.mjs',
    description: 'Verify FFmpeg/media-studio engines & CapCut/HyperFrames composition safety in target dir (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'qa-mmo-gate': {
    domain: 'mmo',
    runtime: 'node',
    relPath: 'skills/domains/harness-mmo/references/browser-stealth/scripts/qa-mmo-gate.mjs',
    description: 'Scan browser automation specs for hardcoded sleeps, .only focus leaks & stealth guard hygiene (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'clone-check': {
    domain: 'mmo',
    runtime: 'node',
    relPath: 'skills/domains/harness-mmo/references/web-cloner-4stage/scripts/clone-check.mjs',
    description: 'Verify 4-stage website cloner visual capture & DOM evidence contract (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : ['--self-check']),
  },
  'rea-reverse-gate': {
    domain: 'mmo',
    runtime: 'node',
    relPath: 'skills/domains/harness-mmo/references/rea-reverse/scripts/rea-reverse-gate.mjs',
    description: 'Verify native binary inspection toolchain (rea/file/strings/nm/objdump) & artifact syntax (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : [safeCwd]),
  },
  'work-intel-gate': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/solopreneur-work-intel/scripts/work-intel-gate.mjs',
    description: 'Verify 5-part SOP contracts, V2 delivery plans & AEO proof readiness (read-only)',
    allowedFlags: new Set(['--self-check']),
    maxArgs: 1,
    positionalPathsContained: true,
    defaultArgs: (safeCwd, safeArgs) => (safeArgs.length ? safeArgs : ['--self-check']),
  },
};

function hasMcpConfigFile(targetDir, maxDepth = 6) {
  const SKIP = new Set(['.git', 'node_modules', 'vendor', '__pycache__', '.venv', 'dist', 'build', '.next']);
  let realBase;
  try { realBase = fs.realpathSync(targetDir); } catch { return false; }
  const walk = (dir, depth) => {
    if (depth > maxDepth) return false;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      if (e.isSymbolicLink() || SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (walk(full, depth + 1)) return true;
      } else if (e.isFile() && e.name.toLowerCase().endsWith('mcp.json')) {
        return true;
      }
    }
    return false;
  };
  return walk(realBase, 0);
}

const LOCKFILE_NAMES = [
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock',
  'Cargo.lock', 'go.sum', 'uv.lock', 'poetry.lock', 'requirements.txt',
];

function buildSafeChildEnv(extra = {}) {
  const allow = new Set([
    'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'TMPDIR', 'TEMP', 'TMP',
    'TERM', 'NO_COLOR', 'NODE_ENV', 'HARNESS_STATE_DIR', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME',
  ]);
  const out = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (allow.has(k) || k.startsWith('LC_')) out[k] = v;
  }
  return { ...out, ...extra };
}

function findAstGrepBin() {
  const ag = findBin('ast-grep');
  if (ag) return ag;
  const sg = findBin('sg');
  if (!sg) return null;
  try {
    const out = execFileSync(sg, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 2000,
      env: buildSafeChildEnv(),
    });
    if (/ast-grep/i.test(out)) return sg;
  } catch {}
  return null;
}

function validateTargetDir(rawDir) {
  const resolved = path.resolve(rawDir || process.cwd());
  if (!fs.existsSync(resolved)) {
    throw new Error(`Target directory does not exist: ${resolved}`);
  }
  const st = fs.statSync(resolved);
  if (!st.isDirectory()) {
    throw new Error(`Target path must be a directory: ${resolved}`);
  }
  const sensHit = isSensitivePath(resolved);
  if (sensHit) {
    throw new Error(`Blocked sensitive directory: ${sensHit}`);
  }
  const realTarget = fs.realpathSync(resolved);
  const realHome = fs.realpathSync(os.homedir());
  if (realTarget === '/' || realTarget === realHome) {
    throw new Error(`Refusing broad root/HOME scan target: ${realTarget}`);
  }
  const realSensHit = isSensitivePath(realTarget);
  if (realSensHit) {
    throw new Error(`Blocked sensitive directory: ${realSensHit}`);
  }
  return realTarget;
}

function execStep(name, bin, args, opts = {}) {
  const start = Date.now();
  const timeout = opts.timeout || 30_000;
  const maxOut = typeof opts.maxOutputChars === 'number' ? opts.maxOutputChars : 1200;
  const maxBuffer = typeof opts.maxBuffer === 'number' ? opts.maxBuffer : 2 * 1024 * 1024;
  try {
    const out = execFileSync(bin, args, {
      cwd: opts.cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      maxBuffer,
      env: opts.env || buildSafeChildEnv(),
    });
    return {
      name,
      ok: true,
      status: 'pass',
      exitCode: 0,
      durationMs: Date.now() - start,
      output: sanitizeAndRedact((out || '').trim(), maxOut),
    };
  } catch (err) {
    const code = typeof err.status === 'number' ? err.status : 1;
    const raw = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    const res = {
      name,
      ok: false,
      status: 'fail',
      exitCode: code,
      durationMs: Date.now() - start,
      output: sanitizeAndRedact(raw, maxOut),
    };
    if (opts.captureStdout) res._stdout = String(err.stdout || '');
    return res;
  }
}

function hasAnyLockfile(dir) {
  return LOCKFILE_NAMES.some((f) => fs.existsSync(path.join(dir, f)));
}

function runDomainSecurity(rawDir, opts = {}) {
  const targetDir = validateTargetDir(rawDir);
  const results = [];

  // 1. Gitleaks (compiled Go secret scanner, pinned to Harness Kit config so untrusted .gitleaks.toml/.gitleaksignore cannot disable rules)
  const gitleaksBin = findBin('gitleaks');
  if (gitleaksBin) {
    const glArgs = ['dir', '--no-banner', '--redact', '--ignore-gitleaks-allow', '--gitleaks-ignore-path', os.devNull];
    if (fs.existsSync(GITLEAKS_CONFIG)) {
      glArgs.push('--config', GITLEAKS_CONFIG);
    }
    glArgs.push('--', targetDir);
    results.push(execStep('gitleaks', gitleaksBin, glArgs, { cwd: os.tmpdir() }));
  } else {
    results.push({ name: 'gitleaks', ok: true, status: 'skip', exitCode: 0, durationMs: 0, output: 'gitleaks not installed (brew install gitleaks)' });
  }

  // 2. ast-grep (compiled Rust Tree-sitter AST rulepack)
  const sgBin = findAstGrepBin();
  if (sgBin && fs.existsSync(AST_GREP_CONFIG)) {
    results.push(execStep('ast-grep', sgBin, ['scan', '--config', AST_GREP_CONFIG, '--', targetDir], { cwd: targetDir }));
  } else {
    results.push({ name: 'ast-grep', ok: true, status: 'skip', exitCode: 0, durationMs: 0, output: 'ast-grep not installed (brew install ast-grep)' });
  }

  // 3. OSV-Scanner (compiled Go CVE lockfile scanner — pinned config so untrusted osv-scanner.toml cannot suppress CVEs)
  const osvBin = findBin('osv-scanner');
  if (osvBin && hasAnyLockfile(targetDir)) {
    const osvArgs = ['scan', 'source', '--recursive=false'];
    if (fs.existsSync(OSV_CONFIG)) {
      osvArgs.push('--config', OSV_CONFIG);
    }
    osvArgs.push('--', targetDir);
    const osvRes = execStep('osv-scanner', osvBin, osvArgs, { cwd: targetDir, timeout: 45_000 });
    // Exit 128 means valid empty lockfile with zero packages (no vulnerabilities found)
    if (!osvRes.ok && osvRes.exitCode === 128 && /no package sources found/i.test(osvRes.output)) {
      results.push({ ...osvRes, ok: true, status: 'skip', exitCode: 0, output: 'lockfile has 0 packages to scan' });
    } else {
      results.push(osvRes);
    }
  } else {
    results.push({
      name: 'osv-scanner',
      ok: true,
      status: 'skip',
      exitCode: 0,
      durationMs: 0,
      output: osvBin ? 'no lockfile in targetDir' : 'osv-scanner not installed (brew install osv-scanner)',
    });
  }

  // 4. Optional Semgrep SAST (--deep only, telemetry disabled)
  if (opts.deep) {
    const semgrepBin = findBin('semgrep');
    if (semgrepBin) {
      results.push(
        execStep('semgrep', semgrepBin, ['scan', '--config', 'auto', '--metrics=off', '--error', '--quiet', '--', targetDir], { cwd: targetDir, timeout: 90_000 })
      );
    } else {
      results.push({ name: 'semgrep', ok: true, status: 'skip', exitCode: 0, durationMs: 0, output: 'semgrep not installed (optional --deep SAST)' });
    }
  }

  // 5. Harness Kit OWASP security-gate.mjs
  const secGate = path.join(ROOT, ALLOWLISTED_SCRIPTS['security-gate'].relPath);
  if (fs.existsSync(secGate)) {
    results.push(execStep('owasp-security-gate', process.execPath, [secGate, targetDir], { cwd: targetDir }));
  }

  // 6. ECC Supply-Chain Malware & Compromised Package IOC Scanner (offline, zero-dep)
  const iocScan = path.join(ROOT, ALLOWLISTED_SCRIPTS['ecc-ioc-scan'].relPath);
  if (fs.existsSync(iocScan)) {
    results.push(execStep('supply-chain-ioc', process.execPath, [iocScan, '--root', targetDir], { cwd: targetDir }));
  }

  return results;
}

function runDomainFe(rawDir) {
  const targetDir = validateTargetDir(rawDir);
  const results = [];

  // 1. Static anti-AI-slop linter (sloplint.mjs; convert exit-2 "no FE files" cleanly to skip,
  //    and treat Hallmark-specific Gate 20 stamp as advisory for general non-Hallmark FE repos)
  const sloplintPath = path.join(ROOT, ALLOWLISTED_SCRIPTS.sloplint.relPath);
  let sloplintSkipped = false;
  if (fs.existsSync(sloplintPath)) {
    const rawRes = execStep('sloplint', process.execPath, [sloplintPath, targetDir, '--json', '--tier', 'floor'], {
      cwd: targetDir,
      maxOutputChars: 1200,
      maxBuffer: 10 * 1024 * 1024,
      captureStdout: true,
    });
    const stdoutText = rawRes._stdout || '';
    delete rawRes._stdout;
    if (!rawRes.ok && rawRes.exitCode === 2 && /no \.html, \.css/i.test(rawRes.output)) {
      sloplintSkipped = true;
      results.push({
        ...rawRes,
        ok: true,
        status: 'skip',
        exitCode: 0,
        output: 'no FE UI files (.html/.css/.jsx/.tsx/.vue/.svelte/.astro) in targetDir',
      });
    } else if (!rawRes.ok && rawRes.exitCode === 1) {
      let parsed = null;
      try {
        const jsonStart = stdoutText.indexOf('{');
        const jsonEnd = stdoutText.lastIndexOf('}');
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          parsed = JSON.parse(stdoutText.slice(jsonStart, jsonEnd + 1));
        }
      } catch {}
      if (parsed && Array.isArray(parsed.findings)) {
        const blocking = parsed.findings.filter(
          (f) => f && (f.grade === 'FAIL' || f.grade === 'REFLEX') && String(f.gate) !== '20'
        );
        if (blocking.length === 0) {
          results.push({
            ...rawRes,
            ok: true,
            status: 'pass',
            exitCode: 0,
            output: `sloplint floor passed (${parsed.summary && parsed.summary.files ? parsed.summary.files : 0} FE file(s); non-Hallmark Gate 20 advisory ignored)`,
          });
        } else {
          const preview = blocking.slice(0, 6).map((b) => `[gate ${b.gate}] ${b.file}:${b.line} ${b.evidence}`).join('; ');
          results.push({ ...rawRes, output: sanitizeAndRedact(preview || rawRes.output, 1200) });
        }
      } else {
        results.push(rawRes);
      }
    } else {
      results.push(rawRes);
    }
  } else {
    sloplintSkipped = true;
    results.push({ name: 'sloplint', ok: true, status: 'skip', exitCode: 0, durationMs: 0, output: 'sloplint.mjs not found' });
  }

  // 2. 60fps compositor & prefers-reduced-motion verifier
  const motionPath = path.join(ROOT, ALLOWLISTED_SCRIPTS['motion-verify'].relPath);
  if (fs.existsSync(motionPath)) {
    const motionRes = execStep('motion-verify', process.execPath, [motionPath, targetDir], { cwd: targetDir });
    if (sloplintSkipped && motionRes.ok && /scanned 0 file\(s\)/i.test(motionRes.output)) {
      results.push({ ...motionRes, status: 'skip', output: 'no FE/motion files scanned in targetDir' });
    } else {
      results.push(motionRes);
    }
  }

  // 3. Conditional DESIGN.md verification (when DESIGN.md exists in targetDir)
  const designMdFile = path.join(targetDir, 'DESIGN.md');
  const designVerifyPath = path.join(ROOT, ALLOWLISTED_SCRIPTS['design-md-presets'].relPath);
  if (fs.existsSync(designMdFile) && fs.existsSync(designVerifyPath)) {
    results.push(execStep('design-md-verify', process.execPath, [designVerifyPath, '--verify', targetDir], { cwd: targetDir }));
  } else {
    results.push({ name: 'design-md-verify', ok: true, status: 'skip', exitCode: 0, durationMs: 0, output: 'no DESIGN.md in targetDir' });
  }

  return results;
}

const DOMAIN_GATES = {
  security: runDomainSecurity,
  fe: runDomainFe,
  be: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    let payStep = execStep('payment-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['payment-check'].relPath), targetDir], { cwd: targetDir });
    if (!payStep.ok && /FAIL\s+\[empty-target\]/i.test(payStep.output)) {
      payStep = { ...payStep, ok: true, status: 'skip', exitCode: 0, output: 'no code/SQL/Prisma source files in targetDir (run `harness gate payment` to enforce)' };
    }
    return [
      payStep,
      execStep('clean-arch-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['clean-arch-gate'].relPath), targetDir], { cwd: targetDir }),
    ];
  },
  payment: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [execStep('payment-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['payment-check'].relPath), targetDir], { cwd: targetDir })];
  },
  db: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [execStep('db-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['db-gate'].relPath), targetDir], { cwd: targetDir })];
  },
  devops: (rawDir, opts = {}) => {
    const targetDir = validateTargetDir(rawDir);
    const out = [execStep('devops-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['devops-gate'].relPath), targetDir], { cwd: targetDir })];
    const wfDir = path.join(targetDir, '.github', 'workflows');
    const wfScript = path.join(ROOT, ALLOWLISTED_SCRIPTS['ecc-workflow-security'].relPath);
    if (fs.existsSync(wfDir) && fs.existsSync(wfScript)) {
      const start = Date.now();
      const realWfDir = fs.realpathSync(wfDir);
      if (realWfDir !== targetDir && !realWfDir.startsWith(targetDir + path.sep)) {
        out.push({ name: 'gha-workflow-security', ok: false, status: 'fail', exitCode: 1, durationMs: Date.now() - start, output: 'Refusing symlinked .github/workflows escaping targetDir' });
        return out;
      }
      if (isSensitivePath(realWfDir, targetDir)) {
        out.push({ name: 'gha-workflow-security', ok: false, status: 'fail', exitCode: 1, durationMs: Date.now() - start, output: 'Blocked sensitive .github/workflows path' });
        return out;
      }
      if (!fs.statSync(realWfDir).isDirectory()) {
        out.push({ name: 'gha-workflow-security', ok: true, status: 'skip', exitCode: 0, durationMs: Date.now() - start, output: '.github/workflows is not a directory' });
        return out;
      }
      const { findViolations } = require(wfScript);
      const wfFiles = fs.readdirSync(realWfDir, { withFileTypes: true })
        .filter((e) => !e.isSymbolicLink() && e.isFile() && /\.(?:yml|yaml)$/i.test(e.name))
        .map((e) => path.join(realWfDir, e.name))
        .sort();
      const UNIVERSAL_BLOCKING_EVENTS = new Set([
        'workflow_run',
        'pull_request_target',
        'write-permission checkout',
        'workflow-scoped id-token',
        'id-token cache',
        'pull_request_target cache',
      ]);
      const allViolations = [];
      for (const fp of wfFiles) {
        const realFp = fs.realpathSync(fp);
        if (!realFp.startsWith(targetDir + path.sep)) continue;
        allViolations.push(...findViolations(realFp, fs.readFileSync(realFp, 'utf8')));
      }
      const blocking = opts.deep
        ? allViolations
        : allViolations.filter((v) => UNIVERSAL_BLOCKING_EVENTS.has(v.event));
      const advisories = allViolations.length - blocking.length;
      if (blocking.length > 0) {
        const preview = blocking.slice(0, 6).map((v) => `${path.basename(v.filePath)}:${v.line} [${v.event}] ${v.description}`).join('; ');
        out.push({ name: 'gha-workflow-security', ok: false, status: 'fail', exitCode: 1, durationMs: Date.now() - start, output: sanitizeAndRedact(preview, 1200) });
      } else {
        const advNote = advisories > 0 ? ` (${advisories} incident-hardening advisories; pass --deep to enforce)` : '';
        out.push({ name: 'gha-workflow-security', ok: true, status: 'pass', exitCode: 0, durationMs: Date.now() - start, output: `Validated ${wfFiles.length} workflow file(s)${advNote}` });
      }
    } else {
      out.push({ name: 'gha-workflow-security', ok: true, status: 'skip', exitCode: 0, durationMs: 0, output: 'no .github/workflows in targetDir' });
    }
    return out;
  },
  growth: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('seo-audit-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['seo-audit-check'].relPath), targetDir], { cwd: targetDir }),
      execStep('work-intel-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['work-intel-gate'].relPath), '--self-check'], { cwd: targetDir }),
    ];
  },
  mmo: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('qa-mmo-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['qa-mmo-gate'].relPath), targetDir], { cwd: targetDir }),
      execStep('clone-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['clone-check'].relPath), '--self-check'], { cwd: targetDir }),
      execStep('rea-reverse-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['rea-reverse-gate'].relPath), targetDir], { cwd: targetDir }),
    ];
  },
  data: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('polars-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['polars-check'].relPath), targetDir], { cwd: targetDir }),
      execStep('media-memory-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['media-memory-gate'].relPath), targetDir], { cwd: targetDir }),
    ];
  },
  ai: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    const mcpArg = hasMcpConfigFile(targetDir) ? targetDir : '--self-check';
    return [
      execStep('codemode-mcp-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['codemode-mcp-gate'].relPath), mcpArg], { cwd: targetDir }),
      execStep('cognee-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['cognee-check'].relPath), targetDir], { cwd: targetDir }),
    ];
  },
  progress: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    const verdict = checkCommitProgressSync(targetDir, { includeWorkingTree: true });
    return [{
      name: 'progress-sync',
      ok: verdict.ok,
      status: verdict.ok ? 'pass' : 'fail',
      exitCode: verdict.ok ? 0 : 1,
      durationMs: 1,
      output: verdict.ok ? (verdict.hasTrackers ? 'Trackers synced with changed code' : 'No tracker files in repo') : verdict.reason,
    }];
  },
};

function runGate(domain, targetDir = process.cwd(), opts = {}) {
  const resolvedTarget = validateTargetDir(targetDir);
  const key = String(domain || 'security').toLowerCase();
  let results = [];
  if (key === 'all') {
    for (const d of ['security', 'fe', 'be', 'db', 'devops', 'growth', 'data', 'ai', 'mmo']) {
      results.push(...DOMAIN_GATES[d](resolvedTarget, opts));
    }
  } else if (Object.hasOwn(DOMAIN_GATES, key)) {
    results = DOMAIN_GATES[key](resolvedTarget, opts);
  } else {
    throw new Error(`Unknown gate domain "${domain}". Available: all, ${Object.keys(DOMAIN_GATES).join(', ')}`);
  }

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  const skipped = results.filter((r) => r.status === 'skip').length;
  return {
    ok: failed === 0,
    domain: key,
    targetDir: resolvedTarget,
    passed,
    failed,
    skipped,
    results,
  };
}

function listScripts(domainFilter = '') {
  const filter = String(domainFilter || '').toLowerCase();
  return Object.entries(ALLOWLISTED_SCRIPTS)
    .filter(([, meta]) => !filter || meta.domain === filter)
    .map(([id, meta]) => {
      const absPath = path.join(ROOT, meta.relPath);
      return {
        id,
        domain: meta.domain,
        runtime: meta.runtime,
        relPath: meta.relPath,
        exists: fs.existsSync(absPath),
        description: meta.description,
      };
    });
}

function assertReadOnlyScriptArgs(safeArgs, policyOrFlags = null, baseCwd = '') {
  const { isSensitivePath, resolveNearestRealpath } = require('../hooks/lib/security.cjs');
  const policy = (policyOrFlags instanceof Set)
    ? { allowedFlags: policyOrFlags }
    : (policyOrFlags && typeof policyOrFlags === 'object' ? policyOrFlags : {});

  if (typeof policy.maxArgs === 'number' && safeArgs.length > policy.maxArgs) {
    throw new Error(`Too many arguments for read-only script (max ${policy.maxArgs}, got ${safeArgs.length})`);
  }

  if (policy.allowedFirstArgs instanceof Set && safeArgs.length > 0) {
    const first = String(safeArgs[0] || '').trim().toLowerCase();
    if (!policy.allowedFirstArgs.has(first) && !policy.allowedFirstArgs.has(String(safeArgs[0] || '').trim())) {
      throw new Error(`Blocked subcommand or first argument "${safeArgs[0]}" in read-only script runner`);
    }
  }

  if (policy.requiredAnyFlag instanceof Set) {
    const hasRequired = safeArgs.some((a) => policy.requiredAnyFlag.has(String(a).split('=')[0].trim()));
    if (!hasRequired) {
      throw new Error(`Missing required read-only flag (${[...policy.requiredAnyFlag].join(', ')})`);
    }
  }

  const realSafeCwd = baseCwd ? (() => { try { return fs.realpathSync(baseCwd); } catch { return path.resolve(baseCwd); } })() : '';
  let effectiveRoot = realSafeCwd;

  const assertContainedDirArg = (flagName, rawVal) => {
    const expanded = rawVal === '~'
      ? os.homedir()
      : (rawVal.startsWith('~/') ? path.join(os.homedir(), rawVal.slice(2)) : rawVal);
    const resolvedVal = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(realSafeCwd || process.cwd(), expanded);
    const validReal = validateTargetDir(resolvedVal);
    if (realSafeCwd && validReal !== realSafeCwd && !validReal.startsWith(realSafeCwd + path.sep)) {
      throw new Error(`Flag "${flagName}" target escapes allowed workspace root: ${rawVal}`);
    }
    effectiveRoot = validReal;
  };

  const assertSafeRelSubpath = (flagName, rawVal) => {
    if (!rawVal || path.isAbsolute(rawVal) || rawVal.startsWith('~') || rawVal.split(/[\\/]/).includes('..')) {
      throw new Error(`Flag "${flagName}" must be a relative subpath inside workspace: ${rawVal}`);
    }
    const base = effectiveRoot || realSafeCwd || process.cwd();
    const joined = path.resolve(base, rawVal);
    if (joined !== base && !joined.startsWith(base + path.sep)) {
      throw new Error(`Flag "${flagName}" escapes target root: ${rawVal}`);
    }
    const realJoined = resolveNearestRealpath(joined);
    if (realJoined !== base && !realJoined.startsWith(base + path.sep)) {
      throw new Error(`Flag "${flagName}" symlink target escapes target root: ${rawVal}`);
    }
    try {
      if (fs.lstatSync(joined).isSymbolicLink()) {
        const linkTarget = path.resolve(path.dirname(joined), fs.readlinkSync(joined));
        if (linkTarget !== base && !linkTarget.startsWith(base + path.sep)) {
          throw new Error(`Flag "${flagName}" symlink target escapes target root: ${rawVal}`);
        }
        const linkHit = isSensitivePath(linkTarget, base);
        if (linkHit) throw new Error(`Blocked sensitive path argument in ${flagName}: ${linkHit}`);
      }
    } catch (err) {
      if (err && /escapes target root|Blocked sensitive/.test(err.message)) throw err;
    }
    const hit = isSensitivePath(joined, base) || isSensitivePath(realJoined, base);
    if (hit) {
      throw new Error(`Blocked sensitive path argument in ${flagName}: ${hit}`);
    }
  };

  // Pass 1: validate blocked/allowlisted flags & resolve dirFlags first so effectiveRoot is independent of flag order
  for (let i = 0; i < safeArgs.length; i++) {
    const a = safeArgs[i];
    const eqIdx = a.indexOf('=');
    const rawFlagUntrimmed = eqIdx >= 0 ? a.slice(0, eqIdx) : a;
    const rawFlag = rawFlagUntrimmed.trim();
    const lower = rawFlag.toLowerCase();
    if (BLOCKED_SCRIPT_FLAGS.includes(lower) || BLOCKED_FLAG_PREFIX_RE.test(lower)) {
      throw new Error(`Blocked write/network flag "${rawFlag}" in read-only script runner`);
    }
    if (rawFlagUntrimmed !== rawFlag && rawFlag.startsWith('-')) {
      throw new Error(`Whitespace-padded flag "${rawFlagUntrimmed}" is not permitted in read-only script runner`);
    }
    if (policy.blockedPositionals instanceof Set && !rawFlag.startsWith('-') && policy.blockedPositionals.has(lower)) {
      throw new Error(`Blocked mutating subcommand "${rawFlag}" in read-only script runner`);
    }
    if (policy.allowedFlags instanceof Set && rawFlag.startsWith('-') && !policy.allowedFlags.has(rawFlagUntrimmed)) {
      throw new Error(`Flag "${rawFlag}" is not allowlisted for read-only script`);
    }
    if (policy.dirFlags instanceof Set && policy.dirFlags.has(rawFlag)) {
      const val = eqIdx >= 0 ? a.slice(eqIdx + 1).trim() : (safeArgs[i + 1] || '').trim();
      if (!val) throw new Error(`Flag "${rawFlag}" requires a directory argument`);
      assertContainedDirArg(rawFlag, val);
    }
  }

  // Pass 2: validate relSubpathFlags, positionalPathsContained & sensitive paths against finalized effectiveRoot
  const skipPosIdx = new Set();
  if (policy.valueFlags instanceof Set) {
    for (let i = 0; i < safeArgs.length; i++) {
      const a = safeArgs[i];
      if (!a.includes('=') && policy.valueFlags.has(a) && i + 1 < safeArgs.length) {
        skipPosIdx.add(i + 1);
        i++;
      }
    }
  }
  for (let i = 0; i < safeArgs.length; i++) {
    const a = safeArgs[i];
    const eqIdx = a.indexOf('=');
    const rawFlag = (eqIdx >= 0 ? a.slice(0, eqIdx) : a).trim();
    if (policy.relSubpathFlags instanceof Set && policy.relSubpathFlags.has(rawFlag)) {
      const val = eqIdx >= 0 ? a.slice(eqIdx + 1).trim() : (safeArgs[i + 1] || '').trim();
      if (!val) throw new Error(`Flag "${rawFlag}" requires a relative path argument`);
      assertSafeRelSubpath(rawFlag, val);
    }
    if (policy.positionalPathsContained && !rawFlag.startsWith('-') && !skipPosIdx.has(i)) {
      const base = effectiveRoot || realSafeCwd || process.cwd();
      const expanded = a === '~' ? os.homedir() : (a.startsWith('~/') ? path.join(os.homedir(), a.slice(2)) : a);
      const resolvedPos = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(base, expanded);
      const realPos = resolveNearestRealpath(resolvedPos);
      if (realPos !== base && !realPos.startsWith(base + path.sep)) {
        throw new Error(`Positional path argument escapes allowed workspace root: ${a}`);
      }
      try {
        if (fs.lstatSync(resolvedPos).isSymbolicLink()) {
          const linkTgt = path.resolve(path.dirname(resolvedPos), fs.readlinkSync(resolvedPos));
          if (linkTgt !== base && !linkTgt.startsWith(base + path.sep)) {
            throw new Error(`Positional symlink argument escapes allowed workspace root: ${a}`);
          }
          const linkHit = isSensitivePath(linkTgt, base);
          if (linkHit) throw new Error(`Blocked sensitive positional symlink argument: ${linkHit}`);
        }
      } catch (err) {
        if (err && /escapes allowed workspace|Blocked sensitive/.test(err.message)) throw err;
      }
      const posHit = isSensitivePath(resolvedPos, base) || isSensitivePath(realPos, base);
      if (posHit) throw new Error(`Blocked sensitive positional path argument: ${posHit}`);
    }
    const candidates = new Set([a]);
    if (eqIdx >= 0) {
      const rhs = a.slice(eqIdx + 1).trim();
      if (rhs) {
        candidates.add(rhs);
        for (const seg of rhs.split(',')) {
          if (seg.trim()) candidates.add(seg.trim());
        }
      }
    }
    for (const cand of candidates) {
      const hit = isSensitivePath(cand, effectiveRoot || baseCwd);
      if (hit) {
        throw new Error(`Blocked sensitive path argument in script runner: ${hit}`);
      }
    }
  }
}

function runAllowlistedScript(scriptId, args = [], opts = {}) {
  if (!Object.hasOwn(ALLOWLISTED_SCRIPTS, scriptId)) {
    throw new Error(`Script "${scriptId}" is not in the allowlist. Run "harness script list" to see valid IDs.`);
  }
  const meta = ALLOWLISTED_SCRIPTS[scriptId];
  const absScript = path.resolve(ROOT, meta.relPath);
  const realRoot = fs.realpathSync(ROOT);
  if (!fs.existsSync(absScript)) {
    throw new Error(`Script file missing on disk: ${meta.relPath}`);
  }
  const realScript = fs.realpathSync(absScript);
  if (!realScript.startsWith(realRoot + path.sep)) {
    throw new Error(`Refused to execute script outside Harness Kit root: ${scriptId}`);
  }

  const safeArgs = Array.isArray(args) ? args.map((a) => String(a)) : [];
  const safeCwd = validateTargetDir(opts.cwd || process.cwd());
  if (opts.readOnly !== false) {
    assertReadOnlyScriptArgs(safeArgs, {
      allowedFlags: meta.allowedFlags || null,
      allowedFirstArgs: meta.allowedFirstArgs || null,
      requiredAnyFlag: meta.requiredAnyFlag || null,
      blockedPositionals: meta.blockedPositionals || null,
      dirFlags: meta.dirFlags || null,
      relSubpathFlags: meta.relSubpathFlags || null,
      valueFlags: meta.valueFlags || null,
      positionalPathsContained: Boolean(meta.positionalPathsContained),
      maxArgs: typeof meta.maxArgs === 'number' ? meta.maxArgs : undefined,
    }, safeCwd);
  }
  const finalArgs = typeof meta.defaultArgs === 'function' ? meta.defaultArgs(safeCwd, safeArgs) : safeArgs;
  const extraEnv = typeof meta.envBuilder === 'function' ? meta.envBuilder(safeCwd) : {};
  const bin = meta.runtime === 'python3' ? (findBin('python3') || 'python3') : process.execPath;
  // -s -E -B isolates user site-packages & PYTHON* env vars while still allowing sibling imports inside ROOT/scripts (never cwd)
  const argv = meta.runtime === 'python3' ? ['-s', '-E', '-B', realScript, ...finalArgs] : [realScript, ...finalArgs];
  return execStep(scriptId, bin, argv, {
    cwd: safeCwd,
    env: buildSafeChildEnv(extraEnv),
    timeout: opts.timeout || 45_000,
    ...(opts.maxBuffer ? { maxBuffer: opts.maxBuffer } : {}),
    ...(opts.captureStdout ? { captureStdout: true } : {}),
  });
}

module.exports = {
  ALLOWLISTED_SCRIPTS,
  BLOCKED_SCRIPT_FLAGS,
  DOMAIN_GATES,
  AST_GREP_CONFIG,
  GITLEAKS_CONFIG,
  runGate,
  listScripts,
  assertReadOnlyScriptArgs,
  runAllowlistedScript,
};
