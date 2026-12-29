'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { findBin } = require('./check-clis.cjs');
const { checkCommitProgressSync } = require('../hooks/lib/progress-sync.cjs');
const { sanitizeAndRedact } = require('./memory-engine.cjs');

const ROOT = path.resolve(__dirname, '..');
const AST_GREP_CONFIG = path.join(ROOT, 'rules', 'ast-grep', 'sgconfig.yml');

const ALLOWLISTED_SCRIPTS = {
  'resolve-env': {
    domain: 'devops',
    runtime: 'python3',
    relPath: 'skills/domains/harness-devops/scripts/resolve_env.py',
    description: '7-tier layered .env & environment variable resolver',
  },
  'inspect-pr-checks': {
    domain: 'devops',
    runtime: 'python3',
    relPath: 'skills/domains/harness-devops/references/gh-fix-ci/scripts/inspect_pr_checks.py',
    description: 'Inspect failing GitHub Actions PR checks and extract failure logs',
  },
  'fetch-pr-comments': {
    domain: 'review',
    runtime: 'python3',
    relPath: 'workflows/harness-review/references/gh-address-comments/scripts/fetch_comments.py',
    description: 'Fetch GitHub PR review threads via GraphQL for structured resolution',
  },
  'audit-extract': {
    domain: 'research',
    runtime: 'python3',
    relPath: 'skills/core/power-tools/references/audit-session-metrics/scripts/audit-extract.py',
    description: 'Extract deterministic Claude/agent session metrics JSON digest',
  },
  'ui-ux-search': {
    domain: 'fe',
    runtime: 'python3',
    relPath: 'skills/domains/harness-fe/references/ui-ux-pro-max/scripts/search.py',
    description: 'Search 15 UI/UX design-system intelligence CSV databases',
  },
  'threejs-search': {
    domain: 'fe',
    runtime: 'python3',
    relPath: 'skills/domains/harness-fe/references/threejs/scripts/search.py',
    description: 'Search Three.js API & example catalog CSVs',
  },
  'validate-harness': {
    domain: 'init',
    runtime: 'node',
    relPath: 'workflows/harness-init/scripts/validate-harness.mjs',
    description: '5-subsystem structural harness readiness scorer (AGENTS.md/feature_list.json layout)',
  },
  'set-active-plan': {
    domain: 'plan',
    runtime: 'node',
    relPath: 'workflows/harness-plan/scripts/set-active-plan.cjs',
    description: 'Atomically record active plan path in Harness Kit state',
  },
  'cf-audit-advise': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/advise.cjs',
    description: 'Cloudflare Security Audit attack-class & framework advisor',
  },
  'cf-audit-deps': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/deps/scan-deps.cjs',
    description: 'Cloudflare Security Audit dependency manifest & lockfile analyzer',
  },
  'security-ownership-map': {
    domain: 'security',
    runtime: 'python3',
    relPath: 'skills/domains/harness-security/references/security-ownership-map/scripts/run_ownership_map.py',
    description: 'Git-history security ownership & bus-factor hotspot mapper',
  },
  'vn-humanizer-check': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/growth-seo-cro/scripts/vn-humanizer-check.mjs',
    description: 'Vietnamese anti-AI-slop naturalness & rhythm verifier',
  },
  'seo-audit-check': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/growth-seo-cro/scripts/seo-audit-check.mjs',
    description: 'Deterministic SEO & AEO HTML/metadata audit check',
  },
  'remotion-verify': {
    domain: 'data',
    runtime: 'node',
    relPath: 'skills/domains/harness-data/references/media-studio/scripts/vendor/remotion-director-verify.cjs',
    description: 'Verify Remotion craft rules and project Remotion dependencies',
  },
  'agent-reach-audit': {
    domain: 'mmo',
    runtime: 'node',
    relPath: 'skills/domains/harness-mmo/references/agent-reach/scripts/agent-reach-audit.cjs',
    description: 'Verify Agent-Reach CLI & multi-platform skill integrity',
  },
  'payment-check': {
    domain: 'be',
    runtime: 'node',
    relPath: 'skills/domains/harness-be/references/payment-vietqr-stripe/scripts/payment-check.mjs',
    description: 'Deterministic payment HMAC, integer-money, and atomic-balance verifier',
  },
  'db-gate': {
    domain: 'db',
    runtime: 'node',
    relPath: 'skills/domains/harness-db/references/db-sql-tuning/scripts/db-gate.mjs',
    description: 'Deterministic SQL, migration, RLS, and pagination gate',
  },
  'devops-gate': {
    domain: 'devops',
    runtime: 'node',
    relPath: 'skills/domains/harness-devops/references/cloudflare-docker-deploy/scripts/devops-gate.mjs',
    description: 'Deterministic Dockerfile & CI/CD hardening gate',
  },
  'security-gate': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/owasp-defense/scripts/security-gate.mjs',
    description: 'Deterministic OWASP & secret-hygiene verifier gate',
  },
};

