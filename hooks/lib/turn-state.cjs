'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const { resolveStateDir } = require('../../scripts/pack-manager.cjs');
const {
  deriveProjectScope,
  withMemoryLock,
  writeFileAtomic,
  assertNotSymlink,
  normalizeVerificationCommand,
  sanitizeAndRedact,
} = require('../../scripts/memory-engine.cjs');
const {
  isSensitivePath,
  decodeQuotedString,
  resolveNearestRealpath,
  splitShellSegmentsPreservingQuotes,
  resolveCdTarget,
} = require('./security.cjs');
const { isValidVerifySegment, readRecentReceipts, verifyReceipt } = require('./receipts.cjs');

let _kitCanonicalRoot = null;
function getKitCanonicalRoot() {
  if (_kitCanonicalRoot === null) {
    _kitCanonicalRoot = resolveCanonicalRepoRoot(path.resolve(__dirname, '..', '..'));
  }
  return _kitCanonicalRoot;
}

function evaluateVerifyScope(cwd, command) {
  const baseCwd = path.resolve(cwd || process.cwd());
  const repoRoot = resolveCanonicalRepoRoot(baseCwd);
  const cmdStr = String(command || '').trim();
  if (!cmdStr) return { fullRepo: true, clearsTurnState: true };

  let activeCwd = baseCwd;
  let verifySeg = '';
  let verifyCwd = baseCwd;
  for (const seg of splitShellSegmentsPreservingQuotes(cmdStr)) {
    if (isValidVerifySegment(seg) || ANCHORED_HARNESS_GATE_RE.test(seg)) {
      verifySeg = seg;
      verifyCwd = activeCwd;
    }
    const nextDir = resolveCdTarget(seg, activeCwd);
    if (nextDir) activeCwd = nextDir;
  }

  const targetSeg = verifySeg || cmdStr;
  if (/\bharness\s+(?:doctor|verify)\b/i.test(targetSeg)) {
    const isKitRepo = repoRoot === getKitCanonicalRoot();
    return { fullRepo: isKitRepo, clearsTurnState: isKitRepo };
  }

  const gateMatch = targetSeg.match(ANCHORED_HARNESS_GATE_RE);
  if (gateMatch) {
    const tokens = (gateMatch[1] || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => t.replace(/\\(.)/g, '$1').replace(/^["']|["']$/g, ''));
    const positionals = tokens.filter((t) => t && !t.startsWith('-'));
    // positionals[0] is domain, positionals[1] (optional) is target dir
    const rawDirArg = positionals[1] || '.';
    const expanded = rawDirArg === '~'
      ? os.homedir()
      : (rawDirArg.startsWith('~/') ? path.join(os.homedir(), rawDirArg.slice(2)) : rawDirArg);
    const resolvedDir = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(verifyCwd, expanded);
    let canonicalTarget = resolvedDir;
    try { canonicalTarget = resolveNearestRealpath(resolvedDir); } catch {}
    const isFull = canonicalTarget === repoRoot;
    return { fullRepo: isFull, clearsTurnState: isFull };
  }

  return { fullRepo: true, clearsTurnState: true };
}

const EDIT_TOOL_RE = /^(?:write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content|write|edit|multiedit|apply_patch|create_file)$/i;
const CODE_EDIT_EXT_RE = /\.(?:js|cjs|mjs|ts|tsx|jsx|css|scss|less|html|htm|vue|svelte|astro|py|go|rs|java|kt|rb|php|sql|prisma|sh|bash|yml|yaml|json|toml)$/i;
const PATCH_FILE_RE = /^\*\*\*\s+(?:(?:Update|Add|Delete)\s+File|Move to):\s*(.+)$/gm;
const JSONC_PATH_RE = /(?:^|\/)(?:tsconfig(?:\.[^/]+)?|jsconfig)\.json$|(?:^|\/)\.vscode\/[^/]+\.json$/i;
const SCRATCH_ARTIFACT_RE = /\/\.gemini\/antigravity\/brain\/[^/]+(?:\/|$)|\/orca\/chat-scratch\/[^/]+(?:\/|$)/;
const REDACTION_TEST_RE = /(?:^|\/)(?:tests?|__tests__)\/.*(?:security|secret|redact|memory|v5-runtime|gate-runner)[^/]*$/i;

const EDIT_DOOM_THRESHOLD = 5;
const FAIL_DOOM_THRESHOLD = 3;
const DOMAIN_NUDGE_THRESHOLD = 3;
const MAX_STOP_BLOCKS = 2;
const EDIT_TTL_MS = 4 * 3600 * 1000;

const DOMAIN_SPECIALIST_MAP = {
  fe: 'frontend-engineer/ui-qa',
  be: 'backend-architect',
  db: 'database-optimizer',
  devops: 'devops-automator',
  security: 'security-auditor',
  tests: 'tester',
  data: 'media-producer',
  growth: 'growth-strategist',
  ai: 'backend-architect',
};

const DOMAIN_BUILDER_MAP = {
  fe: 'frontend-engineer',
  be: 'backend-architect',
  db: 'database-optimizer',
  devops: 'devops-automator',
  security: 'backend-architect',
  tests: 'tester',
  data: 'media-producer',
  growth: 'growth-strategist',
  ai: 'backend-architect',
};

const GATEABLE_DOMAINS = new Set(['fe', 'be', 'db', 'devops', 'security', 'data', 'growth', 'ai']);
const VERIFIER_ROLES = new Set(['code-reviewer', 'security-auditor', 'ui-qa']);
const MAX_STATE_BYTES = 256 * 1024;
const MAX_FUTURE_SKEW_MS = 60_000;

function isChildSubagentPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  return Boolean(
    payload.agent_id ||
    payload.agentId ||
    payload.agent_type ||
    payload.agentType ||
    payload.parentConversationId ||
    payload.parent_conversation_id ||
    payload.isSubagent === true
  );
}

const KNOWN_SPECIALISTS = new Set([
  'backend-architect',
  'code-reviewer',
  'database-optimizer',
  'debugger',
  'devops-automator',
  'docs-manager',
  'frontend-engineer',
  'git-manager',
  'growth-strategist',
  'media-producer',
  'planner',
  'researcher',
  'security-auditor',
  'tester',
  'ui-qa',
]);

function classifyFileDomain(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm) return null;
  if (/(?:^|\/)(?:tests?|__tests__|spec|e2e)\//i.test(norm) || /\.(?:test|spec)\.[a-z0-9]+$/i.test(norm)) {
    return 'tests';
  }
  if (/(?:^|\/)(?:Dockerfile(?:\.[^/]+)?|docker-compose\.ya?ml|wrangler\.(?:toml|jsonc?)|\.github\/workflows\/[^/]+\.ya?ml)$/i.test(norm)) {
    return 'devops';
  }
  if (/\.(?:sql|prisma)$/i.test(norm) || /(?:^|\/)(?:migrations?|prisma|drizzle)\//i.test(norm)) {
    return 'db';
  }
  if (
    /(?:^|\/|[._-])(?:auth|security|rbac|acl|oauth|jwt|webhook|crypto|session|policy|permission|guard)(?:\/|[^/]*\.)/i.test(norm)
    && /\.(?:js|cjs|mjs|ts|tsx|py|go|rs|php|rb)$/i.test(norm)
  ) {
    return 'security';
  }
  if (/(?:^|\/)(?:polars|etl|parquet|duckdb|remotion|ffmpeg|media)(?:\/|[^/]*\.)/i.test(norm) && /\.(?:py|js|cjs|mjs|ts|tsx)$/i.test(norm)) {
    return 'data';
  }
  if (/(?:^|\/)(?:seo|sitemap|robots|humanizer|copywriting)(?:\/|[^/]*\.)/i.test(norm) && /\.(?:js|cjs|mjs|ts|tsx|py|html)$/i.test(norm)) {
    return 'growth';
  }
  if (/\.(?:tsx|jsx|css|scss|less|html|htm|vue|svelte|astro)$/i.test(norm) || /(?:^|\/)(?:components|pages|views|styles|frontend)\//i.test(norm)) {
    return 'fe';
  }
  if (/(?:^|\/)(?:mcp|cognee|graphify|rag|embedding|vector)(?:\/|[^/]*\.)/i.test(norm) && /\.(?:js|cjs|mjs|ts|py|go|rs)$/i.test(norm)) {
    return 'ai';
  }
  if (/(?:^|\/)(?:api|routes?|controllers?|services?|server|backend|handlers?|middleware)\//i.test(norm)) {
    return 'be';
  }
  return null;
}

const ANCHORED_CMD_PREFIX_RE = String.raw`^\s*(?:(?:[A-Za-z_]\w*=\S*|timeout\s+\S+|rtk|npx|bunx|pnpm\s+(?:exec|dlx)|node)\s+)*`;
const ANCHORED_HARNESS_GATE_RE = new RegExp(`${ANCHORED_CMD_PREFIX_RE}(?:\\S*\\/)?(?:bin\\/)?harness\\s+gate\\b(.*)$`, 'i');
const ANCHORED_HARNESS_SCRIPT_RE = new RegExp(`${ANCHORED_CMD_PREFIX_RE}(?:\\S*\\/)?(?:bin\\/)?harness\\s+script\\s+run\\s+([a-z][a-z0-9_-]{1,63})(?=\\s|$)(.*)$`, 'i');
const NON_EXEC_HELP_RE = /(?:^|\s)(?:-h|-V|--help|--version|--dry-run)(?=\s|$)/i;
const FORBIDDEN_DOMAIN_NAMES = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty']);

function extractGateDomainFromCommand(command) {
  const cmd = String(command || '').trim();
  if (!cmd) return null;
  let found = null;
  for (const seg of splitShellSegmentsPreservingQuotes(cmd)) {
    const trimmed = seg.trim();
    if (!trimmed || trimmed.startsWith('!')) continue;
    const m = trimmed.match(ANCHORED_HARNESS_GATE_RE);
    if (!m) continue;
    const tail = m[1] || '';
    if (NON_EXEC_HELP_RE.test(tail)) continue;
    const tokens = tail
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => t.replace(/^["']|["']$/g, ''));
    const domainTok = tokens.find((t) => t && !t.startsWith('-'));
    if (!domainTok || !/^[a-z][a-z0-9_-]{0,23}$/i.test(domainTok)) continue;
    const lower = domainTok.toLowerCase();
    if (FORBIDDEN_DOMAIN_NAMES.has(lower)) continue;
    found = lower;
  }
  return found;
}

function isGateSegmentAuthoritative(command) {
  const cmd = String(command || '').trim();
  if (!cmd) return false;
  const masked = cmd.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, '""');
  const parts = masked.split(/(\|\||&&|;|\n|\||(?<![<>&|0-9])&(?![>&]))/);
  let lastGateIdx = -1;
  for (let i = 0; i < parts.length; i += 2) {
    const seg = parts[i].trim();
    if (seg && !seg.startsWith('!') && ANCHORED_HARNESS_GATE_RE.test(seg) && !NON_EXEC_HELP_RE.test(seg)) {
      lastGateIdx = i;
    }
  }
  if (lastGateIdx < 0) return false;
  for (let i = 1; i < lastGateIdx; i += 2) {
    if (parts[i] === '||' || parts[i] === '&') return false;
  }
  for (let i = lastGateIdx + 1; i < parts.length; i += 2) {
    if (parts[i] !== '&&') return false;
  }
  return true;
}

function extractScriptRunFromCommand(command) {
  const cmd = String(command || '').trim();
  if (!cmd) return null;
  let found = null;
  for (const seg of splitShellSegmentsPreservingQuotes(cmd)) {
    const trimmed = seg.trim();
    if (!trimmed || trimmed.startsWith('!')) continue;
    const m = trimmed.match(ANCHORED_HARNESS_SCRIPT_RE);
    if (!m) continue;
    const tail = m[2] || '';
    if (NON_EXEC_HELP_RE.test(tail)) continue;
    const sid = m[1].toLowerCase();
    if (FORBIDDEN_DOMAIN_NAMES.has(sid)) continue;
    found = sid;
  }
  return found;
}

function hasRecentDomainGateReceipt(repoRoot, domain, minTs, opts = {}) {
  const receipts = readRecentReceipts({ ...opts, limit: 100 });
  const rootCache = new Map();
  const cachedRoot = (dir) => {
    if (!rootCache.has(dir)) rootCache.set(dir, resolveCanonicalRepoRoot(dir));
    return rootCache.get(dir);
  };
  return receipts.some((r) => {
    if (!r || r.exitCode !== 0 || !r.cwd || r.fullRepo === false) return false;
    const gDom = extractGateDomainFromCommand(r.command);
    if (gDom !== domain && gDom !== 'all') return false;
    const rTs = Date.parse(r.ts || '');
    if (!Number.isFinite(rTs) || rTs < minTs) return false;
    if (cachedRoot(r.cwd) !== repoRoot) return false;
    return verifyReceipt(r, opts);
  });
}

const INLINE_SECRET_PATTERNS = [
  { label: 'PEM private key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { label: 'OpenAI/Anthropic/Stripe API key', re: /\b(?:sk-(?:proj|ant|live|test)-[a-zA-Z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{20,}|whsec_[0-9a-zA-Z]{20,})\b/ },
  { label: 'GitHub/GitLab/Slack/npm/SendGrid token', re: /\b(?:gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|glpat-[a-zA-Z0-9_-]{20,}|xox[baprs]-[a-zA-Z0-9-]{15,}|npm_[a-zA-Z0-9]{20,}|SG\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,})\b/ },
  { label: 'AWS access key', re: /\b(?:AKIA(?!IOSFODNN7EXAMPLE)|ASIA)[0-9A-Z]{16}\b/ },
  { label: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { label: 'Database DSN with credentials', re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s'"`]+:(?!password\b|pass\b|secret\b|changeme\b|example\b|\$\{|%s|your_)[^@\s'"`]{8,}@[^\s'"`]+/i },
];

function resolveCanonicalRepoRoot(cwd) {
  const resolved = path.resolve(cwd || process.cwd());
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: resolved,
      encoding: 'utf8',
      timeout: 800,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (top) {
      try { return fs.realpathSync(top); } catch { return path.resolve(top); }
    }
  } catch {}
  try { return fs.realpathSync(resolved); } catch { return resolved; }
}

function sessionSuffix(sessionId) {
  if (!sessionId || typeof sessionId !== 'string' || !sessionId.trim()) return '';
  return `-${crypto.createHash('sha256').update(sessionId.trim()).digest('hex').slice(0, 10)}`;
}

function stateFilePath(cwd, opts = {}) {
  const stateDir = resolveStateDir(opts);
  const repoRoot = resolveCanonicalRepoRoot(cwd || process.cwd());
  const scope = deriveProjectScope(repoRoot);
  const suffix = sessionSuffix(opts.sessionId);
  return { stateDir, repoRoot, scope, filePath: path.join(stateDir, `turn-state-${scope}${suffix}.json`) };
}

function emptyState() {
  return {
    lastEditTs: 0,
    editedFiles: [],
    editCounts: {},
    domainEdits: {},
    domainEditTs: {},
    nudgedDomains: [],
    dispatchedSpecialists: {},
    nudgedSpecialists: [],
    auditWave: { lastEditTs: 0, files: [], domains: {}, verifierStopBlocks: 0 },
    verifierStopBlocks: 0,
    failCmd: '',
    failStreak: 0,
    stopBlocks: 0,
  };
}

function readStateUnlocked(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      assertNotSymlink(filePath);
      const lst = fs.lstatSync(filePath);
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > MAX_STATE_BYTES) return emptyState();
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return emptyState();
}

function isEditToolName(toolName) {
  return EDIT_TOOL_RE.test(String(toolName || '').trim());
}

function extractEditedFilePaths(toolName, args, cwd) {
  const baseCwd = path.resolve(cwd || process.cwd());
  const found = [];
  const addPath = (raw) => {
    if (typeof raw !== 'string') return;
    const decoded = decodeQuotedString(raw.trim()).trim();
    if (!decoded) return;
    const abs = path.isAbsolute(decoded) ? path.resolve(decoded) : path.resolve(baseCwd, decoded);
    if (!found.includes(abs)) found.push(abs);
  };

  if (typeof args === 'string') {
    PATCH_FILE_RE.lastIndex = 0;
    let m;
    while ((m = PATCH_FILE_RE.exec(args)) !== null) {
      addPath(m[1]);
    }
    return found;
  }

  if (!args || typeof args !== 'object') return found;

  for (const key of ['Path', 'TargetFile', 'file_path', 'filePath', 'path', 'AbsolutePath']) {
    if (typeof args[key] === 'string' && args[key].trim()) {
      addPath(args[key]);
    }
  }

  if (/apply_patch/i.test(String(toolName || '')) || typeof args.patch === 'string' || typeof args.input === 'string') {
    for (const key of ['input', 'patch', 'command', 'cmd']) {
      if (typeof args[key] !== 'string') continue;
      PATCH_FILE_RE.lastIndex = 0;
      let m;
      while ((m = PATCH_FILE_RE.exec(args[key])) !== null) {
        addPath(m[1]);
      }
    }
  }

  return found;
}

function extractEditedFilePath(args, cwd) {
  return extractEditedFilePaths('', args, cwd)[0] || '';
}

function isCodeFile(filePath) {
  if (!filePath) return false;
  const base = path.basename(String(filePath));
  if (/^Dockerfile(?:\.[a-z0-9_-]+)?$/i.test(base)) return true;
  return CODE_EDIT_EXT_RE.test(filePath);
}

function recordCodeEdit(cwd, filePath, opts = {}) {
  if (!isCodeFile(filePath)) {
    return { tracked: false, doomLoopWarning: '', domainGateWarning: '', shiftLeftNudge: null, editCount: 0 };
  }
  const normFile = path.resolve(filePath).replace(/\\/g, '/');
  if (SCRATCH_ARTIFACT_RE.test(normFile)) {
    return { tracked: false, doomLoopWarning: '', domainGateWarning: '', shiftLeftNudge: null, editCount: 0 };
  }

  const { stateDir, repoRoot, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  let resolvedFile = path.resolve(filePath);
  try { resolvedFile = resolveNearestRealpath(resolvedFile); } catch {}
  const rel = path.relative(repoRoot, resolvedFile).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return { tracked: false, doomLoopWarning: '', domainGateWarning: '', shiftLeftNudge: null, editCount: 0 };
  }

  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const domain = classifyFileDomain(rel);

  return withMemoryLock(stateDir, () => {
    const st = readStateUnlocked(sf);
    if (st.lastEditTs > 0 && now - st.lastEditTs > EDIT_TTL_MS) {
      st.editedFiles = [];
      st.editCounts = {};
      st.domainEdits = {};
      st.domainEditTs = {};
      st.nudgedDomains = [];
      st.nudgedSpecialists = [];
      st.verifierStopBlocks = 0;
      st.stopBlocks = 0;
    }
    st.lastEditTs = now;
    st.stopBlocks = 0; // Fresh edit resets stop-block retry budget
    st.verifierStopBlocks = 0;
    const files = Array.isArray(st.editedFiles) ? st.editedFiles : [];
    if (!files.includes(rel)) files.push(rel);
    st.editedFiles = files.slice(-20);

    // Maintain cumulative auditWave across unit-test passes until Tier-2 independent verifiers run
    let wave = st.auditWave && typeof st.auditWave === 'object' && !Array.isArray(st.auditWave)
      ? st.auditWave
      : { lastEditTs: 0, files: [], domains: {}, verifierStopBlocks: 0 };
    if (wave.lastEditTs > 0 && now - wave.lastEditTs > EDIT_TTL_MS) {
      wave = { lastEditTs: 0, files: [], domains: {}, verifierStopBlocks: 0 };
      st.nudgedSpecialists = [];
    }
    wave.lastEditTs = now;
    wave.verifierStopBlocks = 0;
    const wFiles = Array.isArray(wave.files) ? wave.files : [];
    if (!wFiles.includes(rel)) wFiles.push(rel);
    wave.files = wFiles.slice(-40);
    wave.domains = wave.domains && typeof wave.domains === 'object' && !Array.isArray(wave.domains) ? wave.domains : {};
    if (domain) {
      const wDom = Array.isArray(wave.domains[domain]) ? wave.domains[domain] : [];
      if (!wDom.includes(rel)) wDom.push(rel);
      wave.domains[domain] = wDom.slice(-30);
    }
    st.auditWave = wave;
    // Invalidate prior read-only verifier timestamps whenever a fresh code edit lands (enforces Round-2 re-audit!)
    if (st.dispatchedSpecialists && typeof st.dispatchedSpecialists === 'object' && !Array.isArray(st.dispatchedSpecialists)) {
      for (const vRole of VERIFIER_ROLES) {
        delete st.dispatchedSpecialists[vRole];
      }
    }

    const rawCounts = st.editCounts && typeof st.editCounts === 'object' && !Array.isArray(st.editCounts) ? st.editCounts : {};
    const safeCounts = Object.create(null);
    const prevKeys = Object.keys(rawCounts).filter((k) => !FORBIDDEN_DOMAIN_NAMES.has(k.toLowerCase())).slice(-39);
    for (const k of prevKeys) {
      if (typeof rawCounts[k] === 'number' && Number.isFinite(rawCounts[k])) safeCounts[k] = rawCounts[k];
    }
    const countKey = FORBIDDEN_DOMAIN_NAMES.has(rel.toLowerCase()) ? `file:${rel}` : rel;
    safeCounts[countKey] = (Number(safeCounts[countKey]) || 0) + 1;
    st.editCounts = safeCounts;

    st.domainEdits = st.domainEdits && typeof st.domainEdits === 'object' && !Array.isArray(st.domainEdits) ? st.domainEdits : {};
    st.domainEditTs = st.domainEditTs && typeof st.domainEditTs === 'object' && !Array.isArray(st.domainEditTs) ? st.domainEditTs : {};
    st.nudgedDomains = Array.isArray(st.nudgedDomains) ? st.nudgedDomains : [];

    let domainGateWarning = '';
    let shiftLeftNudge = null;
    if (domain) {
      const list = Array.isArray(st.domainEdits[domain]) ? st.domainEdits[domain] : [];
      if (!list.includes(rel)) list.push(rel);
      st.domainEdits[domain] = list.slice(-30);
      st.domainEditTs[domain] = now;

      if (GATEABLE_DOMAINS.has(domain) && list.length >= DOMAIN_NUDGE_THRESHOLD && !st.nudgedDomains.includes(domain)) {
        const verified = hasRecentDomainGateReceipt(repoRoot, domain, now - 15 * 60 * 1000, opts);
        if (!verified) {
          st.nudgedDomains.push(domain);
          const specialist = DOMAIN_SPECIALIST_MAP[domain] || 'code-reviewer';
          domainGateWarning = `[Shift-Left] ${list.length} ${domain} files edited without gate -> run \`harness gate ${domain} .\` or dispatch ${specialist}.`;
          shiftLeftNudge = { domain, fileCount: list.length, specialist, gateCmd: `harness gate ${domain} .` };
        }
      }
    }

    writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);

    const editCount = st.editCounts[countKey];
    const doomLoopWarning = editCount >= EDIT_DOOM_THRESHOLD
      ? `[HarnessKit Doom-Loop Breaker] "${rel}" edited ${editCount} times without a clean pass. Step back, re-read the root cause (/harness:fix), and verify assumptions before editing again.`
      : '';
    return { tracked: true, rel, domain, editCount, doomLoopWarning, domainGateWarning, shiftLeftNudge };
  });
}

