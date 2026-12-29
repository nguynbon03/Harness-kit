'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const blockNoVerify = require('./ecc/hooks/block-no-verify.js');
const configProtection = require('./ecc/hooks/config-protection.js');
const { createBudget, scanShell } = require('./ecc/hooks/lib/shell-scan.js');
const { decodeQuotedString, resolveNearestRealpath } = require('./security.cjs');

const SHELL_TOOL_RE = /(?:bash|shell|command|terminal|exec|powershell|ctx_)/i;
const EDIT_TOOL_RE = /(?:^|__|[:/])(?:write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content|write|edit|multiedit|multi_edit|apply_patch|create_file|replace_content|replace_in_files)$/i;
const PATCH_FILE_RE = /^\*\*\*\s+(?:(?:Update|Add|Delete)\s+File|Move to):\s*(.+)$/gm;
const PATH_KEYS = ['Path', 'TargetFile', 'file_path', 'filePath', 'path', 'AbsolutePath', 'file'];

const SHELL_LANGS = new Set(['shell', 'bash', 'sh', 'zsh', 'dash', 'ksh']);
const SHELL_BIN_RE = /^(?:ba|z|da|k|a)?sh$/i;
const CONTROL_WORDS = new Set(['!', 'if', 'then', 'elif', 'while', 'until', 'do', 'else', '{', '}']);

// Non-shell inline code (ctx_execute JS/Python/etc.) only blocks when a process-execution API is present
const NON_SHELL_EXEC_API_RE = /\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|fork|subprocess|Popen|os\.system|os\.popen|Bun\.spawn|Deno\.Command|child_process|Runtime\.getRuntime|ProcessBuilder|Command::new)\b/i;
const INLINE_NON_SHELL_GIT_BYPASS_RE = /\bgit\b[\s\S]{0,160}(?:--no-verify\b|core\.hookspath|GIT_CONFIG_(?:COUNT|PARAMETERS|GLOBAL|SYSTEM))/i;

const GIT_GLOBAL_VALUE_FLAGS = new Set(['-c', '-C', '--config-env', '--work-tree', '--git-dir', '--namespace', '--super-prefix']);
const GIT_CONFIG_VALUE_FLAGS = new Set(['-f', '--file', '--blob', '--type', '--default', '--value', '--comment']);
const GIT_CONFIG_READ_FLAGS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l', '--get-color', '--get-colorbool']);
const GIT_CONFIG_WRITE_FLAGS = new Set(['--add', '--replace-all', '--unset', '--unset-all']);

const MAX_PARSED_COMMANDS = 512;
const MAX_PARSE_DEPTH = 6;

function cmdBasename(value) {
  return String(value || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
}

function isHookRedirectConfigKey(key) {
  const normalized = String(key || '').split('=')[0].trim().toLowerCase();
  return normalized === 'core.hookspath' || normalized === 'include.path' || /^includeif\..+\.path$/.test(normalized);
}

function parseMaybeJsonObject(val) {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {}
    }
  }
  return null;
}

function extractToolInfo(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { toolName: '', args: null, rawArgs: null, cwd: process.cwd() };
  }
  const tc = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : null;
  const toolName = String(
    (tc && (tc.name || tc.toolName)) ||
    payload.tool_name ||
    payload.toolName ||
    payload.tool ||
    ''
  ).trim();
  const rawArgs =
    (tc && (tc.args ?? tc.arguments ?? tc.input)) ??
    payload.tool_input ??
    payload.toolInput ??
    payload.arguments ??
    payload.input ??
    null;
  const args = parseMaybeJsonObject(rawArgs);
  const rawCwd =
    (args && typeof args.cwd === 'string' && args.cwd) ||
    (args && typeof args.Cwd === 'string' && args.Cwd) ||
    (typeof payload.cwd === 'string' && payload.cwd) ||
    (tc && typeof tc.cwd === 'string' && tc.cwd) ||
    '';
  const cwd = decodeQuotedString(rawCwd.trim()).trim() || process.cwd();
  return { toolName, args, rawArgs, cwd };
}

