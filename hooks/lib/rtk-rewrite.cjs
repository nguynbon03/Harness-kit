'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { evaluateToolCall } = require('./security.cjs');
const { getModes } = require('../../scripts/pack-manager.cjs');

const SHELL_TOOL_NAMES = new Set(['run_command', 'bash', 'shell', 'exec_command']);
const COMMAND_ARG_KEYS = ['CommandLine', 'command', 'cmd', 'script'];

// Reject ALL shell metacharacters, quotes, globs, braces, comments, history expansion, control & bidi chars.
// Tilde expansion (`~` at token start or after `:`/`=`) is also rejected while keeping git `HEAD~1` valid.
const UNSAFE_SHELL_CHAR_RE = /[;&|`$<>()\\\r\n'"*?[\]{}#!\x00-\x1F\x7F\p{Cf}]/u;
const TILDE_EXPANSION_RE = /(?:^|[\s:=])~/;

// Strict safe token formats
const SAFE_REL_PATH_RE = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*:)[A-Za-z0-9_./@+-]+$/;
const SAFE_GIT_ARG_RE = /^(?!\/)(?!.*:)[A-Za-z0-9_./@^~+-]+$/;
const SAFE_BIN_PATH_RE = /^[A-Za-z0-9_./-]+$/;

// Strict POSITIVE per-command flag allowlists (zero denylist whack-a-mole).
// Only pure, local, non-network, non-code-executing read-only commands are permitted for auto-rewrite.
const GIT_STATUS_FLAGS = new Set([
  '-s', '--short', '-b', '--branch', '-sb', '-bs', '-u', '-uno', '-unormal', '-uall',
  '--porcelain', '--ignored', '--untracked-files=no', '--untracked-files=normal', '--untracked-files=all',
]);

const GIT_DIFF_FLAGS = new Set([
  '--stat', '--shortstat', '--numstat', '--name-only', '--name-status',
  '--cached', '--staged', '--summary', '--compact-summary', '--color=never',
  '-w', '--ignore-all-space', '-b', '--ignore-space-change', '--word-diff', '--check',
]);

const GIT_LOG_FLAGS = new Set([
  '--oneline', '--stat', '--shortstat', '--name-only', '--name-status',
  '--graph', '--decorate', '--all', '--merges', '--no-merges',
  '--first-parent', '--reverse', '--abbrev-commit', '--date=short', '--date=iso',
  '-p', '--patch',
]);

const GIT_SHOW_FLAGS = new Set([
  '--stat', '--shortstat', '--numstat', '--name-only', '--name-status',
  '--oneline', '--no-patch', '-s', '--summary',
]);

const GIT_BRANCH_FLAGS = new Set([
  '-a', '--all', '-r', '--remotes', '-v', '-vv', '--verbose',
  '--list', '--show-current', '--merged', '--no-merged',
]);

const GIT_STASH_LIST_FLAGS = new Set(['--oneline', '--stat']);

const LS_ALLOWED_SHORT_CHARS = new Set(['l', 'a', 'A', 'h', '1', 'F', 't', 'r', 'S', 'd']);
const DOCKER_LIST_FLAGS = new Set(['-a', '--all', '-q', '--quiet', '--no-trunc', '--size', '-s', '--digests']);

function isTrustedExecutable(filePath) {
  try {
    const real = fs.realpathSync(filePath);
    const st = fs.statSync(real);
    if (!st.isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(real, fs.constants.X_OK);
      if ((st.mode & 0o022) !== 0) return false;
      if (typeof process.getuid === 'function') {
        const myUid = process.getuid();
        if (st.uid !== 0 && st.uid !== myUid) return false;
      }
    }
    return SAFE_BIN_PATH_RE.test(real);
  } catch {
    return false;
  }
}

function findRtkBin(overrideBin) {
  if (overrideBin !== undefined) {
    if (!overrideBin || !isTrustedExecutable(overrideBin)) return null;
    try { return fs.realpathSync(overrideBin); } catch { return null; }
  }
  // Search ONLY fixed trusted system/user bin directories (never arbitrary writable PATH entries)
  const home = os.homedir();
  const dirs = [
    path.join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  for (const d of dirs) {
    const full = path.join(d, 'rtk');
    if (isTrustedExecutable(full)) {
      try { return fs.realpathSync(full); } catch {}
    }
  }
  return null;
}

function validateSafePathArg(tok, allowGitRef) {
  if (!tok || tok.startsWith('-')) return false;
  if (tok.startsWith('~') || tok.includes(':')) return false;
  if (allowGitRef) {
    // Allow git ref ranges like HEAD~1..HEAD or a...b, but reject filesystem parent traversal (`../` or `/..`)
    if (/(?:^|\/)\.\.(?:\/|$)/.test(tok)) return false;
    return SAFE_GIT_ARG_RE.test(tok);
  }
  return SAFE_REL_PATH_RE.test(tok);
}

function parseSafeRtkCommand(rawCmd) {
  if (typeof rawCmd !== 'string') return null;
  const cmd = rawCmd.trim();
  if (!cmd || cmd.length > 512) return null;
  if (/^rtk\b/i.test(cmd)) return null;
  if (UNSAFE_SHELL_CHAR_RE.test(cmd)) return null;
  if (TILDE_EXPANSION_RE.test(cmd)) return null;

  const tokens = cmd.split(/\s+/);
  if (tokens.length === 0 || tokens.length > 24) return null;

  const base = tokens[0];

  if (base === 'git') {
    const sub = tokens[1];
    const rest = tokens.slice(2);
    if (!sub) return null;

    if (sub === 'status') {
      let afterDashDash = false;
      for (const tok of rest) {
        if (!afterDashDash && tok === '--') { afterDashDash = true; continue; }
        if (!afterDashDash && tok.startsWith('-')) {
          if (!GIT_STATUS_FLAGS.has(tok)) return null;
        } else if (!validateSafePathArg(tok, false)) {
          return null;
        }
      }
      return { base: 'git', sub: 'status', tokens };
    }

    if (sub === 'diff') {
      let afterDashDash = false;
      for (const tok of rest) {
        if (!afterDashDash && tok === '--') { afterDashDash = true; continue; }
        if (!afterDashDash && tok.startsWith('-')) {
          if (!GIT_DIFF_FLAGS.has(tok) && !/^-U\d{1,2}$/.test(tok)) return null;
        } else if (!validateSafePathArg(tok, !afterDashDash)) {
          return null;
        }
      }
      return { base: 'git', sub: 'diff', tokens };
    }

    if (sub === 'log') {
      let afterDashDash = false;
      for (let i = 0; i < rest.length; i++) {
        const tok = rest[i];
        if (!afterDashDash && tok === '--') { afterDashDash = true; continue; }
        if (!afterDashDash && tok.startsWith('-')) {
          if (tok === '-n') {
            const next = rest[++i];
            if (!next || !/^\d{1,4}$/.test(next)) return null;
            continue;
          }
          if (GIT_LOG_FLAGS.has(tok)) continue;
          if (/^-(?:n)?\d{1,4}$/.test(tok) || /^--max-count=\d{1,4}$/.test(tok)) continue;
          return null;
        }
        if (!validateSafePathArg(tok, !afterDashDash)) return null;
      }
      return { base: 'git', sub: 'log', tokens };
    }

    if (sub === 'show') {
      let afterDashDash = false;
      for (const tok of rest) {
        if (!afterDashDash && tok === '--') { afterDashDash = true; continue; }
        if (!afterDashDash && tok.startsWith('-')) {
          if (!GIT_SHOW_FLAGS.has(tok)) return null;
        } else if (!validateSafePathArg(tok, !afterDashDash)) {
          // Note: validateSafePathArg rejects `:` so `git show HEAD:.env` is strictly excluded
          return null;
        }
      }
      return { base: 'git', sub: 'show', tokens };
    }

    if (sub === 'branch') {
      // Strictly read-only listing flags only — ZERO positional args (blocks `git branch <new>`)
      for (const tok of rest) {
        if (!GIT_BRANCH_FLAGS.has(tok)) return null;
      }
      return { base: 'git', sub: 'branch', tokens };
    }

    if (sub === 'stash' && rest[0] === 'list') {
      for (let i = 1; i < rest.length; i++) {
        const tok = rest[i];
        if (tok === '-n') {
          const next = rest[++i];
          if (!next || !/^\d{1,4}$/.test(next)) return null;
          continue;
        }
        if (GIT_STASH_LIST_FLAGS.has(tok) || /^-\d{1,4}$/.test(tok)) continue;
        return null;
      }
      return { base: 'git', sub: 'stash:list', tokens };
    }

    return null;
  }

  if (base === 'ls') {
    const rest = tokens.slice(1);
    let afterDashDash = false;
    for (const tok of rest) {
      if (!afterDashDash && tok === '--') { afterDashDash = true; continue; }
      if (!afterDashDash && tok.startsWith('-')) {
        if (!/^-[a-zA-Z0-9]{1,8}$/.test(tok)) return null;
        for (const ch of tok.slice(1)) {
          if (!LS_ALLOWED_SHORT_CHARS.has(ch)) return null;
        }
      } else if (!validateSafePathArg(tok, false)) {
        return null;
      }
    }
    return { base: 'ls', sub: '', tokens };
  }

  if (base === 'docker') {
    const sub = tokens[1];
    if (sub !== 'ps' && sub !== 'images') return null;
    // Strictly read-only listing flags only — ZERO positional args or host/config overrides
    for (const tok of tokens.slice(2)) {
      if (!DOCKER_LIST_FLAGS.has(tok)) return null;
    }
    return { base: 'docker', sub, tokens };
  }

  return null;
}

function isSafeRtkCandidate(rawCmd) {
  return parseSafeRtkCommand(rawCmd) !== null;
}

function extractShellTarget(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;

  // Antigravity camelCase toolCall
  if (payload.toolCall && typeof payload.toolCall === 'object') {
    const name = String(payload.toolCall.name || '').toLowerCase();
    if (!SHELL_TOOL_NAMES.has(name)) return null;
    const args = payload.toolCall.args;
    if (!args || typeof args !== 'object' || Array.isArray(args)) return null;
    const present = COMMAND_ARG_KEYS.filter((k) => Object.hasOwn(args, k) && args[k] !== undefined && args[k] !== null);
    // Abort on multi-key command ambiguity
    if (present.length !== 1 || typeof args[present[0]] !== 'string') return null;
    const key = present[0];
    return { kind: 'antigravity', inputProp: 'args', argKey: key, rawCmd: args[key], originalArgs: args };
  }

  // Claude Code / Codex snake_case or camelCase tool_input/toolInput
  const name = String(payload.tool_name || payload.toolName || '').toLowerCase();
  if (!SHELL_TOOL_NAMES.has(name)) return null;
  const inputProp = payload.tool_input && typeof payload.tool_input === 'object' ? 'tool_input' : 'toolInput';
  const input = payload[inputProp];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const present = COMMAND_ARG_KEYS.filter((k) => Object.hasOwn(input, k) && input[k] !== undefined && input[k] !== null);
  if (present.length !== 1 || typeof input[present[0]] !== 'string') return null;
  const key = present[0];
  return { kind: 'claude', inputProp, argKey: key, rawCmd: input[key], originalArgs: input };
}

function tryRtkRewrite(payload, opts = {}) {
  if (process.env.HARNESS_RTK_AUTO === '0') return null;
  const modes = opts.modes || getModes(opts.stateOpts);
  if (modes.rtkAuto === false) return null;

  const target = extractShellTarget(payload);
  if (!target) return null;

  // Handle Antigravity JSON-encoded CommandLine strings transparently (AGY only)
  let rawCmd = target.rawCmd;
  let wasJsonQuoted = false;
  if (target.kind === 'antigravity' && rawCmd.startsWith('"') && rawCmd.endsWith('"') && rawCmd.length >= 2) {
    try {
      const dec = JSON.parse(rawCmd);
      if (typeof dec === 'string') {
        rawCmd = dec;
        wasJsonQuoted = true;
      }
    } catch {}
  }

  const parsedIn = parseSafeRtkCommand(rawCmd);
  if (!parsedIn) return null;

  const rtkBin = findRtkBin(opts.rtkBin);
  if (!rtkBin) return null;

  let rewritten = '';
  try {
    rewritten = execFileSync(rtkBin, ['rewrite', rawCmd.trim()], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: opts.timeoutMs || 500,
    }).trim();
  } catch {
    return null;
  }

  if (!rewritten || rewritten === rawCmd.trim()) return null;
  if (!/^rtk\s+/.test(rewritten)) return null;
  if (UNSAFE_SHELL_CHAR_RE.test(rewritten) || TILDE_EXPANSION_RE.test(rewritten)) return null;

  // Post-rewrite re-validation: strip leading `rtk ` and verify the rewritten tail passes the EXACT
  // same positive allowlist AND preserves the exact base command + subcommand (blocks `rtk env`/`rtk proxy`).
  const tail = rewritten.replace(/^rtk\s+/, '');
  const parsedOut = parseSafeRtkCommand(tail);
  if (!parsedOut || parsedOut.base !== parsedIn.base || parsedOut.sub !== parsedIn.sub) return null;

  // Pin to the verified absolute rtk binary path so shell PATH shadowing cannot hijack execution
  const pinnedRewritten = `${rtkBin} ${tail}`;
  const rewrittenVal = wasJsonQuoted ? JSON.stringify(pinnedRewritten) : pinnedRewritten;

  // Re-validate the rewritten payload through the fail-closed Security Guard!
  const clonedPayload = target.kind === 'antigravity'
    ? { ...payload, toolCall: { ...payload.toolCall, args: { ...target.originalArgs, [target.argKey]: rewrittenVal } } }
    : { ...payload, [target.inputProp]: { ...target.originalArgs, [target.argKey]: rewrittenVal } };

  const recheck = evaluateToolCall(clonedPayload);
  if (!recheck.allow) return null;

  return {
    kind: target.kind,
    argKey: target.argKey,
    original: rawCmd.trim(),
    rewritten: pinnedRewritten,
    rewrittenVal,
    updatedArgs: { ...target.originalArgs, [target.argKey]: rewrittenVal },
  };
}

module.exports = {
  isSafeRtkCandidate,
  parseSafeRtkCommand,
  tryRtkRewrite,
  findRtkBin,
  isTrustedExecutable,
};
