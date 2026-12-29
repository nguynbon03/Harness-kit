'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SAFE_ENV_SUFFIX_RE = /\.(example|sample|template|dist|schema)$/i;

const SENSITIVE_BASENAME_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /^\.env\*$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/i,
  /^credentials\.json$/i,
  /^secrets?\.(json|ya?ml|env|toml)$/i,
  /^vault\.env$/i,
  /\.(pem|key|p12|pfx|jks)$/i,
];

const SENSITIVE_PATH_PATTERNS = [
  /(?:^|[\\/])\.ssh(?:[\\/]|$)/i,
  /(?:^|[\\/])\.aws[\\/]credentials$/i,
  /(?:^|[\\/])\.gnupg(?:[\\/]|$)/i,
  /(?:^|[\\/])\.mykit[\\/]personal(?:[\\/]|$)/i,
  /(?:^|[\\/])\.mykit[\\/]vault\.env$/i,
  /(?:^|[\\/])\.harness-kit[\\/]\.hmac-key$/i,
];

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HOME_ESCAPED = escapeRegExp(os.homedir());

const DESTRUCTIVE_SHELL_PATTERNS = [
  {
    re: new RegExp(
      `\\brm\\s+(?:--?(?:recursive|force|no-preserve-root|[a-zA-Z]+)\\s+|--\\s+)*(?:\\/(?:\\s|[;&|)]|$|\\*)|~\\/?(?:\\s|[;&|)]|$|\\*)|\\$HOME\\/?(?:\\s|[;&|)]|$|\\*)|\\$\\{HOME\\}\\/?(?:\\s|[;&|)]|$|\\*)|${HOME_ESCAPED}\\/?(?:\\s|[;&|)]|$|\\*))`,
      'i'
    ),
    reason: 'Destructive rm targeting root or HOME directory',
  },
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
];

function isForcePushToMain(normCmd) {
  // Evaluate each shell segment independently so `-f` in an earlier `rm -f` does not trigger on a later `git push origin main`
  const segments = normCmd.split(/(?:&&|\|\||;|\n)+/);
  for (const seg of segments) {
    if (!/\bgit\s+push\b/i.test(seg)) continue;
    if (!/\b(?:main|master)\b/i.test(seg)) continue;
    const hasPlusRefspec = /\s\+(?:[a-zA-Z0-9._/-]*:)?(?:main|master)\b/i.test(seg);
    const hasRawForce = /(?:^|\s)(?:-f|--force)(?=\s|$)/i.test(seg);
    if (hasPlusRefspec || hasRawForce) return true;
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
  if (/^\.env/i.test(base) && SAFE_ENV_SUFFIX_RE.test(base)) {
    return null;
  }

  for (const re of SENSITIVE_PATH_PATTERNS) {
    if (re.test(normalized)) {
      return `Sensitive path blocked: ${base || normalized}`;
    }
  }

  for (const re of SENSITIVE_BASENAME_PATTERNS) {
    if (re.test(base)) {
      return `Sensitive file blocked: ${base}`;
    }
  }

  return null;
}

function isSensitivePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  const expanded = expandHome(filePath.trim());
  if (!expanded) return null;

  const normalized = path.posix.normalize(expanded.replace(/\\/g, '/'));
  const directHit = checkNormalizedPath(normalized);
  if (directHit) return directHit;

  try {
    const resolved = path.posix.normalize(fs.realpathSync(expanded).replace(/\\/g, '/'));
    if (resolved !== normalized) {
      const resolvedHit = checkNormalizedPath(resolved);
      if (resolvedHit) return `${resolvedHit} (via symlink)`;
    }
  } catch {}

  return null;
}

function checkShellCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return null;
  const trimmed = cmd.trim();
  if (!trimmed) return null;

  const normCmd = trimmed.replace(/\\(.)/g, '$1').replace(/["']/g, '');
  if (isForcePushToMain(normCmd)) {
    return 'Force-push to main/master branch';
  }
  for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
    if (rule.re.test(normCmd)) {
      return rule.reason;
    }
  }

  const tokens = trimmed.split(/[\s|;&()<>`]+/);
  for (const rawTok of tokens) {
    const cleaned = rawTok
      .replace(/\\(.)/g, '$1')
      .replace(/["']/g, '')
      .replace(/^[={]+|[}]+$/g, '')
      .replace(/^\$HOME(?=\/|$)/, os.homedir())
      .replace(/^\$\{HOME\}(?=\/|$)/, os.homedir());
    if (!cleaned) continue;

    const parts = cleaned.split(',');
    for (const part of parts) {
      const eqIdx = part.indexOf('=');
      const candidates = eqIdx > 0 ? [part, part.slice(eqIdx + 1)] : [part];
      for (const candidate of candidates) {
        const hit = isSensitivePath(candidate);
        if (hit) {
          return `${hit} (in shell command)`;
        }
      }
    }
  }

  return null;
}

function evaluateToolCall(payload) {
  if (!payload || typeof payload !== 'object') return { allow: true };

  // Support Antigravity camelCase (`toolCall.name` / `toolCall.args`), Claude Code, and Codex schemas
  const tc = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : null;
  const toolName = String(
    (tc && (tc.name || tc.toolName)) || payload.tool_name || payload.toolName || payload.tool || ''
  ).toLowerCase();
  const input =
    (tc && (tc.args || tc.arguments || tc.input)) ||
    payload.tool_input ||
    payload.toolInput ||
    payload.input ||
    payload.arguments ||
    {};

  const pathKeys = [
    'Path', 'path', 'file_path', 'filePath', 'target_file', 'TargetFile',
    'DirectoryPath', 'SearchPath', 'notebook_path', 'glob', 'include',
  ];
  for (const key of pathKeys) {
    const val = input[key];
    if (typeof val === 'string') {
      const reason = isSensitivePath(val);
      if (reason) return { allow: false, reason };
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string') {
          const reason = isSensitivePath(item);
          if (reason) return { allow: false, reason };
        }
      }
    }
  }

  // Check Codex apply_patch headers (`*** Update File: .env`)
  if (typeof input.patch === 'string' || typeof input.input === 'string') {
    const patchText = String(input.patch || input.input);
    const headerRe = /^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+(.+)$/gm;
    let m;
    while ((m = headerRe.exec(patchText)) !== null) {
      const reason = isSensitivePath(m[1].trim());
      if (reason) return { allow: false, reason: `${reason} (in patch)` };
    }
  }

  const cmdKeys = ['CommandLine', 'command', 'cmd', 'script'];
  const isShellTool = !toolName || /(bash|shell|command|terminal|exec)/.test(toolName);
  if (isShellTool) {
    for (const key of cmdKeys) {
      if (typeof input[key] === 'string') {
        const reason = checkShellCommand(input[key]);
        if (reason) return { allow: false, reason };
      }
    }
  }

  return { allow: true };
}

module.exports = {
  isSensitivePath,
  checkShellCommand,
  evaluateToolCall,
};
