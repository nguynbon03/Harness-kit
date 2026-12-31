'use strict';

/**
 * poteto-guards.cjs — Hardened PreToolUse guardrails distilled from Lauren Tan (poteto/noodle).
 *
 * Enforces `poteto-block-sleep`: blocks wasteful bare shell `sleep` polling commands
 * (including wrappers, redirections, subshells, brace groups, command substitutions,
 * here-strings, piped shells, ANSI-C quoting, line continuations, and inline env smuggling)
 * while allowing legitimate compound commands (`npm test & sleep 1`), `command -v sleep`,
 * `exec -a sleep true`, `bash deploy.sh -c "sleep 10"`, `sleep --help`, and quoted strings.
 *
 * Override exclusively via host `process.env.HARNESS_ALLOW_SHELL_SLEEP=1`.
 */

const { decodeQuotedString } = require('./security.cjs');

const MAX_CMD_LENGTH = 65536;
const MAX_RECURSION_DEPTH = 5;
const SHELL_TOOL_RE = /(?:bash|shell|command|terminal|exec|powershell|ctx_)/i;
const SHELL_LANGS = new Set(['shell', 'bash', 'sh', 'zsh', 'dash', 'ksh', 'fish']);
const SHELL_BIN_RE = /^(?:ba|z|da|k|mk|a|fi|tc|c)?sh$/i;
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
const REDIR_ONLY_RE = /^(?:\d+)?(?:>>?|<<?|[<>]&|&>>?)(?:\S*)$/;
const REDIR_OP_ONLY_RE = /^(?:\d+)?(?:>>?|<<?|[<>]&|&>>?)$/;