function posixQuote(arg) {
  const s = String(arg);
  if (/^[a-zA-Z0-9_@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function extractFromArgvArray(arr) {
  const strs = arr.map((t) => String(t));
  const out = [];
  // Detect shell -c anywhere before -- (handles ["bash","-l","-c",...] and ["env","bash","-c",...])
  for (let i = 0; i < strs.length - 1; i++) {
    if (SHELL_BIN_RE.test(cmdBasename(strs[i]))) {
      for (let j = i + 1; j < strs.length - 1; j++) {
        const flag = strs[j];
        if (flag === '--') break;
        if (/^-[a-z]*c[a-z]*$/i.test(flag)) {
          const scriptIdx = strs[j + 1] === '--' ? j + 2 : j + 1;
          if (scriptIdx < strs.length) out.push(strs[scriptIdx]);
          break;
        }
      }
      break;
    }
  }
  out.push(strs.map(posixQuote).join(' '));
  return out;
}

function extractShellCommands(toolName, args, rawArgs = null) {
  const isShellTool = !toolName || SHELL_TOOL_RE.test(toolName);
  if (!isShellTool) return { shellCmds: [], nonShellCode: [] };

  const shellCmds = [];
  const nonShellCode = [];
  const pushStr = (raw, bucket = shellCmds) => {
    if (typeof raw !== 'string') return;
    const decoded = decodeQuotedString(raw.trim()).trim();
    if (decoded) bucket.push(decoded);
  };

  if (!args || typeof args !== 'object') {
    if (typeof rawArgs === 'string') {
      const trimmed = rawArgs.trim();
      if (toolName ? SHELL_TOOL_RE.test(toolName) : !/^\*\*\*\s+Begin Patch/i.test(trimmed)) {
        pushStr(rawArgs, shellCmds);
      }
    }
    return { shellCmds: [...new Set(shellCmds)], nonShellCode };
  }

  // Inspect batch command arrays whenever present on shell/empty-tool payloads
  if (Array.isArray(args.commands)) {
    for (const item of args.commands) {
      if (typeof item === 'string') pushStr(item);
      else if (item && typeof item === 'object') {
        if (typeof item.command === 'string') pushStr(item.command);
        else if (Array.isArray(item.command)) shellCmds.push(...extractFromArgvArray(item.command));
        if (typeof item.cmd === 'string') pushStr(item.cmd);
      }
    }
  }

  // Inspect inline code whenever present on shell/empty-tool payloads
  if (typeof args.code === 'string' && args.code.trim()) {
    const lang = String(args.language || '').trim().toLowerCase();
    if (!lang || SHELL_LANGS.has(lang)) {
      pushStr(args.code, shellCmds);
    } else {
      pushStr(args.code, nonShellCode);
    }
  }

  for (const key of ['CommandLine', 'command', 'cmd', 'script']) {
    const val = args[key];
    if (typeof val === 'string') pushStr(val);
    else if (Array.isArray(val) && val.length > 0) shellCmds.push(...extractFromArgvArray(val));
  }

  return { shellCmds: [...new Set(shellCmds)], nonShellCode: [...new Set(nonShellCode)] };
}

/**
 * Unwrap shell control keywords, prefix env assignments, and common wrapper binaries
 * (`env`, `sudo`, `doas`, `command`, `builtin`, `nohup`, `time`, `nice`, `timeout`, `stdbuf`, `exec`).
 * Captures `env -C/--chdir` directory changes and `env -S` (including attached `-S<script>` / `-iS<script>`).
 */
function unwrapCommand(words) {
  const envAssigns = [];
  const extraScripts = [];
  const chdirs = [];
  let i = 0;

  while (i < words.length) {
    const w = words[i];
    if (!w.quoted && CONTROL_WORDS.has(w.value)) {
      i++;
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w.raw || '')) {
      envAssigns.push(w.value);
      i++;
      continue;
    }
    const name = cmdBasename(w.value);

    if (name === 'env') {
      i++;
      while (i < words.length) {
        const arg = words[i].value;
        if (arg === '--') { i++; break; }
        if (arg === '--split-string') {
          if (i + 1 < words.length) extraScripts.push(words[i + 1].value);
          return { execIdx: -1, execName: '', envAssigns, extraScripts, chdirs };
        }
        if (arg.startsWith('--split-string=')) {
          extraScripts.push(arg.slice('--split-string='.length));
          return { execIdx: -1, execName: '', envAssigns, extraScripts, chdirs };
        }
        if (arg === '--chdir') {
          if (i + 1 < words.length) chdirs.push(words[i + 1].value);
          i += 2;
          continue;
        }
        if (arg.startsWith('--chdir=')) {
          chdirs.push(arg.slice('--chdir='.length));
          i++;
          continue;
        }
        if (arg === '--unset') { i += 2; continue; }
        if (arg.startsWith('--')) { i++; continue; }
        if (arg.startsWith('-') && arg.length > 1) {
          const cluster = arg.slice(1);
          let handled = false;
          for (let k = 0; k < cluster.length; k++) {
            const ch = cluster[k];
            const rest = cluster.slice(k + 1);
            if (ch === 'S') {
              if (rest) extraScripts.push(rest);
              else if (i + 1 < words.length) extraScripts.push(words[i + 1].value);
              return { execIdx: -1, execName: '', envAssigns, extraScripts, chdirs };
            }
            if (ch === 'C') {
              if (rest) chdirs.push(rest);
              else if (i + 1 < words.length) { chdirs.push(words[i + 1].value); i++; }
              handled = true;
              break;
            }
            if (ch === 'u') {
              if (!rest) i++;
              handled = true;
              break;
            }
          }
          i++;
          if (handled) continue;
          continue;
        }
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg)) { envAssigns.push(arg); i++; continue; }
        break;
      }
      continue;
    }

    if (name === 'sudo' || name === 'doas') {
      i++;
      while (i < words.length) {
        const arg = words[i].value;
        if (arg === '--') { i++; break; }
        if (['-u', '-g', '-C', '-h', '-p', '-r', '-t', '-T', '-U'].includes(arg)) { i += 2; continue; }
        if (arg.startsWith('-')) { i++; continue; }
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg)) { envAssigns.push(arg); i++; continue; }
        break;
      }
      continue;
    }

    if (name === 'command' || name === 'builtin' || name === 'nohup' || name === 'time' || name === 'exec') {
      i++;
      while (i < words.length && words[i].value.startsWith('-')) {
        const arg = words[i].value;
        if (arg === '--') { i++; break; }
        if (name === 'exec' && arg === '-a') { i += 2; continue; }
        i++;
      }
      continue;
    }

    if (name === 'nice') {
      i++;
      while (i < words.length && words[i].value.startsWith('-')) {
        const arg = words[i].value;
        if (arg === '--') { i++; break; }
        if (arg === '-n' || arg === '--adjustment') { i += 2; continue; }
        i++;
      }
      continue;
    }

    if (name === 'timeout') {
      i++;
      while (i < words.length && words[i].value.startsWith('-')) {
        const arg = words[i].value;
        if (arg === '--') { i++; break; }
        if (arg === '-k' || arg === '-s' || arg === '--kill-after' || arg === '--signal') { i += 2; continue; }
        i++;
      }
      if (i < words.length) i++; // skip duration operand
      continue;
    }

    if (name === 'stdbuf') {
      i++;
      while (i < words.length && words[i].value.startsWith('-')) {
        const arg = words[i].value;
        if (arg === '--') { i++; break; }
        if (arg === '-i' || arg === '-o' || arg === '-e') { i += 2; continue; }
        i++;
      }
      continue;
    }

    return { execIdx: i, execName: name, envAssigns, extraScripts, chdirs };
  }

  return { execIdx: -1, execName: '', envAssigns, extraScripts, chdirs };
}

