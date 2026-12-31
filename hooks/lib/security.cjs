'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SAFE_ENV_SUFFIX_RE = /\.(example|sample|template|dist|schema)$/i;

const SENSITIVE_BASENAME_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /^\.env\*$/i,
  /^\.envrc$/i,
  /^[._]netrc$/i,
  /^\.git-credentials$/i,
  /^\.pgpass$/i,
  /^\.pypirc$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/i,
  /^\.?credentials\.json$/i,
  /^secrets?\.(json|ya?ml|env|toml)$/i,
  /^vault\.env$/i,
  /^\.hmac-key$/i,
  /\.(pem|key|p12|pfx|jks)$/i,
];

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HOME_NORM = os.homedir().replace(/\\/g, '/').replace(/\/+$/, '');
const HOME_ESCAPED = escapeRegExp(HOME_NORM);

const SENSITIVE_PATH_PATTERNS = [
  /(?:^|[\\/])\.ssh(?:[\\/]|$)/i,
  /(?:^|[\\/])\.aws(?:[\\/]|$)/i,
  /(?:^|[\\/])\.gnupg(?:[\\/]|$)/i,
  /(?:^|[\\/])\.codex[\\/]auth\.json$/i,
  /(?:^|[\\/])\.mykit[\\/]personal(?:[\\/]|$)/i,
  /(?:^|[\\/])\.mykit[\\/]vault\.env$/i,
  /(?:^|[\\/])\.harness-kit[\\/](?:state[\\/])?(?:\.hmac-key|receipts\.jsonl|pending-receipts\.json|turn-state-[^\\/]+\.json|preinv-state-[^\\/]+\.json|last-compact(?:-[^\\/]+)?\.json|last-daily-improve(?:-[^\\/]+)?\.json)$/i,
  new RegExp(`^${HOME_ESCAPED}\\/\\.npmrc$`, 'i'),
  new RegExp(`^${HOME_ESCAPED}\\/\\.docker(?:\\/|$)`, 'i'),
  new RegExp(`^${HOME_ESCAPED}\\/\\.kube(?:\\/|$)`, 'i'),
  new RegExp(`^${HOME_ESCAPED}\\/\\.config\\/gh(?:\\/|$)`, 'i'),
];