function cmdBasename(value) {
  return String(value || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
}

function posixQuote(arg) {
  const s = String(arg);
  if (/^[a-zA-Z0-9_@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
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

function formatArgvArray(arr) {
  return arr.map((v) => posixQuote(String(v))).join(' ');
}

function extractShellStrings(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const tc = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : null;
  const toolName = String(
    (tc && (tc.name || tc.toolName)) ||
    payload.tool_name ||
    payload.toolName ||
    payload.tool ||
    ''
  ).trim();
  if (toolName && !SHELL_TOOL_RE.test(toolName)) return [];

  const rawArgs =
    (tc && (tc.args ?? tc.arguments ?? tc.input)) ??
    payload.tool_input ??
    payload.toolInput ??
    payload.arguments ??
    payload.input ??
    null;
  const args = parseMaybeJsonObject(rawArgs);
  const out = [];

  const pushStr = (raw) => {
    if (typeof raw !== 'string') return;
    const decoded = decodeQuotedString(raw.trim()).trim();
    if (decoded) out.push(decoded);
  };

  if (!args) {
    if (typeof rawArgs === 'string') pushStr(rawArgs);
    return out;
  }

  if (Array.isArray(args.commands)) {
    for (const item of args.commands) {
      if (typeof item === 'string') pushStr(item);
      else if (item && typeof item === 'object') {
        if (typeof item.command === 'string') pushStr(item.command);
        else if (Array.isArray(item.command) && item.command.length > 0) out.push(formatArgvArray(item.command));
        if (typeof item.cmd === 'string') pushStr(item.cmd);
        else if (Array.isArray(item.cmd) && item.cmd.length > 0) out.push(formatArgvArray(item.cmd));
      }
    }
  }
  if (typeof args.code === 'string' && args.code.trim()) {
    const lang = String(args.language || '').trim().toLowerCase();
    if (!lang || SHELL_LANGS.has(lang)) pushStr(args.code);
  }
  for (const key of ['CommandLine', 'command', 'cmd', 'script']) {
    const val = args[key];
    if (typeof val === 'string') pushStr(val);
    else if (Array.isArray(val) && val.length > 0) {
      out.push(formatArgvArray(val));
    }
  }
  return [...new Set(out)];
}

function foldLineContinuations(cmd) {
  let out = '';
  let inSingle = false;
  let inAnsiSingle = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (inAnsiSingle) {
      if (ch === '\\' && i + 1 < cmd.length) {
        out += ch + cmd[++i];
        continue;
      }
      if (ch === "'") inAnsiSingle = false;
      out += ch;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      out += ch;
      continue;
    }
    if (ch === '$' && cmd[i + 1] === "'") {
      inAnsiSingle = true;
      out += "$'";
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === '\\') {
      if (cmd[i + 1] === '\n') { i += 1; continue; }
      if (cmd[i + 1] === '\r' && cmd[i + 2] === '\n') { i += 2; continue; }
    }
    out += ch;
  }
  return out;
}

function decodeAnsiCEscape(s, pos) {
  const ch = s[pos];
  if (ch === 'n') return { val: '\n', next: pos + 1 };
  if (ch === 'r') return { val: '\r', next: pos + 1 };
  if (ch === 't') return { val: '\t', next: pos + 1 };
  if (ch === '\\' || ch === "'" || ch === '"') return { val: ch, next: pos + 1 };
  if (ch === 'x') {
    const hex = s.slice(pos + 1, pos + 3);
    if (/^[0-9a-fA-F]{1,2}/.test(hex)) {
      const m = hex.match(/^[0-9a-fA-F]{1,2}/)[0];
      return { val: String.fromCharCode(parseInt(m, 16)), next: pos + 1 + m.length };
    }
  }
  if (ch === 'u' || ch === 'U') {
    const width = ch === 'u' ? 4 : 8;
    const m = s.slice(pos + 1, pos + 1 + width).match(/^[0-9a-fA-F]{1,8}/);
    if (m) {
      const cp = parseInt(m[0], 16);
      if (cp <= 0x10FFFF) return { val: String.fromCodePoint(cp), next: pos + 1 + m[0].length };
    }
  }
  if (ch >= '0' && ch <= '7') {
    const m = s.slice(pos, pos + 3).match(/^[0-7]{1,3}/)[0];
    return { val: String.fromCharCode(parseInt(m, 8)), next: pos + m.length };
  }
  return { val: ch || '', next: pos + 1 };
}

/**
 * Check for linear-time shell short-flag string containing any target char (zero ReDoS).
 */
function isShortAlphaFlagContaining(flag, chars) {
  if (typeof flag !== 'string' || flag.length < 2 || flag[0] !== '-' || flag[1] === '-') return false;
  let hit = false;
  for (let i = 1; i < flag.length; i++) {
    const c = flag.charCodeAt(i);
    const isLetter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    if (!isLetter) return false;
    if (chars.includes(flag[i])) hit = true;
  }
  return hit;
}

function isShellShortCFlag(flag) {
  return isShortAlphaFlagContaining(flag, 'c');
}

/**
 * Split a shell command into top-level pipeline/list units preserving pipe relationships
 * and NOT splitting on `&` inside FD/combined redirections (`2>&1`, `<&0`, `&>/dev/null`, `|&`).
 */
function parseShellPipelines(src) {
  const s = foldLineContinuations(String(src || ''));
  const pipelines = [];
  let curPipeline = [];
  let curTokens = [];
  let tok = '';
  let hasTok = false;
  let quote = null; // "'", '"', "$'"

  const flushTok = () => {
    if (hasTok) {
      curTokens.push(tok);
      tok = '';
      hasTok = false;
    }
  };
  const flushCmd = () => {
    flushTok();
    if (curTokens.length > 0) {
      curPipeline.push(curTokens);
      curTokens = [];
    }
  };
  const flushPipeline = () => {
    flushCmd();
    if (curPipeline.length > 0) {
      pipelines.push(curPipeline);
      curPipeline = [];
    }
  };

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else tok += ch;
      continue;
    }
    if (quote === "$'") {
      if (ch === '\\' && i + 1 < s.length) {
        const dec = decodeAnsiCEscape(s, i + 1);
        tok += dec.val;
        i = dec.next - 1;
      } else if (ch === "'") {
        quote = null;
      } else {
        tok += ch;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < s.length) {
        tok += s[++i];
      } else if (ch === '"') {
        quote = null;
      } else {
        tok += ch;
      }
      continue;
    }

    // Unquoted mode
    if (ch === '\\' && i + 1 < s.length) {
      tok += s[++i];
      hasTok = true;
      continue;
    }
    if (ch === '$' && (s[i + 1] === "'" || s[i + 1] === '"')) {
      quote = s[i + 1] === "'" ? "$'" : '"';
      hasTok = true;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasTok = true;
      continue;
    }
    // Parameter expansion ${...} stays inside current token so `sleep ${N}s` does not split on `}`
    if (ch === '$' && s[i + 1] === '{') {
      let depth = 1;
      let j = i + 2;
      while (j < s.length && depth > 0) {
        if (s[j] === '\\' && j + 1 < s.length) { j += 2; continue; }
        if (s[j] === '{') depth++;
        else if (s[j] === '}') depth--;
        j++;
      }
      if (depth === 0) {
        tok += s.slice(i, j);
        hasTok = true;
        i = j - 1;
        continue;
      }
    }
    // Command substitutions $(...) / <(...) / >(...) -> treat as standalone token preserving body
    if ((ch === '$' || ch === '<' || ch === '>') && s[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      let sSingle = false;
      let sDouble = false;
      let sEsc = false;
      while (j < s.length && depth > 0) {
        const c = s[j];
        if (sEsc) { sEsc = false; j++; continue; }
        if (c === '\\' && !sSingle) { sEsc = true; j++; continue; }
        if (c === "'" && !sDouble) sSingle = !sSingle;
        else if (c === '"' && !sSingle) sDouble = !sDouble;
        else if (!sSingle && !sDouble) {
          if (c === '(') depth++;
          else if (c === ')') depth--;
        }
        j++;
      }
      if (depth === 0) {
        tok += s.slice(i, j);
        hasTok = true;
        i = j - 1;
        continue;
      }
    }
    if (ch === '`') {
      let j = i + 1;
      let bEsc = false;
      while (j < s.length) {
        const c = s[j];
        if (bEsc) { bEsc = false; j++; continue; }
        if (c === '\\') { bEsc = true; j++; continue; }
        if (c === '`') break;
        j++;
      }
      if (j < s.length) {
        tok += s.slice(i, j + 1);
        hasTok = true;
        i = j;
        continue;
      }
    }
    if (ch === '#' && !hasTok) {
      while (i < s.length && s[i] !== '\n') i++;
      flushPipeline();
      continue;
    }
    if (ch === '\n' || ch === ';') {
      flushPipeline();
      continue;
    }
    // Subshell / group delimiters when standalone
    if ((ch === '(' || ch === ')' || ch === '{' || ch === '}') && !hasTok) {
      flushPipeline();
      continue;
    }
    if (ch === ')' || ch === '}') {
      flushPipeline();
      continue;
    }
    // Handle &&, ||, |&, |, and background & (without splitting FD redirections >&, <&, &>)
    if (ch === '&') {
      const prev = i > 0 ? s[i - 1] : '';
      const next = s[i + 1] || '';
      if (prev === '>' || prev === '<') {
        tok += ch;
        hasTok = true;
        continue;
      }
      if (next === '>') {
        tok += ch;
        hasTok = true;
        continue;
      }
      if (next === '&') i++;
      flushPipeline();
      continue;
    }
    if (ch === '|') {
      if (s[i + 1] === '|') {
        i++;
        flushPipeline();
      } else {
        if (s[i + 1] === '&') i++;
        flushCmd();
      }
      continue;
    }
    // Here-string <<<
    if (ch === '<' && s[i + 1] === '<' && s[i + 2] === '<') {
      flushTok();
      curTokens.push('<<<');
      i += 2;
      continue;
    }
    if (/\s/.test(ch)) {
      flushTok();
      continue;
    }
    tok += ch;
    hasTok = true;
  }
  flushPipeline();
  return pipelines;
}

/**
 * Strip prefix and inline shell redirections (`2>/dev/null`, `>&2`, `> out`, `< in`),
 * preserving `<<< <here-string>` operand separately so `bash <<< "sleep 10"` is caught.
 */
function stripRedirections(tokens) {
  const clean = [];
  const hereStrings = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '<<<') {
      if (i + 1 < tokens.length) hereStrings.push(tokens[++i]);
      continue;
    }
    if (REDIR_OP_ONLY_RE.test(t)) {
      i++; // skip redirection target operand
      continue;
    }
    if (REDIR_ONLY_RE.test(t)) {
      continue;
    }
    clean.push(t);
  }
  return { clean, hereStrings };
}