const LOCKFILE_NAMES = [
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock',
  'Cargo.lock', 'go.sum', 'uv.lock', 'poetry.lock', 'requirements.txt',
];

function execStep(name, bin, args, opts = {}) {
  const start = Date.now();
  const timeout = opts.timeout || 30_000;
  try {
    const out = execFileSync(bin, args, {
      cwd: opts.cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      maxBuffer: 2 * 1024 * 1024,
      env: opts.env || process.env,
    });
    return {
      name,
      status: 'pass',
      exitCode: 0,
      durationMs: Date.now() - start,
      output: sanitizeAndRedact((out || '').trim(), 1200),
    };
  } catch (err) {
    const code = typeof err.status === 'number' ? err.status : 1;
    const raw = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    return {
      name,
      status: 'fail',
      exitCode: code,
      durationMs: Date.now() - start,
      output: sanitizeAndRedact(raw, 1200),
    };
  }
}

function hasAnyLockfile(dir) {
  return LOCKFILE_NAMES.some((f) => fs.existsSync(path.join(dir, f)));
}

function runDomainSecurity(targetDir, opts = {}) {
  const results = [];

  // 1. Gitleaks (compiled Go secret scanner)
  const gitleaksBin = findBin('gitleaks');
  if (gitleaksBin) {
    results.push(
      execStep('gitleaks', gitleaksBin, ['dir', targetDir, '--no-banner', '--redact'], { cwd: targetDir })
    );
  } else {
    results.push({ name: 'gitleaks', status: 'skip', exitCode: 0, durationMs: 0, output: 'gitleaks not installed (brew install gitleaks)' });
  }

  // 2. ast-grep (compiled Rust Tree-sitter AST rulepack)
  const sgBin = findBin('ast-grep') || findBin('sg');
  if (sgBin && fs.existsSync(AST_GREP_CONFIG)) {
    const sgRes = execStep('ast-grep', sgBin, ['scan', '--config', AST_GREP_CONFIG, targetDir], { cwd: targetDir });
    results.push(sgRes);
  } else {
    results.push({ name: 'ast-grep', status: 'skip', exitCode: 0, durationMs: 0, output: 'ast-grep not installed (brew install ast-grep)' });
  }

  // 3. OSV-Scanner (compiled Go CVE lockfile scanner — only if lockfile exists)
  const osvBin = findBin('osv-scanner');
  if (osvBin && hasAnyLockfile(targetDir)) {
    results.push(
      execStep('osv-scanner', osvBin, ['scan', 'source', '--recursive=false', targetDir], { cwd: targetDir, timeout: 45_000 })
    );
  } else {
    results.push({
      name: 'osv-scanner',
      status: 'skip',
      exitCode: 0,
      durationMs: 0,
      output: osvBin ? 'no lockfile in targetDir' : 'osv-scanner not installed (brew install osv-scanner)',
    });
  }

  // 4. Optional Semgrep SAST (--deep only)
  if (opts.deep) {
    const semgrepBin = findBin('semgrep');
    if (semgrepBin) {
      results.push(
        execStep('semgrep', semgrepBin, ['scan', '--config', 'auto', '--error', '--quiet', targetDir], { cwd: targetDir, timeout: 90_000 })
      );
    } else {
      results.push({ name: 'semgrep', status: 'skip', exitCode: 0, durationMs: 0, output: 'semgrep not installed (optional --deep SAST)' });
    }
  }

  // 5. Harness Kit OWASP security-gate.mjs
  const secGate = path.join(ROOT, ALLOWLISTED_SCRIPTS['security-gate'].relPath);
  if (fs.existsSync(secGate)) {
    results.push(execStep('owasp-security-gate', process.execPath, [secGate, targetDir], { cwd: targetDir }));
  }

  return results;
}