function recordVerifyOutcomeUnlocked(cwd, command, exitCode, opts = {}) {
  const { filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  const norm = normalizeVerificationCommand(command) || String(command || '').slice(0, 120);
  const eventTs = typeof opts.eventTs === 'number' && Number.isFinite(opts.eventTs) ? opts.eventTs : Date.now();
  const evalScope = evaluateVerifyScope(cwd, command);
  const clearsTurnState = typeof opts.clearsTurnState === 'boolean'
    ? opts.clearsTurnState
    : evalScope.clearsTurnState;
  const fullRepo = typeof opts.fullRepo === 'boolean' ? opts.fullRepo : evalScope.fullRepo;
  const st = readStateUnlocked(sf);
  if (exitCode === 0) {
    const gateDom = extractGateDomainFromCommand(command);
    if (clearsTurnState && (!st.lastEditTs || eventTs >= st.lastEditTs)) {
      st.lastEditTs = 0;
      st.editedFiles = [];
      st.editCounts = {};
      st.domainEdits = {};
      st.domainEditTs = {};
      st.nudgedDomains = [];
      st.stopBlocks = 0;
    } else if (gateDom && fullRepo) {
      st.domainEdits = st.domainEdits && typeof st.domainEdits === 'object' ? st.domainEdits : {};
      st.domainEditTs = st.domainEditTs && typeof st.domainEditTs === 'object' ? st.domainEditTs : {};
      st.nudgedDomains = Array.isArray(st.nudgedDomains) ? st.nudgedDomains : [];
      if (gateDom === 'all') {
        if (!st.lastEditTs || eventTs >= st.lastEditTs) {
          st.domainEdits = {};
          st.domainEditTs = {};
          st.nudgedDomains = [];
        }
      } else {
        const domTs = Number(st.domainEditTs[gateDom]) || Number(st.lastEditTs) || 0;
        if (eventTs >= domTs) {
          delete st.domainEdits[gateDom];
          delete st.domainEditTs[gateDom];
          st.nudgedDomains = st.nudgedDomains.filter((d) => d !== gateDom);
        }
      }
    }
    st.failCmd = '';
    st.failStreak = 0;
    writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
    return { doomLoopWarning: '', streak: 0 };
  }
  if (st.failCmd === norm) {
    st.failStreak = (Number(st.failStreak) || 0) + 1;
  } else {
    st.failCmd = norm;
    st.failStreak = 1;
  }
  writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
  const doomLoopWarning = st.failStreak >= FAIL_DOOM_THRESHOLD
    ? `[HarnessKit Doom-Loop Breaker] Verification command "${norm}" failed ${st.failStreak} consecutive times. Stop retrying blindly — switch to 4-phase root-cause analysis (/harness:fix).`
    : '';
  return { doomLoopWarning, streak: st.failStreak };
}

function recordVerifyOutcome(cwd, command, exitCode, opts = {}) {
  const { stateDir } = stateFilePath(cwd || process.cwd(), opts);
  return withMemoryLock(stateDir, () => recordVerifyOutcomeUnlocked(cwd, command, exitCode, opts));
}

function runFastEditSensors(filePath) {
  const warnings = [];
  if (!filePath) return { ok: true, warnings };
  const resolved = path.resolve(filePath);
  if (isSensitivePath(resolved)) return { ok: true, warnings };

  let stat;
  try {
    stat = fs.lstatSync(resolved);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 512 * 1024) return { ok: true, warnings };
  } catch {
    return { ok: true, warnings };
  }

  const normPath = resolved.replace(/\\/g, '/');
  const ext = path.extname(resolved).toLowerCase();
  const base = path.basename(resolved);

  // 1. Fast syntax sensor (<150ms)
  if (ext === '.js' || ext === '.cjs' || ext === '.mjs') {
    const r = spawnSync(process.execPath, ['--check', '--', resolved], { encoding: 'utf8', timeout: 2500 });
    if (!r.error && r.status !== 0) {
      const msg = sanitizeAndRedact((r.stderr || r.stdout || 'syntax error').split('\n').slice(0, 3).join(' '), 220);
      warnings.push(`[Syntax Sensor] ${base}: ${msg}`);
    }
  } else if (ext === '.json' && !JSONC_PATH_RE.test(normPath)) {
    try {
      JSON.parse(fs.readFileSync(resolved, 'utf8'));
    } catch (err) {
      warnings.push(`[Syntax Sensor] ${base}: invalid JSON (${sanitizeAndRedact(err.message, 160)})`);
    }
  } else if (ext === '.py') {
    const r = spawnSync('python3', ['-I', '-B', '-c', "import ast,sys; ast.parse(open(sys.argv[1],'rb').read(), sys.argv[1])", resolved], {
      encoding: 'utf8',
      timeout: 2500,
      cwd: os.tmpdir(),
    });
    if (r.status !== 0 && !r.error) {
      const msg = sanitizeAndRedact((r.stderr || 'Python syntax error').split('\n').slice(-2).join(' '), 220);
      warnings.push(`[Syntax Sensor] ${base}: ${msg}`);
    }
  }

  // 2. Fast inline secret-leak sensor (<10ms; only exempts dedicated redaction/security test suites)
  if (!REDACTION_TEST_RE.test(normPath)) {
    try {
      const content = fs.readFileSync(resolved, 'utf8');
      for (const pat of INLINE_SECRET_PATTERNS) {
        if (pat.re.test(content)) {
          warnings.push(`[Secret Sensor] Potential hardcoded ${pat.label} detected in ${base}! Move secrets to env vars immediately.`);
          break;
        }
      }
    } catch {}
  }

  // 3. Fast Inventory Drift Sensor for Harness Kit metric-bearing docs (skips git ls-files & root walk)
  try {
    const realResolved = fs.realpathSync(resolved);
    const relFromKit = path.relative(getKitCanonicalRoot(), realResolved).replace(/\\/g, '/');
    const METRIC_DOCS = new Set([
      'README.md',
      'docs/CHERRY_PICK_MATRIX.md',
      'docs/ABSORB_MANIFEST.json',
      'skills/domains/domains.json',
    ]);
    if (METRIC_DOCS.has(relFromKit)) {
      const { checkReadmeDrift } = require('../../scripts/inventory.cjs');
      const drift = checkReadmeDrift(getKitCanonicalRoot(), null, { fast: true });
      if (!drift.ok && drift.drifts.length > 0) {
        const sample = drift.drifts.slice(0, 2).join('; ');
        warnings.push(`[Inventory Drift Sensor] ${drift.drifts.length} stale metric(s): ${sample}. Run \`harness inventory --check-drift\` to fix.`);
      }
    }
  } catch {}

  return { ok: warnings.length === 0, warnings };
}