function isHelpOrVersionOnly(args) {
  return args.some((a) => a === '--help' || a === '-h' || a === '--version' || a === '-V');
}

function isSleepSimpleCommand(rawTokens, depth = 0) {
  if (!Array.isArray(rawTokens) || rawTokens.length === 0) return false;
  if (depth > MAX_RECURSION_DEPTH) {
    return rawTokens.some((t) => /\bsleep\b/i.test(t));
  }

  const { clean: tokens, hereStrings } = stripRedirections(rawTokens);
  if (tokens.length === 0) return false;

  // Pure no-op wrapper around command/process substitution, e.g. `$(sleep 10)`, `` `sleep 10` ``, `: <(sleep 10)`
  if (tokens.length === 1) {
    const single = tokens[0];
    if ((single.startsWith('$(') || single.startsWith('<(') || single.startsWith('>(')) && single.endsWith(')')) {
      return isPureSleepCommand(single.slice(2, -1), depth + 1);
    }
    if (single.startsWith('`') && single.endsWith('`') && single.length >= 2) {
      return isPureSleepCommand(single.slice(1, -1), depth + 1);
    }
  }
  if ((tokens[0] === ':' || tokens[0] === 'true') && tokens.length >= 2) {
    const subs = tokens.slice(1).filter((t) =>
      ((t.startsWith('$(') || t.startsWith('<(') || t.startsWith('>(')) && t.endsWith(')')) ||
      (t.startsWith('`') && t.endsWith('`'))
    );
    if (subs.length === tokens.length - 1) {
      return subs.every((t) => isPureSleepCommand(t.startsWith('`') ? t.slice(1, -1) : t.slice(2, -1), depth + 1));
    }
  }

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === '!') { i++; continue; }
    if (ENV_ASSIGN_RE.test(t)) { i++; continue; }

    const base = cmdBasename(t);

    if (base === 'command') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') {
        if (isShortAlphaFlagContaining(tokens[i], 'vV')) {
          return false; // lookup only, never executes sleep
        }
        i++;
      }
      if (i < tokens.length && tokens[i] === '--') i++;
      continue;
    }

    if (base === 'exec') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') {
        if (tokens[i] === '-a') { i += 2; continue; }
        i++;
      }
      if (i < tokens.length && tokens[i] === '--') i++;
      continue;
    }

    if (base === 'builtin' || base === 'nohup' || base === 'time') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') i++;
      if (i < tokens.length && tokens[i] === '--') i++;
      continue;
    }

    if (base === 'sudo' || base === 'doas') {
      i++;
      while (i < tokens.length) {
        const a = tokens[i];
        if (a === '--') { i++; break; }
        if (a === '-u' || a === '-g' || a === '-C' || a === '-h' || a === '-p') { i += 2; continue; }
        if (a.startsWith('-')) { i++; continue; }
        if (ENV_ASSIGN_RE.test(a)) { i++; continue; }
        break;
      }
      continue;
    }

    if (base === 'nice') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') {
        if (tokens[i] === '-n') { i += 2; continue; }
        i++;
      }
      if (i < tokens.length && tokens[i] === '--') i++;
      continue;
    }

    if (base === 'timeout') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') {
        if (tokens[i] === '-k' || tokens[i] === '-s' || tokens[i] === '--kill-after' || tokens[i] === '--signal') {
          i += 2;
          continue;
        }
        i++;
      }
      if (i < tokens.length && tokens[i] === '--') i++;
      if (i < tokens.length) i++; // duration operand
      continue;
    }

    if (base === 'stdbuf') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') {
        if (tokens[i] === '-i' || tokens[i] === '-o' || tokens[i] === '-e') { i += 2; continue; }
        i++;
      }
      if (i < tokens.length && tokens[i] === '--') i++;
      continue;
    }

    if (base === 'caffeinate') {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '--') {
        if (tokens[i] === '-t' || tokens[i] === '-w') { i += 2; continue; }
        i++;
      }
      if (i < tokens.length && tokens[i] === '--') i++;
      continue;
    }

    if (base === 'eval') {
      let eIdx = i + 1;
      if (tokens[eIdx] === '--') eIdx++;
      const rest = tokens.slice(eIdx).join(' ');
      return rest ? isPureSleepCommand(rest, depth + 1) : false;
    }

    if (base === 'env') {
      const evalEnvSplit = (splitArg, restStart) => {
        const trimmedSplit = String(splitArg || '').trim();
        const prefix = trimmedSplit.startsWith('-') ? 'env ' : '';
        const combined = [prefix + trimmedSplit, ...tokens.slice(restStart).map(posixQuote)].join(' ').trim();
        return isPureSleepCommand(combined, depth + 1);
      };
      i++;
      while (i < tokens.length) {
        const a = tokens[i];
        if (a === '--') { i++; break; }
        if (a === '-u' || a === '-C' || a === '--chdir' || a === '--unset') { i += 2; continue; }
        if (a === '--split-string') {
          if (i + 1 < tokens.length) return evalEnvSplit(tokens[i + 1], i + 2);
          return false;
        }
        if (a.startsWith('--split-string=')) {
          return evalEnvSplit(a.slice('--split-string='.length), i + 1);
        }
        // Clustered short flags like -iS, -iS"sleep 10", -iu VAR, -iC /tmp
        if (a.startsWith('-') && !a.startsWith('--') && a.length > 1) {
          const sIdx = a.indexOf('S');
          if (sIdx >= 1) {
            const attached = a.slice(sIdx + 1);
            const script = attached || tokens[i + 1] || '';
            const restStart = attached ? i + 1 : i + 2;
            return evalEnvSplit(script, restStart);
          }
          const lastChar = a[a.length - 1];
          if (lastChar === 'u' || lastChar === 'C') { i += 2; continue; }
          i++;
          continue;
        }
        if (a.startsWith('-')) { i++; continue; }
        if (ENV_ASSIGN_RE.test(a)) { i++; continue; }
        break;
      }
      continue;
    }

    if (SHELL_BIN_RE.test(base)) {
      if (hereStrings.length > 0 && i === tokens.length - 1) {
        return hereStrings.every((hs) => isPureSleepCommand(hs, depth + 1));
      }
      let j = i + 1;
      while (j < tokens.length) {
        const flag = tokens[j];
        if (flag === '--') break;
        if (flag === '-o' || flag === '+o') { j += 2; continue; }
        if (isShellShortCFlag(flag)) {
          const scriptIdx = tokens[j + 1] === '--' ? j + 2 : j + 1;
          if (scriptIdx < tokens.length) {
            return isPureSleepCommand(tokens[scriptIdx], depth + 1);
          }
          return false;
        }
        if (!flag.startsWith('-') && !flag.startsWith('+')) {
          // Positional script filename (e.g. `bash deploy.sh -c "sleep 10"`): stop scanning shell flags
          return false;
        }
        j++;
      }
      if (hereStrings.length > 0) {
        return hereStrings.every((hs) => isPureSleepCommand(hs, depth + 1));
      }
      return false;
    }

    if (base === 'sleep') {
      const sleepArgs = tokens.slice(i + 1);
      if (isHelpOrVersionOnly(sleepArgs)) return false;
      return true;
    }
    return false;
  }
  return false;
}