const DOMAIN_GATES = {
  security: runDomainSecurity,
  be: (targetDir) => [
    execStep('payment-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['payment-check'].relPath), targetDir], { cwd: targetDir }),
  ],
  payment: (targetDir) => [
    execStep('payment-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['payment-check'].relPath), targetDir], { cwd: targetDir }),
  ],
  db: (targetDir) => [
    execStep('db-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['db-gate'].relPath), targetDir], { cwd: targetDir }),
  ],
  devops: (targetDir) => [
    execStep('devops-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['devops-gate'].relPath), targetDir], { cwd: targetDir }),
  ],
  growth: (targetDir) => [
    execStep('seo-audit-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['seo-audit-check'].relPath), targetDir], { cwd: targetDir }),
    execStep('work-intel-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-growth/references/solopreneur-work-intel/scripts/work-intel-gate.mjs'), '--self-check'], { cwd: targetDir }),
  ],
  mmo: (targetDir) => [
    execStep('qa-mmo-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-mmo/references/browser-stealth/scripts/qa-mmo-gate.mjs'), '--self-check'], { cwd: targetDir }),
    execStep('clone-check', process.execPath, [path.join(ROOT, 'skills/domains/harness-mmo/references/web-cloner-4stage/scripts/clone-check.mjs'), '--self-check'], { cwd: targetDir }),
    execStep('rea-reverse-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-mmo/references/rea-reverse/scripts/rea-reverse-gate.mjs'), '--self-check'], { cwd: targetDir }),
  ],
  data: (targetDir) => [
    execStep('polars-check', process.execPath, [path.join(ROOT, 'skills/domains/harness-data/references/polars-analytics/scripts/polars-check.mjs'), targetDir], { cwd: targetDir }),
    execStep('media-memory-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-data/references/media-studio/scripts/media-memory-gate.mjs'), '--self-check'], { cwd: targetDir }),
  ],
  ai: (targetDir) => [
    execStep('codemode-mcp-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-ai/references/codemode-mcp/scripts/codemode-mcp-gate.mjs'), targetDir], { cwd: targetDir }),
    execStep('cognee-check', process.execPath, [path.join(ROOT, 'skills/domains/harness-ai/references/cognee-graphrag/scripts/cognee-check.mjs'), targetDir], { cwd: targetDir }),
  ],
  progress: (targetDir) => {
    const verdict = checkCommitProgressSync(targetDir, { includeWorkingTree: true });
    return [{
      name: 'progress-sync',
      status: verdict.ok ? 'pass' : 'fail',
      exitCode: verdict.ok ? 0 : 1,
      durationMs: 1,
      output: verdict.ok ? (verdict.hasTrackers ? 'Trackers synced with changed code' : 'No tracker files in repo') : verdict.reason,
    }];
  },
};

function runGate(domain, targetDir = process.cwd(), opts = {}) {
  const resolvedTarget = path.resolve(targetDir);
  if (!fs.existsSync(resolvedTarget)) {
    throw new Error(`Target path does not exist: ${resolvedTarget}`);
  }
  const key = String(domain || 'security').toLowerCase();
  let results = [];
  if (key === 'all') {
    for (const d of ['security', 'be', 'db', 'devops', 'growth', 'data', 'ai', 'mmo']) {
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

function runAllowlistedScript(scriptId, args = [], opts = {}) {
  if (!Object.hasOwn(ALLOWLISTED_SCRIPTS, scriptId)) {
    throw new Error(`Script "${scriptId}" is not in the allowlist. Run "harness script list" to see valid IDs.`);
  }
  const meta = ALLOWLISTED_SCRIPTS[scriptId];
  const absScript = path.resolve(ROOT, meta.relPath);
  // Realpath containment inside Harness Kit root
  const realRoot = fs.realpathSync(ROOT);
  if (!fs.existsSync(absScript)) {
    throw new Error(`Script file missing on disk: ${meta.relPath}`);
  }
  const realScript = fs.realpathSync(absScript);
  if (!realScript.startsWith(realRoot + path.sep)) {
    throw new Error(`Refused to execute script outside Harness Kit root: ${scriptId}`);
  }

  const safeArgs = Array.isArray(args) ? args.map((a) => String(a)) : [];
  const bin = meta.runtime === 'python3' ? (findBin('python3') || 'python3') : process.execPath;
  const argv = meta.runtime === 'python3' ? ['-B', realScript, ...safeArgs] : [realScript, ...safeArgs];
  return execStep(scriptId, bin, argv, { cwd: opts.cwd || process.cwd(), timeout: opts.timeout || 45_000 });
}

module.exports = {
  ALLOWLISTED_SCRIPTS,
  DOMAIN_GATES,
  AST_GREP_CONFIG,
  runGate,
  listScripts,
  runAllowlistedScript,
};