const DESTRUCTIVE_SHELL_PATTERNS = [
  {
    re: /\b(?:mkfs(?:\.[a-z0-9]+)?|diskutil\s+eraseDisk)\b/i,
    reason: 'Destructive disk formatting command',
  },
  {
    re: /\bdd\s+[^\n]*\bof=\/dev\//i,
    reason: 'Raw block-device write via dd',
  },
  {
    re: /\b(?:DROP\s+DATABASE|DROP\s+SCHEMA|TRUNCATE\s+TABLE)\b/i,
    reason: 'Destructive SQL DDL operation',
  },
  {
    re: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i,
    reason: 'Piping remote script directly into shell',
  },
  {
    re: /<\(\s*(?:curl|wget)\b/i,
    reason: 'Executing remote script via process substitution',
  },
  {
    re: /\b(?:ba|z|da)?sh\s+-[a-zA-Z]*c\s+\$\(\s*(?:curl|wget)\b/i,
    reason: 'Executing remote script via shell command substitution',
  },
];

// Match exact normalized key names only — never substring-match content fields like Target / TargetContent / profile / securityNote
const PATH_KEYS = new Set([
  'path', 'paths', 'file', 'files', 'filepath', 'filepaths', 'filename',
  'absolutepath', 'relativepath', 'targetfile', 'dir', 'directory',
  'directorypath', 'searchpath', 'searchdirectory', 'cwd', 'workdir',
  'workingdirectory', 'uri', 'glob', 'include', 'notebookpath',
  'source', 'destination',
]);
const PATCH_KEYS = new Set(['command', 'cmd', 'patch', 'input']);
const PATCH_HEADER_RE = /^\*\*\*\s+(?:(?:Update|Add|Delete)\s+File|Move to):\s*(.+)$/gm;
const MAX_SCAN_DEPTH = 8;
const MAX_SCAN_NODES = 5000;

function normKey(k) {
  return String(k || '').replace(/[_-]/g, '').toLowerCase();
}

function decodeQuotedString(v) {
  if (typeof v === 'string' && v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      const parsed = JSON.parse(v);
      if (typeof parsed === 'string') return parsed;
    } catch {}
  }
  return v;
}

function stripCommandWrappers(seg) {
  let s = seg.trim();
  const wrapperRes = [
    /^(?:sudo|doas)(?:\s+-[A-Za-z]+(?:\s+[^-\s]\S*)?)*\s+/i,
    /^(?:command|builtin|exec|nohup|time)(?:\s+-[A-Za-z]+)*\s+/i,
    /^nice(?:\s+-n\s*\S+)?\s+/i,
    /^env(?:\s+[A-Za-z_][A-Za-z0-9_]*=\S*)*\s+/i,
    /^(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/,
  ];
  let changed = true;
  while (changed) {
    changed = false;
    for (const re of wrapperRes) {
      const next = s.replace(re, '');
      if (next !== s) {
        s = next.trim();
        changed = true;
      }
    }
  }
  return s;
}

function isDestructiveRmSegment(seg) {
  const stripped = stripCommandWrappers(seg);
  if (!/^(?:[^\s]*\/)?rm(?:\s|$)/i.test(stripped)) return false;
  const parts = stripped.split(/\s+/);
  let endOfFlags = false;
  const dangerRe = new RegExp(`^(?:\\/|~|\\$HOME|\\$\\{HOME\\}|${HOME_ESCAPED})\\/?\\*?$`);

  for (let i = 1; i < parts.length; i++) {
    const tok = parts[i].replace(/\\(.)/g, '$1').replace(/["']/g, '');
    if (!tok) continue;
    if (!endOfFlags && tok === '--') {
      endOfFlags = true;
      continue;
    }
    if (!endOfFlags && tok.startsWith('-')) continue;
    if (dangerRe.test(tok)) return true;
  }
  return false;
}

function isForcePushDangerous(normCmd) {
  const segments = normCmd.split(/(?:&&|\|\||[;|&()\n{}`])+/);
  const gitPushRe = /\bgit\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+\s+|--[\w-]+(?:=\S+)?\s+)*push\b/i;
  const forceFlagRe = /(?:^|\s)(?:--force(?=\s|$)|-[a-zA-Z]*f[a-zA-Z]*(?=\s|$))/;
  const plusMainRe = /\s\+(?:[a-zA-Z0-9._/-]*:)?(?:refs\/heads\/)?(?:main|master)\b/i;

  for (const seg of segments) {
    const m = seg.match(gitPushRe);
    if (!m) continue;
    if (plusMainRe.test(seg)) return true;
    if (!forceFlagRe.test(seg)) continue;

    const afterPush = seg.slice(m.index + m[0].length).trim().split(/\s+/).filter(Boolean);
    const positionals = [];
    for (let i = 0; i < afterPush.length; i++) {
      const t = afterPush[i];
      if (t === '--repo' || t === '-o' || t === '--push-option' || t === '--receive-pack') {
        i++;
        continue;
      }
      if (t.startsWith('-')) continue;
      positionals.push(t);
    }
    if (positionals.length < 2) return true;
    if (positionals.some((p) => /^\+?(?:[^:]+:)?(?:refs\/heads\/)?(?:main|master)$/i.test(p))) return true;
  }
  return false;
}

function expandHome(p) {
  if (!p || typeof p !== 'string') return '';
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function checkNormalizedPath(normalized) {
  if (!normalized) return null;
  const base = path.posix.basename(normalized);

  for (const re of SENSITIVE_PATH_PATTERNS) {
    if (re.test(normalized)) {
      return `Sensitive path blocked: ${base || normalized}`;
    }
  }

  if (/^\.env/i.test(base) && SAFE_ENV_SUFFIX_RE.test(base)) {
    return null;
  }

  for (const re of SENSITIVE_BASENAME_PATTERNS) {
    if (re.test(base)) {
      return `Sensitive file blocked: ${base}`;
    }
  }

  return null;
}

function resolveNearestRealpath(target) {
  let cur = target;
  const tail = [];
  for (let i = 0; i < 64; i++) {
    try {
      const real = fs.realpathSync(cur);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return target;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
  return target;
}

function isSensitivePath(filePath, baseCwd = '') {
  if (!filePath || typeof filePath !== 'string') return null;
  const cleaned = filePath.trim().replace(/^file:\/\//i, '');
  const expanded = expandHome(cleaned);
  if (!expanded) return null;

  const normalized = path.posix.normalize(expanded.replace(/\\/g, '/'));
  const directHit = checkNormalizedPath(normalized);
  if (directHit) return directHit;

  const candidateAbs = !path.isAbsolute(expanded)
    ? path.resolve(baseCwd || process.cwd(), expanded)
    : expanded;
  const absNorm = path.posix.normalize(candidateAbs.replace(/\\/g, '/'));
  if (absNorm !== normalized) {
    const absHit = checkNormalizedPath(absNorm);
    if (absHit) return absHit;
  }

  try {
    const resolved = path.posix.normalize(resolveNearestRealpath(candidateAbs).replace(/\\/g, '/'));
    if (resolved !== normalized && resolved !== absNorm) {
      const resolvedHit = checkNormalizedPath(resolved);
      if (resolvedHit) return `${resolvedHit} (via symlink)`;
    }
  } catch {}

  return null;
}

function checkPatchText(text, baseCwd = '') {
  if (typeof text !== 'string' || !text.includes('***')) return null;
  PATCH_HEADER_RE.lastIndex = 0;
  let m;
  while ((m = PATCH_HEADER_RE.exec(text)) !== null) {
    const reason = isSensitivePath(m[1].trim(), baseCwd);
    if (reason) return `${reason} (in patch)`;
  }
  return null;
}

function sanitizeGitCommitMessageOnly(seg) {
  const stripped = stripCommandWrappers(seg);
  if (!/^(?:[^\s]*\/)?git\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+\s+|--[\w-]+(?:=\S+)?\s+)*commit(?:\s|$)/i.test(stripped)) {
    return seg;
  }
  // Strip ONLY the literal quoted message text immediately following -m/--message (never tokens before -m or command substitutions)
  return seg.replace(/(^|\s)((?:-m|--message)(?:=|\s+))(?:'[^']*'|"(?:[^"\\`$]|\\.)*")/gi, '$1$2""');
}

function splitShellSegmentsPreservingQuotes(cmd) {
  const segs = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      cur += ch;
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      const two = cmd.slice(i, i + 2);
      if (two === '&&' || two === '||') {
        if (cur.trim()) segs.push(cur);
        cur = '';
        i++;
        continue;
      }
      if (ch === ';' || ch === '\n' || ch === '|') {
        if (cur.trim()) segs.push(cur);
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) segs.push(cur);
  return segs;
}

function resolveCdTarget(seg, activeCwd) {
  const stripped = stripCommandWrappers(seg);
  const m = stripped.match(/^cd(?:\s+-[LP]+)?(?:\s+--)?(?:\s+(.+))?$/i);
  if (!m) return null;
  const rawArg = (m[1] || '~').trim().split(/\s+/)[0] || '~';
  const unquoted = rawArg
    .replace(/\\(.)/g, '$1')
    .replace(/["']/g, '')
    .replace(/^\$HOME(?=\/|$)/, os.homedir())
    .replace(/^\$\{HOME\}(?=\/|$)/, os.homedir());
  if (!unquoted || unquoted === '-') return null;
  const expanded = expandHome(unquoted);
  return path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(activeCwd || process.cwd(), expanded);
}

const SENSITIVE_GLOB_PATTERNS = [
  /(?:^|\/)\.en[?*\[]/i,
  /(?:^|\/)\.ss[?*\[]/i,
  /(?:^|\/)\.aw[?*\[]/i,
  /(?:^|\/)\.kub[?*\[]/i,
  /(?:^|\/)\.gnup[?*\[]/i,
  /(?:^|\/)\.netr[?*\[]/i,
  /(?:^|\/)\.npmr[?*\[]/i,
  /(?:^|\/)\.hmac[-a-z0-9_]*[?*\[]/i,
  /(?:^|\/)id_(?:rs|ed25519|ecds|ds)[a-z0-9_]*[?*\[]/i,
];

function expandGlobCandidates(token) {
  const results = new Set([token]);
  if (!/[*?[\]{}]/.test(token)) return [...results];

  // Expand single-level brace alternation e.g. .e{n,x}v, .en{v,x}, .env{,.bak} (capped)
  const queue = [token];
  const braceExpanded = [];
  while (queue.length > 0 && braceExpanded.length < 16) {
    const cur = queue.shift();
    const m = cur.match(/\{([^{},]*(?:,[^{},]*)+)\}/);
    if (!m) {
      braceExpanded.push(cur);
      continue;
    }
    const prefix = cur.slice(0, m.index);
    const suffix = cur.slice(m.index + m[0].length);
    for (const alt of m[1].split(',').slice(0, 8)) {
      if (queue.length + braceExpanded.length >= 16) break;
      queue.push(prefix + alt + suffix);
    }
  }

  for (const item of braceExpanded) {
    results.add(item);
    // Strip leftover/single-item braces (e.g. {.env} -> .env) without breaking already-expanded alternatives
    if (item.startsWith('{') || item.endsWith('}')) {
      results.add(item.replace(/^\{+|\}+$/g, ''));
    }
    // Strip bracket delimiters (e.g. .en[v] -> .env, ~/.ss[h]/id_rs[a] -> ~/.ssh/id_rsa)
    if (item.includes('[')) {
      const stripped = item.replace(/\[([^\]]{1,4})\]/g, '$1');
      results.add(stripped);
      // Expand first small character class (e.g. .en[vw] -> .env, .enw)
      const cm = item.match(/\[([^\]^-]{1,8})\]/);
      if (cm) {
        const prefix = item.slice(0, cm.index);
        const suffix = item.slice(cm.index + cm[0].length).replace(/\[([^\]]{1,4})\]/g, '$1');
        for (const ch of cm[1]) {
          results.add(prefix + ch + suffix);
        }
      }
    }
  }
  return [...results];
}

function checkShellCommand(cmd, baseCwd = '') {
  if (!cmd || typeof cmd !== 'string') return null;
  const trimmed = decodeQuotedString(cmd.trim());
  if (!trimmed) return null;

  const patchHit = checkPatchText(trimmed, baseCwd);
  if (patchHit) return patchHit;

  const normCmd = trimmed.replace(/\\(.)/g, '$1').replace(/["']/g, '');
  if (isForcePushDangerous(normCmd)) {
    return 'Force-push to main/master or ambiguous branch';
  }
  for (const seg of normCmd.split(/(?:&&|\|\||[;|&()\n{}`])+/)) {
    if (isDestructiveRmSegment(seg)) {
      return 'Destructive rm targeting root or HOME directory';
    }
  }
  for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
    if (rule.re.test(normCmd)) {
      return rule.reason;
    }
  }

  let activeCwd = baseCwd || process.cwd();
  const segments = splitShellSegmentsPreservingQuotes(trimmed);
  for (const rawSeg of segments) {
    const safeSeg = sanitizeGitCommitMessageOnly(rawSeg);
    const tokens = safeSeg.split(/[\s|;&()<>`]+/);
    for (const rawTok of tokens) {
      const cleaned = rawTok
        .replace(/\\(.)/g, '$1')
        .replace(/["']/g, '')
        .replace(/^=+/, '')
        .replace(/^\$HOME(?=\/|$)/, os.homedir())
        .replace(/^\$\{HOME\}(?=\/|$)/, os.homedir());
      if (!cleaned) continue;

      // Expand brace/bracket globs BEFORE splitting on commas (so `.e{n,x}v`, `.en{v,x}`, `.env{,.bak}` stay intact!)
      const preExpanded = expandGlobCandidates(cleaned);
      for (const expandedTok of preExpanded) {
        const parts = expandedTok.split(',');
        for (const part of parts) {
          const eqIdx = part.indexOf('=');
          const baseCandidates = eqIdx > 0 ? [part, part.slice(eqIdx + 1)] : [part];
          const expandedCandidates = [];
          for (const bc of baseCandidates) {
            expandedCandidates.push(bc);
            // Inspect right-hand path of git rev:path & index-stage :0:path specs (e.g. HEAD:.env, :.env, :0:.env)
            if (!/^(?:https?|file):\/\//i.test(bc)) {
              const colonIdx = bc.indexOf(':');
              if (colonIdx >= 0 && colonIdx < bc.length - 1) {
                expandedCandidates.push(bc.slice(colonIdx + 1));
              }
              const lastColonIdx = bc.lastIndexOf(':');
              if (lastColonIdx > colonIdx && lastColonIdx < bc.length - 1) {
                expandedCandidates.push(bc.slice(lastColonIdx + 1));
              }
            }
          }
          for (const cand of expandedCandidates) {
            for (const g of expandGlobCandidates(cand)) {
              const hit = isSensitivePath(g, activeCwd);
              if (hit) {
                return `${hit} (in shell command)`;
              }
              const gNorm = g.replace(/\\/g, '/');
              for (const gre of SENSITIVE_GLOB_PATTERNS) {
                if (gre.test(gNorm)) {
                  return `Sensitive glob pattern blocked: ${path.posix.basename(gNorm)} (in shell command)`;
                }
              }
            }
          }
        }
      }
    }
    const nextDir = resolveCdTarget(rawSeg, activeCwd);
    if (nextDir) activeCwd = nextDir;
  }

  return null;
}

function scanArgsRecursive(node, baseCwd, toolName, state = { nodes: 0 }, depth = 0, parentKey = '') {
  if (node === null || node === undefined) return null;
  state.nodes++;
  if (state.nodes > MAX_SCAN_NODES) {
    return 'Tool args too large to verify (fail-closed)';
  }
  if (depth > MAX_SCAN_DEPTH) {
    return 'Tool args nested too deeply to verify (fail-closed)';
  }

  const nk = normKey(parentKey);
  if (typeof node === 'string') {
    if (PATCH_KEYS.has(nk) || /apply_patch/i.test(toolName)) {
      const patchHit = checkPatchText(node, baseCwd);
      if (patchHit) return patchHit;
    }
    if (PATH_KEYS.has(nk)) {
      const pathHit = isSensitivePath(decodeQuotedString(node), baseCwd);
      if (pathHit) return pathHit;
    }
    return null;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = scanArgsRecursive(item, baseCwd, toolName, state, depth + 1, parentKey);
      if (hit) return hit;
    }
    return null;
  }

  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      const hit = scanArgsRecursive(v, baseCwd, toolName, state, depth + 1, k);
      if (hit) return hit;
    }
  }
  return null;
}

function evaluateToolCall(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { allow: false, reason: 'Invalid non-object hook payload (fail-closed)' };
  }

  const tc = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : null;
  const toolName = String(
    (tc && (tc.name || tc.toolName)) || payload.tool_name || payload.toolName || payload.tool || ''
  ).toLowerCase();
  let input =
    (tc && (tc.args ?? tc.arguments ?? tc.input)) ??
    payload.tool_input ??
    payload.toolInput ??
    payload.input ??
    payload.arguments ??
    {};

  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      input = parsed && typeof parsed === 'object' ? parsed : { command: input, patch: input };
    } catch {
      input = { command: input, patch: input };
    }
  }
  if (!input || typeof input !== 'object') input = {};

  const baseCwd =
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (tc && typeof tc.cwd === 'string' && tc.cwd) ||
    (typeof input.Cwd === 'string' && input.Cwd) ||
    (typeof input.cwd === 'string' && input.cwd) ||
    '';

  const genericHit = scanArgsRecursive(input, baseCwd, toolName);
  if (genericHit) return { allow: false, reason: genericHit };

  const cmdKeys = ['CommandLine', 'command', 'cmd', 'script'];
  const isShellTool = !toolName || /(bash|shell|command|terminal|exec|powershell)/.test(toolName);
  if (isShellTool) {
    for (const key of cmdKeys) {
      const val = input[key];
      const cmdStr = Array.isArray(val) ? val.map(String).join(' ') : (typeof val === 'string' ? val : '');
      if (cmdStr) {
        const reason = checkShellCommand(cmdStr, baseCwd);
        if (reason) return { allow: false, reason };
      }
    }
  }

  return { allow: true };
}

module.exports = {
  decodeQuotedString,
  resolveNearestRealpath,
  splitShellSegmentsPreservingQuotes,
  resolveCdTarget,
  isSensitivePath,
  checkShellCommand,
  checkPatchText,
  evaluateToolCall,
};