/**
 * Evaluate a pipeline (e.g. `echo "sleep 10" | sh` or `sleep 10`).
 */
function isSleepPipeline(pipeline, depth = 0) {
  if (!Array.isArray(pipeline) || pipeline.length === 0) return false;
  if (pipeline.length === 1) return isSleepSimpleCommand(pipeline[0], depth);

  // Detect `echo/printf "sleep 10" | [wrappers] sh/bash/zsh`
  if (pipeline.length === 2) {
    const { clean: lhs } = stripRedirections(pipeline[0]);
    const { clean: rhs } = stripRedirections(pipeline[1]);
    if (lhs.length >= 2 && rhs.length >= 1) {
      const lhsBin = cmdBasename(lhs[0]);
      if (lhsBin === 'echo' || lhsBin === 'printf') {
        let idx = 1;
        if (lhsBin === 'echo') {
          while (idx < lhs.length && /^-[neE]+$/.test(lhs[idx])) idx++;
        } else {
          if (lhs[idx] === '--') idx++;
          // If printf has format string + operand(s), inspect operands (e.g. `printf "%s\n" "sleep 10"`)
          if (lhs.length - idx >= 2 && lhs[idx].includes('%')) idx++;
        }
        const pipedText = lhs.slice(idx).join(' ');
        // Check if rhs terminates in a shell binary (optionally after wrappers)
        let rIdx = 0;
        while (rIdx < rhs.length && (ENV_ASSIGN_RE.test(rhs[rIdx]) || ['env', 'command', 'exec', 'sudo', 'doas', 'nohup'].includes(cmdBasename(rhs[rIdx])))) {
          rIdx++;
        }
        if (rIdx < rhs.length && SHELL_BIN_RE.test(cmdBasename(rhs[rIdx]))) {
          const rhsRest = rhs.slice(rIdx + 1);
          const hasScriptFile = rhsRest.some((a) => !a.startsWith('-') && !a.startsWith('+'));
          if (!hasScriptFile && pipedText && isPureSleepCommand(pipedText, depth + 1)) {
            return true;
          }
        }
      }
    }
  }

  return pipeline.every((seg) => isSleepSimpleCommand(seg, depth));
}

