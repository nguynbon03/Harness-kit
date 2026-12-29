'use strict';

const path = require('node:path');
const os = require('node:os');

const SAFE_ENV_SUFFIX_RE = /\.(example|sample|template|dist|schema)$/i;

const SENSITIVE_BASENAME_PATTERNS = [
  /^\.env(?:\..+)?$/i,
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

const DESTRUCTIVE_SHELL_PATTERNS = [
  {
    re: /\brm\s+(?:-[a-zA-Z]*[rf][a-zA-Z]*\s+)*(?:\/(?:\s|$|\*)|~(?:\/|\s|$)|\$HOME(?:\/|\s|$)|\$\{HOME\}(?:\/|\s|$))/,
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
    re: /\bgit\s+push\b[^\n]*(?:--force|-f)\b[^\n]*\b(?:main|master)\b/i,
    reason: 'Force-push to main/master branch',
  },
  {
    re: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i,
    reason: 'Piping remote script directly into shell',
  },
];

function expandHome(p) {
  if (!p || typeof p !== 'string') return '';
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function isSensitivePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  const normalized = expandHome(filePath.trim()).replace(/\\/g, '/');
  if (!normalized) return null;

  const base = path.basename(normalized);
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

function checkShellCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return null;
  const trimmed = cmd.trim();
  if (!trimmed) return null;

  for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
    if (rule.re.test(trimmed)) {
      return rule.reason;
    }
  }

  // Split shell command into candidate path tokens and test each against isSensitivePath
  const tokens = trimmed.split(/[\s|;&()<>`]+/);
  for (const rawTok of tokens) {
    const cleaned = rawTok
      .replace(/^["'=]+|["']+$/g, '')
      .replace(/^\$HOME(?=\/|$)/, os.homedir())
      .replace(/^\$\{HOME\}(?=\/|$)/, os.homedir());
    if (!cleaned) continue;
    const eqIdx = cleaned.indexOf('=');
    const candidates = eqIdx > 0 ? [cleaned, cleaned.slice(eqIdx + 1)] : [cleaned];
    for (const candidate of candidates) {
      const hit = isSensitivePath(candidate);
      if (hit) {
        return `${hit} (in shell command)`;
      }
    }
  }

  return null;
}

function evaluateToolCall(payload) {
  if (!payload || typeof payload !== 'object') return { allow: true };

  const toolName = String(payload.tool_name || payload.toolName || payload.tool || '').toLowerCase();
  const input = payload.tool_input || payload.toolInput || payload.input || payload.arguments || {};

  // Check file-path arguments across all harnesses (Antigravity, Claude Code, Codex)
  const pathKeys = ['Path', 'path', 'file_path', 'filePath', 'target_file', 'TargetFile', 'DirectoryPath', 'SearchPath'];
  for (const key of pathKeys) {
    if (typeof input[key] === 'string') {
      const reason = isSensitivePath(input[key]);
      if (reason) return { allow: false, reason };
    }
  }

  // Check shell command arguments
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