/**
 * Parse a shell string via ECC's literal shell scanner, recursing cleanly into
 * `$(...)` / backticks, `sh -c <script>`, `eval <script>`, and `env -S <script>`.
 * Fail-closed: sets `incomplete = true` on scan budget error, depth limit, or command cap overflow.
 */
function collectParsedCommands(cmdStr, maxDepth = MAX_PARSE_DEPTH) {
  const out = [];
  let incomplete = false;

  const walk = (text, depth, parentScope = null, isolateScope = true, inheritedChdirs = []) => {
    if (!text) return;
    if (depth > maxDepth) { incomplete = true; return; }
    let scanned;
    try {
      scanned = scanShell(text, createBudget(text.length));
    } catch {
      incomplete = true;
      return;
    }
    if (parentScope && scanned.rootScope) {
      scanned.rootScope.parent = parentScope;
      scanned.rootScope.isolated = isolateScope;
    }
    for (const cmd of scanned.commands) {
      if (cmd.scopeExit || (!cmd.words.length && !cmd.redirects.length)) continue;
      if (out.length >= MAX_PARSED_COMMANDS) {
        incomplete = true;
        return;
      }
      const unwrapped = unwrapCommand(cmd.words);
      out.push({ cmd, unwrapped, inheritedChdirs });

      const nextChdirs = unwrapped.chdirs.length > 0
        ? [...inheritedChdirs, ...unwrapped.chdirs]
        : inheritedChdirs;

      for (const extra of unwrapped.extraScripts) {
        walk(extra, depth + 1, cmd.scope, true, nextChdirs);
      }

      if (unwrapped.execIdx >= 0) {
        const { execIdx, execName } = unwrapped;
        if (SHELL_BIN_RE.test(execName)) {
          for (let j = execIdx + 1; j < cmd.words.length - 1; j++) {
            const flag = cmd.words[j].value;
            if (flag === '--') break;
            if (/^-[a-z]*c[a-z]*$/i.test(flag)) {
              const scriptIdx = cmd.words[j + 1]?.value === '--' ? j + 2 : j + 1;
              if (scriptIdx < cmd.words.length) {
                walk(cmd.words[scriptIdx].value, depth + 1, cmd.scope, true, nextChdirs);
              }
              break;
            }
          }
        } else if (execName === 'eval' && execIdx + 1 < cmd.words.length) {
          walk(cmd.words.slice(execIdx + 1).map((w) => w.value).join(' '), depth + 1, cmd.scope, false, nextChdirs);
        }
      }
    }
    for (const region of scanned.nested) {
      walk(region, depth + 1, scanned.rootScope, true, inheritedChdirs);
    }
  };
  walk(cmdStr, 0);
  return { commands: out, incomplete };
}