function isRedirectionOnlyPipeline(pipeline) {
  return pipeline.length === 1 && stripRedirections(pipeline[0]).clean.length === 0 && stripRedirections(pipeline[0]).hereStrings.length === 0;
}

function isPureSleepCommand(cmd, depth = 0) {
  const s = String(cmd || '').trim();
  if (!s) return false;
  if (s.length > MAX_CMD_LENGTH) return false;
  if (depth > MAX_RECURSION_DEPTH) {
    return /\bsleep\b/i.test(s);
  }
  const pipelines = parseShellPipelines(s);
  const meaningful = pipelines.filter((p) => !isRedirectionOnlyPipeline(p));
  if (meaningful.length === 0) return false;
  return meaningful.every((p) => isSleepPipeline(p, depth));
}

function evaluatePotetoGuards(payload) {
  if (process.env.HARNESS_ALLOW_SHELL_SLEEP === '1') {
    return { allow: true };
  }
  const cmds = extractShellStrings(payload);
  for (const cmd of cmds) {
    if (isPureSleepCommand(cmd)) {
      return {
        allow: false,
        rule: 'poteto-block-sleep',
        reason: 'Bare shell `sleep` polling wastes agent turns (poteto/noodle guard). Use reactive wakeup, NotificationTimeoutSeconds, or `schedule` instead (set host env HARNESS_ALLOW_SHELL_SLEEP=1 only if intentionally required).',
      };
    }
  }
  return { allow: true };
}

module.exports = {
  evaluatePotetoGuards,
  isPureSleepCommand,
  parseShellPipelines,
};