function getTurnStateStatus(cwd, opts = {}) {
  const { stateDir, repoRoot, scope, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const candidates = [];

  if (opts.sessionId) {
    if (fs.existsSync(sf)) candidates.push(sf);
  } else if (fs.existsSync(stateDir)) {
    const prefix = `turn-state-${scope}`;
    try {
      for (const name of fs.readdirSync(stateDir)) {
        if (name === `${prefix}.json` || (name.startsWith(`${prefix}-`) && name.endsWith('.json'))) {
          candidates.push(path.join(stateDir, name));
        }
      }
    } catch {}
  }

  let latestEditTs = 0;
  const dirtySet = new Set();
  for (const fp of candidates) {
    const st = readStateUnlocked(fp);
    if (!st.lastEditTs || st.lastEditTs <= 0 || now - st.lastEditTs > EDIT_TTL_MS) continue;
    if (st.lastEditTs > latestEditTs) latestEditTs = st.lastEditTs;
    for (const f of (Array.isArray(st.editedFiles) ? st.editedFiles : [])) dirtySet.add(f);
  }

  return {
    repoRoot,
    lastEditTs: latestEditTs,
    editedFiles: [...dirtySet],
  };
}

function getDirtyDomains(cwd, opts = {}) {
  const { stateDir, repoRoot, scope, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const threshold = typeof opts.threshold === 'number' ? opts.threshold : DOMAIN_NUDGE_THRESHOLD;
  const candidates = [];

  if (opts.sessionId) {
    if (fs.existsSync(sf)) candidates.push(sf);
  } else if (fs.existsSync(stateDir)) {
    const prefix = `turn-state-${scope}`;
    try {
      for (const name of fs.readdirSync(stateDir)) {
        if (name === `${prefix}.json` || (name.startsWith(`${prefix}-`) && name.endsWith('.json'))) {
          candidates.push(path.join(stateDir, name));
        }
      }
    } catch {}
  }

  const byDomain = new Map();
  const latestTsByDomain = new Map();
  for (const fp of candidates) {
    const st = readStateUnlocked(fp);
    if (!st.lastEditTs || st.lastEditTs <= 0 || now - st.lastEditTs > EDIT_TTL_MS) continue;
    const dMap = st.domainEdits && typeof st.domainEdits === 'object' ? st.domainEdits : {};
    const tsMap = st.domainEditTs && typeof st.domainEditTs === 'object' ? st.domainEditTs : {};
    for (const [dom, files] of Object.entries(dMap)) {
      if (!Array.isArray(files) || files.length === 0) continue;
      if (!byDomain.has(dom)) byDomain.set(dom, new Set());
      for (const f of files) byDomain.get(dom).add(f);
      const domTs = Number(tsMap[dom]) || st.lastEditTs;
      if (domTs > (latestTsByDomain.get(dom) || 0)) latestTsByDomain.set(dom, domTs);
    }
  }

  const out = [];
  for (const [domain, fileSet] of byDomain.entries()) {
    if (!GATEABLE_DOMAINS.has(domain) || fileSet.size < threshold) continue;
    const domTs = latestTsByDomain.get(domain) || 0;
    if (hasRecentDomainGateReceipt(repoRoot, domain, domTs, opts)) continue;
    out.push({
      domain,
      fileCount: fileSet.size,
      specialist: DOMAIN_SPECIALIST_MAP[domain] || 'code-reviewer',
      gateCmd: `harness gate ${domain} .`,
    });
  }
  return out.sort((a, b) => b.fileCount - a.fileCount || a.domain.localeCompare(b.domain));
}

function recordSpecialistDispatch(cwd, agentName, opts = {}) {
  const clean = String(agentName || '').trim().toLowerCase();
  if (!KNOWN_SPECIALISTS.has(clean)) return { recorded: false };
  const { stateDir, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  return withMemoryLock(stateDir, () => {
    const st = readStateUnlocked(sf);
    const map = st.dispatchedSpecialists && typeof st.dispatchedSpecialists === 'object' && !Array.isArray(st.dispatchedSpecialists)
      ? st.dispatchedSpecialists
      : {};
    // Prune stale or future-spoofed dispatches outside TTL window
    const fresh = Object.create(null);
    for (const [k, v] of Object.entries(map)) {
      if (
        KNOWN_SPECIALISTS.has(k) &&
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v <= now + MAX_FUTURE_SKEW_MS &&
        now - v <= EDIT_TTL_MS
      ) {
        fresh[k] = v;
      }
    }
    fresh[clean] = now;
    st.dispatchedSpecialists = fresh;
    // If all required Tier-2/Tier-1 verifiers for the active auditWave have now been dispatched, clear auditWave cleanly
    const postComp = computeComplianceFromState(st, now);
    if (st.auditWave && st.auditWave.lastEditTs > 0 && postComp.missingVerifiers.length === 0 && postComp.tier !== 'tier-0') {
      st.auditWave = { lastEditTs: 0, files: [], domains: {}, verifierStopBlocks: 0 };
      st.nudgedSpecialists = [];
    }
    writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
    return { recorded: true, agent: clean, ts: now };
  });
}

function computeComplianceFromState(st, now) {
  const empty = {
    tier: 'tier-0',
    editedCount: 0,
    activeDomains: [],
    dispatched: [],
    missingBuilders: [],
    missingVerifiers: [],
  };
  if (!st || typeof st !== 'object') return empty;
  const wave = st.auditWave && typeof st.auditWave === 'object' && Number(st.auditWave.lastEditTs) > 0
    ? st.auditWave
    : null;
  const refEditTs = wave ? Number(wave.lastEditTs) : Number(st.lastEditTs || 0);
  if (!refEditTs || refEditTs <= 0 || now - refEditTs > EDIT_TTL_MS) {
    return empty;
  }

  const editedFiles = wave && Array.isArray(wave.files)
    ? wave.files
    : (Array.isArray(st.editedFiles) ? st.editedFiles : []);
  const dMap = wave && wave.domains && typeof wave.domains === 'object' && !Array.isArray(wave.domains)
    ? wave.domains
    : (st.domainEdits && typeof st.domainEdits === 'object' && !Array.isArray(st.domainEdits) ? st.domainEdits : {});
  const activeDomains = Object.keys(dMap)
    .filter((d) => Array.isArray(dMap[d]) && dMap[d].length > 0 && !FORBIDDEN_DOMAIN_NAMES.has(d))
    .sort();
  const codeDomains = activeDomains.filter((d) => d !== 'tests');
  const maxSingleDomain = activeDomains.reduce((m, d) => Math.max(m, (dMap[d] || []).length), 0);

  const dispMap = st.dispatchedSpecialists && typeof st.dispatchedSpecialists === 'object' && !Array.isArray(st.dispatchedSpecialists)
    ? st.dispatchedSpecialists
    : {};
  const isValidFreshTs = (ts) =>
    typeof ts === 'number' && Number.isFinite(ts) && ts <= now + MAX_FUTURE_SKEW_MS && now - ts <= EDIT_TTL_MS;
  const dispatched = Object.keys(dispMap).filter((k) => KNOWN_SPECIALISTS.has(k) && isValidFreshTs(dispMap[k]));
  const hasBuilderDispatched = (role) => isValidFreshTs(dispMap[role]);
  // Strict causal ordering: verifier MUST be dispatched AFTER the latest edit (no pre-edit grace bypass!)
  const hasFreshVerifier = (role) => isValidFreshTs(dispMap[role]) && dispMap[role] >= refEditTs;

  const isTier2 =
    editedFiles.length >= 6 ||
    codeDomains.length >= 2 ||
    (Array.isArray(dMap.security) && dMap.security.length > 0) ||
    (Array.isArray(dMap.db) && dMap.db.length > 0);
  const isTier1 = !isTier2 && (editedFiles.length >= 3 || maxSingleDomain >= 3);
  const tier = isTier2 ? 'tier-2' : (isTier1 ? 'tier-1' : 'tier-0');

  if (tier === 'tier-0') {
    return { ...empty, editedCount: editedFiles.length, activeDomains, dispatched };
  }

  const missingBuildersSet = new Set();
  for (const dom of activeDomains) {
    const cnt = (dMap[dom] || []).length;
    if (codeDomains.length >= 2 || cnt >= 3) {
      const builder = DOMAIN_BUILDER_MAP[dom];
      if (builder && !hasBuilderDispatched(builder)) {
        missingBuildersSet.add(builder);
      }
    }
  }

  const requiredVerifiers = [];
  if (tier === 'tier-2') {
    requiredVerifiers.push('code-reviewer', 'security-auditor');
    if (Array.isArray(dMap.fe) && dMap.fe.length > 0) requiredVerifiers.push('ui-qa');
  } else if (tier === 'tier-1') {
    requiredVerifiers.push('code-reviewer');
    if (Array.isArray(dMap.fe) && dMap.fe.length > 0) requiredVerifiers.push('ui-qa');
  }
  const missingVerifiers = requiredVerifiers.filter((v) => !hasFreshVerifier(v));

  return {
    tier,
    editedCount: editedFiles.length,
    activeDomains,
    dispatched,
    missingBuilders: [...missingBuildersSet].sort(),
    missingVerifiers,
  };
}

function evaluateSpecialistCompliance(cwd, opts = {}) {
  const { filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  if (!fs.existsSync(sf)) return computeComplianceFromState(null, now);
  return computeComplianceFromState(readStateUnlocked(sf), now);
}

function consumePendingSpecialistNudge(cwd, opts = {}) {
  const { stateDir, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  if (!fs.existsSync(sf)) return '';
  const now = typeof opts.now === 'number' ? opts.now : Date.now();

  return withMemoryLock(stateDir, () => {
    const st = readStateUnlocked(sf);
    const comp = computeComplianceFromState(st, now);
    if (comp.tier === 'tier-0') return '';
    const needed = [...comp.missingBuilders, ...comp.missingVerifiers];
    if (needed.length === 0) return '';

    const prevNudged = Array.isArray(st.nudgedSpecialists) ? st.nudgedSpecialists : [];
    const unseen = needed.filter((r) => !prevNudged.includes(r));
    if (unseen.length === 0) return '';

    st.nudgedSpecialists = [...new Set([...prevNudged, ...unseen])].slice(-20);
    writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);

    const domLabel = comp.activeDomains.length > 0 ? comp.activeDomains.join(',') : 'code';
    const bPart = comp.missingBuilders.length > 0 ? `dispatch builders=[${comp.missingBuilders.join(', ')}] (no monolith) -> ` : '';
    const vPart = comp.missingVerifiers.length > 0 ? `run \`harness_audit_diff\` + verify=[${comp.missingVerifiers.join(', ')}]` : 'run `harness_audit_diff`';
    return `[Specialist-Dispatch Required] ${comp.tier} edits (${domLabel}, ${comp.editedCount}f): ${bPart}${vPart}.`.slice(0, 360);
  });
}

function checkStopTier2VerifierGate(cwd, opts = {}) {
  if (process.env.HARNESS_SKIP_STOP_GATE === '1') {
    return { shouldBlock: false, skipped: 'env', missingVerifiers: [] };
  }
  const { stateDir, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  if (!fs.existsSync(sf)) {
    return { shouldBlock: false, clean: true, missingVerifiers: [] };
  }
  const now = typeof opts.now === 'number' ? opts.now : Date.now();

  return withMemoryLock(stateDir, () => {
    const st = readStateUnlocked(sf);
    const comp = computeComplianceFromState(st, now);
    if (comp.tier !== 'tier-2' || comp.missingVerifiers.length === 0) {
      return { shouldBlock: false, clean: true, missingVerifiers: [] };
    }
    const blocks = Number((st.auditWave && st.auditWave.verifierStopBlocks) ?? st.verifierStopBlocks) || 0;
    if (blocks >= MAX_STOP_BLOCKS) {
      return { shouldBlock: false, capped: true, missingVerifiers: comp.missingVerifiers };
    }
    const nextBlocks = blocks + 1;
    st.verifierStopBlocks = nextBlocks;
    if (st.auditWave && typeof st.auditWave === 'object') {
      st.auditWave.verifierStopBlocks = nextBlocks;
    }
    writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
    const verifiersList = comp.missingVerifiers.join(', ');
    return {
      shouldBlock: true,
      verifierStopBlocks: nextBlocks,
      missingVerifiers: comp.missingVerifiers,
      reason: `[HarnessKit Builder!=Breaker Gate] Tier-2 edits (${comp.activeDomains.join(',') || 'code'}, ${comp.editedCount}f) require \`harness_audit_diff\` and independent read-only verifiers before finishing (${nextBlocks}/${MAX_STOP_BLOCKS}): ${verifiersList}.`,
    };
  });
}

function checkStopVerificationGate(cwd, opts = {}) {
  if (process.env.HARNESS_SKIP_STOP_GATE === '1') {
    return { shouldBlock: false, skipped: 'env' };
  }
  const { stateDir, repoRoot, filePath: sf } = stateFilePath(cwd || process.cwd(), opts);
  if (!fs.existsSync(sf)) {
    return { shouldBlock: false, clean: true };
  }
  const now = typeof opts.now === 'number' ? opts.now : Date.now();

  return withMemoryLock(stateDir, () => {
    const st = readStateUnlocked(sf);
    if (!st.lastEditTs || st.lastEditTs <= 0) {
      return { shouldBlock: false, clean: true };
    }

    if (now - st.lastEditTs > EDIT_TTL_MS) {
      st.lastEditTs = 0;
      st.editedFiles = [];
      st.editCounts = {};
      st.stopBlocks = 0;
      writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
      return { shouldBlock: false, expired: true };
    }

    // Verify against signed HMAC receipts ledger scoped strictly to the same canonical repo root
    const receipts = readRecentReceipts({ ...opts, limit: 150 });
    const rootCache = new Map();
    const cachedRoot = (dir) => {
      if (!rootCache.has(dir)) rootCache.set(dir, resolveCanonicalRepoRoot(dir));
      return rootCache.get(dir);
    };
    const hasFreshValidPass = receipts.some((r) => {
      if (!r || r.exitCode !== 0) return false;
      if (r.fullRepo === false) return false;
      // `harness doctor` and `harness verify` validate Harness Kit itself, not arbitrary user projects
      if (/\bharness\s+(?:doctor|verify)\b/i.test(String(r.command || '')) && repoRoot !== getKitCanonicalRoot()) {
        return false;
      }
      const rTs = Date.parse(r.ts || '');
      if (!Number.isFinite(rTs) || rTs < st.lastEditTs) return false;
      if (!r.cwd) return false;
      if (cachedRoot(r.cwd) !== repoRoot) return false;
      return verifyReceipt(r, opts);
    });

    if (hasFreshValidPass) {
      st.lastEditTs = 0;
      st.editedFiles = [];
      st.editCounts = {};
      st.domainEdits = {};
      st.domainEditTs = {};
      st.nudgedDomains = [];
      st.stopBlocks = 0;
      writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
      return { shouldBlock: false, verified: true };
    }

    const blocks = Number(st.stopBlocks) || 0;
    if (blocks >= MAX_STOP_BLOCKS) {
      return { shouldBlock: false, capped: true, editedFiles: st.editedFiles || [] };
    }

    st.stopBlocks = blocks + 1;
    writeFileAtomic(sf, JSON.stringify(st, null, 2) + '\n', 0o600);
    const filesLabel = sanitizeAndRedact((st.editedFiles || []).slice(0, 4).join(', '), 180) || 'code files';
    return {
      shouldBlock: true,
      stopBlocks: st.stopBlocks,
      editedFiles: st.editedFiles || [],
      reason: `[HarnessKit Verification Gate] Edited ${filesLabel} without a fresh verified exit-0 test/gate receipt (${st.stopBlocks}/${MAX_STOP_BLOCKS}). Run project tests or \`harness gate security .\` before concluding (or set HARNESS_SKIP_STOP_GATE=1 to bypass).`,
    };
  });
}

module.exports = {
  EDIT_DOOM_THRESHOLD,
  FAIL_DOOM_THRESHOLD,
  DOMAIN_NUDGE_THRESHOLD,
  MAX_STOP_BLOCKS,
  EDIT_TTL_MS,
  DOMAIN_SPECIALIST_MAP,
  DOMAIN_BUILDER_MAP,
  KNOWN_SPECIALISTS,
  isChildSubagentPayload,
  resolveCanonicalRepoRoot,
  evaluateVerifyScope,
  classifyFileDomain,
  extractGateDomainFromCommand,
  isGateSegmentAuthoritative,
  extractScriptRunFromCommand,
  isEditToolName,
  extractEditedFilePath,
  extractEditedFilePaths,
  isCodeFile,
  recordCodeEdit,
  recordSpecialistDispatch,
  evaluateSpecialistCompliance,
  consumePendingSpecialistNudge,
  checkStopTier2VerifierGate,
  recordVerifyOutcome,
  recordVerifyOutcomeUnlocked,
  runFastEditSensors,
  getTurnStateStatus,
  getDirtyDomains,
  checkStopVerificationGate,
};