/**
 * AST-level check for `git config` hook-path mutations and `GIT_CONFIG_GLOBAL`/`SYSTEM` overrides.
 * Allows read-only `git config --get`, `git config --show-origin`, `grep`/`echo`, and commit messages.
 */
function checkParsedGitHookBypass(parsedCmds) {
  for (const { cmd, unwrapped } of parsedCmds) {
    for (const assign of unwrapped.envAssigns) {
      if (/^GIT_CONFIG_(?:GLOBAL|SYSTEM)=/.test(assign)) {
        return 'Overriding GIT_CONFIG_GLOBAL/SYSTEM is blocked so git hooks cannot be bypassed.';
      }
    }

    const { execIdx, execName } = unwrapped;
    if (execIdx < 0) continue;

    if (execName === 'export' || execName === 'declare' || execName === 'typeset') {
      for (let j = execIdx + 1; j < cmd.words.length; j++) {
        const val = cmd.words[j].value;
        if (val.startsWith('-')) continue;
        if (/^GIT_CONFIG_(?:GLOBAL|SYSTEM)=/.test(val)) {
          return 'Exporting GIT_CONFIG_GLOBAL/SYSTEM is blocked so git hooks cannot be bypassed.';
        }
      }
      continue;
    }

    if (execName !== 'git' && execName !== 'git.exe') continue;

    // Skip git global options to locate the subcommand
    let subIdx = execIdx + 1;
    for (; subIdx < cmd.words.length; subIdx++) {
      const tok = cmd.words[subIdx].value;
      if (!tok.startsWith('-')) break;
      if (tok === '--') { subIdx++; break; }
      if (GIT_GLOBAL_VALUE_FLAGS.has(tok)) subIdx++;
    }
    const subCmd = cmd.words[subIdx]?.value;
    if (subCmd !== 'config') continue;

    // Inspect `git config` options and positionals: block mutations of core.hooksPath / include*.path, allow reads
    let hasReadFlag = false;
    let hasWriteFlag = false;
    let endOpts = false;
    const positionals = [];
    for (let j = subIdx + 1; j < cmd.words.length; j++) {
      const tok = cmd.words[j].value;
      if (!endOpts && tok === '--') { endOpts = true; continue; }
      if (!endOpts && tok.startsWith('-')) {
        if (GIT_CONFIG_READ_FLAGS.has(tok)) { hasReadFlag = true; continue; }
        if (GIT_CONFIG_WRITE_FLAGS.has(tok)) { hasWriteFlag = true; continue; }
        if (GIT_CONFIG_VALUE_FLAGS.has(tok)) { j++; continue; }
        continue;
      }
      positionals.push(tok);
    }

    // Handle Git 2.46+ `git config get|list|set|unset` subcommands
    if (positionals.length > 0) {
      const first = positionals[0].toLowerCase();
      if (first === 'get' || first === 'list') continue;
      if (first === 'set' || first === 'unset') {
        hasWriteFlag = true;
        positionals.shift();
      }
    }

    if (hasReadFlag && !hasWriteFlag) continue;
    const isMutation = hasWriteFlag || positionals.length >= 2;
    if (isMutation && positionals.some((p) => isHookRedirectConfigKey(p))) {
      return 'Modifying git core.hooksPath/include.path via git config is blocked so git hooks cannot be bypassed.';
    }
  }
  return null;
}

