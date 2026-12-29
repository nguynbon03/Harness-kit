'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { findBin } = require('./check-clis.cjs');
const { checkCommitProgressSync } = require('../hooks/lib/progress-sync.cjs');
const { sanitizeAndRedact } = require('./memory-engine.cjs');
const { isSensitivePath } = require('../hooks/lib/security.cjs');

const ROOT = path.resolve(__dirname, '..');
const AST_GREP_CONFIG = path.join(ROOT, 'rules', 'ast-grep', 'sgconfig.yml');
const GITLEAKS_CONFIG = path.join(ROOT, 'rules', 'gitleaks.toml');
const OSV_CONFIG = path.join(ROOT, 'rules', 'osv-scanner.toml');

const BLOCKED_SCRIPT_FLAGS = [
  '--html', '--persist', '--output-dir', '--out', '-o',
  '--yes', '-y', '--fetch-sources', '--accept-symlinks', '--write', '--fix',
];
// Blocks argparse prefix abbreviations (--pe, --outp, --htm...) and attached short flags (-o/tmp, -y...)
const BLOCKED_FLAG_PREFIX_RE = /^(?:-(?:o|y)|--(?:html|pe|per|pers|out|yes|fetch|accept|write|fix|page))/i;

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
  },
  'seo-audit-check': {
    domain: 'growth',
    runtime: 'node',
    relPath: 'skills/domains/harness-growth/references/growth-seo-cro/scripts/seo-audit-check.mjs',
    description: 'Deterministic SEO & AEO HTML/metadata audit check (read-only)',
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
  },
  'db-gate': {
    domain: 'db',
    runtime: 'node',
    relPath: 'skills/domains/harness-db/references/db-sql-tuning/scripts/db-gate.mjs',
    description: 'Deterministic SQL, migration, RLS, and pagination gate (read-only)',
  },
  'devops-gate': {
    domain: 'devops',
    runtime: 'node',
    relPath: 'skills/domains/harness-devops/references/cloudflare-docker-deploy/scripts/devops-gate.mjs',
    description: 'Deterministic Dockerfile & CI/CD hardening gate (read-only)',
  },
  'security-gate': {
    domain: 'security',
    runtime: 'node',
    relPath: 'skills/domains/harness-security/references/owasp-defense/scripts/security-gate.mjs',
    description: 'Deterministic OWASP & secret-hygiene verifier gate (read-only)',
  },
};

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
  try {
    const out = execFileSync(bin, args, {
      cwd: opts.cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      maxBuffer: 2 * 1024 * 1024,
      env: opts.env || buildSafeChildEnv(),
    });
    return {
      name,
      ok: true,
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
      ok: false,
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

  return results;
}

const DOMAIN_GATES = {
  security: runDomainSecurity,
  be: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [execStep('payment-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['payment-check'].relPath), targetDir], { cwd: targetDir })];
  },
  payment: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [execStep('payment-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['payment-check'].relPath), targetDir], { cwd: targetDir })];
  },
  db: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [execStep('db-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['db-gate'].relPath), targetDir], { cwd: targetDir })];
  },
  devops: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [execStep('devops-gate', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['devops-gate'].relPath), targetDir], { cwd: targetDir })];
  },
  growth: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('seo-audit-check', process.execPath, [path.join(ROOT, ALLOWLISTED_SCRIPTS['seo-audit-check'].relPath), targetDir], { cwd: targetDir }),
      execStep('work-intel-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-growth/references/solopreneur-work-intel/scripts/work-intel-gate.mjs'), '--self-check'], { cwd: targetDir }),
    ];
  },
  mmo: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('qa-mmo-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-mmo/references/browser-stealth/scripts/qa-mmo-gate.mjs'), '--self-check'], { cwd: targetDir }),
      execStep('clone-check', process.execPath, [path.join(ROOT, 'skills/domains/harness-mmo/references/web-cloner-4stage/scripts/clone-check.mjs'), '--self-check'], { cwd: targetDir }),
      execStep('rea-reverse-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-mmo/references/rea-reverse/scripts/rea-reverse-gate.mjs'), '--self-check'], { cwd: targetDir }),
    ];
  },
  data: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('polars-check', process.execPath, [path.join(ROOT, 'skills/domains/harness-data/references/polars-analytics/scripts/polars-check.mjs'), targetDir], { cwd: targetDir }),
      execStep('media-memory-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-data/references/media-studio/scripts/media-memory-gate.mjs'), '--self-check'], { cwd: targetDir }),
    ];
  },
  ai: (rawDir) => {
    const targetDir = validateTargetDir(rawDir);
    return [
      execStep('codemode-mcp-gate', process.execPath, [path.join(ROOT, 'skills/domains/harness-ai/references/codemode-mcp/scripts/codemode-mcp-gate.mjs'), targetDir], { cwd: targetDir }),
      execStep('cognee-check', process.execPath, [path.join(ROOT, 'skills/domains/harness-ai/references/cognee-graphrag/scripts/cognee-check.mjs'), targetDir], { cwd: targetDir }),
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

function assertReadOnlyScriptArgs(safeArgs, allowedFlags = null, baseCwd = '') {
  const { isSensitivePath } = require('../hooks/lib/security.cjs');
  for (const a of safeArgs) {
    const rawFlag = a.split('=')[0].trim();
    const lower = rawFlag.toLowerCase();
    if (BLOCKED_SCRIPT_FLAGS.includes(lower) || BLOCKED_FLAG_PREFIX_RE.test(lower)) {
      throw new Error(`Blocked write/network flag "${rawFlag}" in read-only script runner`);
    }
    if (allowedFlags && rawFlag.startsWith('-') && !allowedFlags.has(rawFlag)) {
      throw new Error(`Flag "${rawFlag}" is not allowlisted for read-only script`);
    }
    const candidates = new Set([a]);
    const eqIdx = a.indexOf('=');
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
      const hit = isSensitivePath(cand, baseCwd);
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
  const safeCwd = opts.cwd ? validateTargetDir(opts.cwd) : process.cwd();
  if (opts.readOnly !== false) {
    assertReadOnlyScriptArgs(safeArgs, meta.allowedFlags || null, safeCwd);
  }
  const bin = meta.runtime === 'python3' ? (findBin('python3') || 'python3') : process.execPath;
  // -s -E -B isolates user site-packages & PYTHON* env vars while still allowing sibling imports inside ROOT/scripts (never cwd)
  const argv = meta.runtime === 'python3' ? ['-s', '-E', '-B', realScript, ...safeArgs] : [realScript, ...safeArgs];
  return execStep(scriptId, bin, argv, { cwd: safeCwd, timeout: opts.timeout || 45_000 });
}

module.exports = {
  ALLOWLISTED_SCRIPTS,
  BLOCKED_SCRIPT_FLAGS,
  DOMAIN_GATES,
  AST_GREP_CONFIG,
  GITLEAKS_CONFIG,
  runGate,
  listScripts,
  runAllowlistedScript,
};