function normalizeCandidatePath(raw, baseCwd) {
  if (typeof raw !== 'string') return '';
  let s = decodeQuotedString(raw.trim()).trim();
  if (!s) return '';
  if (/^file:\/\//i.test(s)) {
    try { s = decodeURIComponent(s.replace(/^file:\/\//i, '')); } catch { s = s.replace(/^file:\/\//i, ''); }
  }
  if (s === '~') s = os.homedir();
  else if (s.startsWith('~/') || s.startsWith('~\\')) s = path.join(os.homedir(), s.slice(2));
  return path.isAbsolute(s) ? path.resolve(s) : path.resolve(baseCwd, s);
}

function expandWithRealpath(absPath, out) {
  if (!absPath) return;
  if (!out.includes(absPath)) out.push(absPath);
  try {
    const real = resolveNearestRealpath(absPath);
    if (real && !out.includes(real)) out.push(real);
  } catch {}
}

function isExistingDir(candidate, baseCwd) {
  try {
    const abs = normalizeCandidatePath(candidate, baseCwd);
    return Boolean(abs && fs.existsSync(abs) && fs.statSync(abs).isDirectory());
  } catch {
    return false;
  }
}

function collectOperands(args, valueFlags = new Set()) {
  const operands = [];
  let targetDir = '';
  let endOpts = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!endOpts && a === '--') { endOpts = true; continue; }
    if (!endOpts && a.startsWith('-') && a !== '-') {
      if (a === '-t' || a === '--target-directory') {
        if (i + 1 < args.length) targetDir = args[++i];
        continue;
      }
      if (a.startsWith('--target-directory=')) {
        targetDir = a.slice('--target-directory='.length);
        continue;
      }
      if (valueFlags.has(a)) { i++; continue; }
      continue;
    }
    operands.push(a);
  }
  return { operands, targetDir };
}

/**
 * Extract ONLY actual write/delete target paths from parsed shell commands, returning resolved
 * absolute paths that account for `cd`/`pushd`, `env -C`/`--chdir`, and `git -C`.
 * Ignores read-only commands and fd-duplication redirects (`2>&1`, `1>&2`, `2>&-`, `2>/dev/null`).
 */
function extractShellMutatedTargets(parsedCmds, baseCwd) {
  const resolvedTargets = [];
  const scopeCwds = new WeakMap();

  const getScopeCwd = (scope) => {
    let cur = scope;
    while (cur) {
      if (scopeCwds.has(cur)) return scopeCwds.get(cur);
      cur = cur.parent;
    }
    return baseCwd;
  };

  const setScopeCwd = (scope, nextDir) => {
    if (!scope || !nextDir) return;
    let targetScope = scope;
    while (targetScope.parent && !targetScope.isolated) {
      targetScope = targetScope.parent;
    }
    scopeCwds.set(targetScope, nextDir);
  };

  const emitTarget = (raw, effectiveCwd) => {
    if (!raw) return;
    const primary = normalizeCandidatePath(raw, effectiveCwd);
    if (primary) resolvedTargets.push(primary);
    // If effectiveCwd changed conditionally (e.g. `cd missing || rm .eslintrc.json`), also check baseCwd
    if (effectiveCwd !== baseCwd && !fs.existsSync(effectiveCwd)) {
      const fallback = normalizeCandidatePath(raw, baseCwd);
      if (fallback && fallback !== primary) resolvedTargets.push(fallback);
    }
  };

  const applyChdirs = (startCwd, dirs) => {
    let cur = startCwd;
    for (const dir of dirs || []) {
      const next = normalizeCandidatePath(dir, cur);
      if (next) cur = next;
    }
    return cur;
  };

  for (const { cmd, unwrapped, inheritedChdirs } of parsedCmds) {
    const scopeCwd = applyChdirs(getScopeCwd(cmd.scope), inheritedChdirs);
    const cmdCwd = applyChdirs(scopeCwd, unwrapped.chdirs);

    // 1. Output file redirections (`>`, `>>`, and `>& <file>`; skip fd dups like `2>&1`, `2>&-`, and `/dev/null`)
    for (const r of cmd.redirects) {
      if ((r.operator === '>' || r.operator === '>>' || r.operator === '>&') && r.word && r.word.value) {
        const dest = r.word.value;
        if (dest === '/dev/null' || dest === '/dev/stdout' || dest === '/dev/stderr' || dest === '-' || /^&?\d+-?$/.test(dest)) {
          continue;
        }
        emitTarget(dest, scopeCwd);
      }
    }

    const { execIdx, execName } = unwrapped;
    if (execIdx < 0) continue;
    const args = cmd.words.slice(execIdx + 1).map((w) => w.value);

    // Track `cd` / `pushd` directory changes within scope
    if (execName === 'cd' || execName === 'pushd') {
      const { operands } = collectOperands(args);
      const dir = operands[0];
      if (dir && dir !== '-') {
        const nextDir = normalizeCandidatePath(dir, scopeCwd);
        if (nextDir) setScopeCwd(cmd.scope, nextDir);
      }
      continue;
    }

    if (execName === 'rm' || execName === 'unlink') {
      const { operands } = collectOperands(args);
      for (const op of operands) emitTarget(op, cmdCwd);
    } else if (execName === 'tee') {
      const { operands } = collectOperands(args);
      for (const op of operands) if (op !== '-') emitTarget(op, cmdCwd);
    } else if (execName === 'truncate') {
      const { operands } = collectOperands(args, new Set(['-s', '--size', '-r', '--reference']));
      for (const op of operands) emitTarget(op, cmdCwd);
    } else if (execName === 'chmod' || execName === 'chown') {
      const { operands } = collectOperands(args);
      if (operands.length >= 2) {
        for (const op of operands.slice(1)) emitTarget(op, cmdCwd);
      }
    } else if (execName === 'mv') {
      const { operands, targetDir } = collectOperands(args, new Set(['-S', '--suffix']));
      for (const op of operands) emitTarget(op, cmdCwd);
      if (targetDir) {
        for (const src of operands) emitTarget(path.join(targetDir, path.basename(src)), cmdCwd);
      } else if (operands.length >= 2) {
        const dest = operands[operands.length - 1];
        if (isExistingDir(dest, cmdCwd)) {
          for (const src of operands.slice(0, -1)) emitTarget(path.join(dest, path.basename(src)), cmdCwd);
        }
      }
    } else if (execName === 'cp' || execName === 'ln') {
      const { operands, targetDir } = collectOperands(args, new Set(['-S', '--suffix']));
      if (targetDir) {
        for (const src of operands) emitTarget(path.join(targetDir, path.basename(src)), cmdCwd);
      } else if (operands.length >= 2) {
        const dest = operands[operands.length - 1];
        emitTarget(dest, cmdCwd);
        if (isExistingDir(dest, cmdCwd)) {
          for (const src of operands.slice(0, -1)) emitTarget(path.join(dest, path.basename(src)), cmdCwd);
        }
      }
    } else if (execName === 'sed') {
      let inPlace = false;
      let endOpts = false;
      const operands = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (!endOpts && a === '--') { endOpts = true; continue; }
        if (!endOpts && a.startsWith('-') && a !== '-') {
          if (a === '-i' || a.startsWith('-i') || a === '--in-place' || a.startsWith('--in-place=')) {
            inPlace = true;
            continue;
          }
          if (!a.startsWith('--') && /^-[a-zA-Z]*i/.test(a)) {
            const cluster = a.slice(1);
            const iPos = cluster.indexOf('i');
            const efPos = cluster.search(/[ef]/);
            if (efPos === -1 || iPos < efPos) inPlace = true;
          }
          if (a === '-e' || a === '--expression' || a === '-f' || a === '--file') { i++; continue; }
          continue;
        }
        operands.push(a);
      }
      if (inPlace) {
        for (const op of operands) emitTarget(op, cmdCwd);
      }
    } else if (execName === 'perl') {
      let inPlace = false;
      let endOpts = false;
      const operands = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (!endOpts && a === '--') { endOpts = true; continue; }
        if (!endOpts && a.startsWith('-') && a !== '-') {
          if (a === '-e' || a === '-E' || a === '-I' || a === '-M' || a === '-m') { i++; continue; }
          if (!a.startsWith('--')) {
            const cluster = a.slice(1);
            for (let k = 0; k < cluster.length; k++) {
              const ch = cluster[k];
              if (ch === 'i') { inPlace = true; break; }
              if ('eEIMmx'.includes(ch)) break;
            }
          }
          continue;
        }
        operands.push(a);
      }
      if (inPlace) {
        for (const op of operands) emitTarget(op, cmdCwd);
      }
    } else if (execName === 'dd') {
      for (const a of args) {
        if (a.startsWith('of=') && a.length > 3) emitTarget(a.slice(3), cmdCwd);
      }
    } else if (execName === 'git' || execName === 'git.exe') {
      let gitCwd = cmdCwd;
      let subIdx = 0;
      for (; subIdx < args.length; subIdx++) {
        const tok = args[subIdx];
        if (!tok.startsWith('-')) break;
        if (tok === '--') { subIdx++; break; }
        if (tok === '-C' && subIdx + 1 < args.length) {
          const next = normalizeCandidatePath(args[++subIdx], gitCwd);
          if (next) gitCwd = next;
          continue;
        }
        if (tok.startsWith('-C') && tok.length > 2) {
          const next = normalizeCandidatePath(tok.slice(2), gitCwd);
          if (next) gitCwd = next;
          continue;
        }
        if (GIT_GLOBAL_VALUE_FLAGS.has(tok)) subIdx++;
      }
      if (args[subIdx] === 'rm') {
        const { operands } = collectOperands(args.slice(subIdx + 1));
        for (const op of operands) emitTarget(op, gitCwd);
      }
    }
  }

  return resolvedTargets;
}

function extractAllEditTargets(toolName, args, rawArgs, cwd, shellCmds = [], parsedShellCmds = null) {
  const baseCwd = path.resolve(cwd || process.cwd());
  const out = [];
  const addPath = (raw) => expandWithRealpath(normalizeCandidatePath(raw, baseCwd), out);

  const scanPatchText = (txt) => {
    if (typeof txt !== 'string') return;
    PATCH_FILE_RE.lastIndex = 0;
    let m;
    while ((m = PATCH_FILE_RE.exec(txt)) !== null) {
      addPath(m[1]);
    }
  };

  if (typeof rawArgs === 'string') {
    scanPatchText(rawArgs);
  }

  const isDirectEditTool = !toolName || EDIT_TOOL_RE.test(toolName);
  if (args && typeof args === 'object') {
    if (isDirectEditTool) {
      for (const k of PATH_KEYS) {
        if (typeof args[k] === 'string' && args[k].trim()) addPath(args[k]);
      }
      if (Array.isArray(args.edits)) {
        for (const ed of args.edits) {
          if (!ed || typeof ed !== 'object') continue;
          for (const k of PATH_KEYS) {
            if (typeof ed[k] === 'string' && ed[k].trim()) addPath(ed[k]);
          }
        }
      }
      if (Array.isArray(args.files)) {
        for (const f of args.files) {
          if (typeof f === 'string') addPath(f);
          else if (f && typeof f === 'object') {
            for (const k of PATH_KEYS) if (typeof f[k] === 'string') addPath(f[k]);
          }
        }
      }
    }
    if (/apply_patch/i.test(toolName) || typeof args.patch === 'string' || typeof args.input === 'string') {
      for (const k of ['input', 'patch', 'command', 'cmd']) scanPatchText(args[k]);
    }
  }

  for (const cmd of shellCmds) {
    scanPatchText(cmd);
  }

  const parsed = parsedShellCmds || shellCmds.flatMap((c) => collectParsedCommands(c).commands);
  for (const target of extractShellMutatedTargets(parsed, baseCwd)) {
    expandWithRealpath(target, out);
  }

  return out;
}

/**
 * Evaluate ECC verbatim PreToolUse guards across Antigravity, Claude Code & Codex:
 *   1. block-no-verify.js (+ AST-based git config core.hooksPath / GIT_CONFIG_GLOBAL guard)
 *   2. config-protection.js (lexical + realpath symlink resolution, MultiEdit, apply_patch & AST shell mutations)
 */
function evaluateEccGuards(payload, opts = {}) {
  const { toolName, args, rawArgs, cwd } = extractToolInfo(payload);
  const { shellCmds, nonShellCode } = extractShellCommands(toolName, args, rawArgs);
  const parsedShellCmds = [];
  let parseIncomplete = false;
  for (const cmd of shellCmds) {
    const res = collectParsedCommands(cmd);
    parsedShellCmds.push(...res.commands);
    if (res.incomplete) parseIncomplete = true;
  }

  const allowNoVerify = opts.allowNoVerify ?? (process.env.HARNESS_ALLOW_NO_VERIFY === '1');
  const allowConfigEdit = opts.allowConfigEdit ?? (process.env.HARNESS_ALLOW_CONFIG_EDIT === '1');

  // Fail-closed when shell AST parser hits safety cap/depth/budget limit (H-R3-2)
  if (parseIncomplete && (!allowNoVerify || !allowConfigEdit)) {
    return {
      allow: false,
      guard: !allowNoVerify ? 'ecc-block-no-verify' : 'ecc-config-protection',
      reason: 'Shell command exceeded safety analysis limit (fail-closed). Split into smaller commands.',
    };
  }

  // 1. Block git hook bypasses (--no-verify, -n, core.hooksPath, GIT_CONFIG_GLOBAL/SYSTEM)
  if (!allowNoVerify) {
    const gitConfigErr = checkParsedGitHookBypass(parsedShellCmds);
    if (gitConfigErr) {
      return { allow: false, guard: 'ecc-block-no-verify', reason: gitConfigErr };
    }
    for (const cmd of shellCmds) {
      const res = blockNoVerify.run(JSON.stringify({ tool_input: { command: cmd } }));
      if (res && res.exitCode === 2) {
        return {
          allow: false,
          guard: 'ecc-block-no-verify',
          reason: String(res.stderr || 'Git hook bypass (--no-verify / core.hooksPath) is blocked.').replace(/^BLOCKED:\s*/i, ''),
        };
      }
    }
    for (const code of nonShellCode) {
      if (NON_SHELL_EXEC_API_RE.test(code) && INLINE_NON_SHELL_GIT_BYPASS_RE.test(code)) {
        return {
          allow: false,
          guard: 'ecc-block-no-verify',
          reason: 'Git hook bypass (--no-verify / core.hooksPath) inside inline script execution is blocked.',
        };
      }
    }
  }

  // 2. Block weakening existing linter/formatter configs on edit tools, apply_patch, or AST-verified shell mutations
  const shouldCheckEdits = !toolName || EDIT_TOOL_RE.test(toolName) || shellCmds.length > 0;
  if (!allowConfigEdit && shouldCheckEdits) {
    const targets = extractAllEditTargets(toolName, args, rawArgs, cwd, shellCmds, parsedShellCmds);
    if (targets.length > 0) {
      const res = configProtection.run({
        tool_input: {
          file_path: targets[0],
          edits: targets.map((fp) => ({ file_path: fp })),
        },
      });
      if (res && res.exitCode === 2) {
        return {
          allow: false,
          guard: 'ecc-config-protection',
          reason: String(res.stderr || 'Modifying existing linter/formatter config is blocked; fix source code instead.').replace(/^BLOCKED:\s*/i, ''),
        };
      }
    }
  }

  return { allow: true };
}

module.exports = {
  evaluateEccGuards,
  extractShellCommands,
  extractAllEditTargets,
};
