'use strict';

const path = require('node:path');
const { decodeQuotedString } = require('./security.cjs');

const MAX_RECURSION_DEPTH = 6;
const MAX_CMD_LENGTH = 65536;
const ORCA_BIN_BASE_RE = /^orca(?:-(?:dev|ide))?(?:\.exe)?$/i;
const SHELL_BIN_BASE_RE = /^(?:ba|z|da|k|mk|a|fi|tc|c)?sh$/i;
const INLINE_INTERP_RE = /^(?:node|nodejs|bun|deno|python[23]?|ruby|perl)$/i;

// Options on `orca`, `orca agent launch`, and `orca worktree create` that consume a following value token
const GLOBAL_VALUE_FLAGS = new Set(['--environment', '--pairing-code']);
const GLOBAL_BOOL_FLAGS = new Set(['--json', '--full']);

const LAUNCH_VALUE_FLAGS = new Set([
  '--environment', '--pairing-code', '--agent', '--worktree', '--prompt',
  '--model', '--effort', '--surface', '--retry-launch', '--retry-request',
  '--repo', '--project', '--host', '--project-host-setup', '--name',
  '--base-branch', '--branch', '--reference', '--reference-site',
  '--issue', '--pr', '--linear-issue', '--gitlab-issue', '--gitlab-mr',
  '--comment', '--setup', '--parent-worktree', '--parent-environment',
]);

function foldLineContinuations(cmd) {
  let out = '';
  let inSingle = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (ch === "'" && !inSingle) {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === "'" && inSingle) {
      inSingle = false;
      out += ch;
      continue;
    }
    if (!inSingle && ch === '\\') {
      if (cmd[i + 1] === '\n') { i += 1; continue; }
      if (cmd[i + 1] === '\r' && cmd[i + 2] === '\n') { i += 2; continue; }
    }
    out += ch;
  }
  return out;
}

function extractCommandSubstitutions(cmd) {
  const subs = [];
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\' && !inSingle) { escaped = true; continue; }
    if (ch === "'" && !inDouble) { inSingle = !inSingle; continue; }
    if (ch === '"' && !inSingle) { inDouble = !inDouble; continue; }
    if (inSingle) continue;

    // $( ... ) / <( ... ) / >( ... ) balanced scan
    if ((ch === '$' || (ch === '<' && !inDouble) || (ch === '>' && !inDouble)) && cmd[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      let sSingle = false;
      let sDouble = false;
      let sEsc = false;
      while (j < cmd.length && depth > 0) {
        const c = cmd[j];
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
        subs.push(cmd.slice(i + 2, j - 1));
        i = j - 1;
      }
      continue;
    }

    // ` ... ` backtick scan
    if (ch === '`') {
      let j = i + 1;
      let bEsc = false;
      while (j < cmd.length) {
        const c = cmd[j];
        if (bEsc) { bEsc = false; j++; continue; }
        if (c === '\\') { bEsc = true; j++; continue; }
        if (c === '`') break;
        j++;
      }
      if (j < cmd.length) {
        subs.push(cmd.slice(i + 1, j));
        i = j;
      }
    }
  }
  return subs;
}

function splitTopLevelSegments(cmd) {
  const segs = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let parenDepth = 0;

  const pushSeg = (sepAfter) => {
    const trimmed = cur.trim();
    if (trimmed) segs.push({ text: trimmed, sepAfter });
    cur = '';
  };

  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (escaped) { cur += ch; escaped = false; continue; }
    if (ch === '\\' && !inSingle) { cur += ch; escaped = true; continue; }
    if (ch === "'" && !inDouble) { inSingle = !inSingle; cur += ch; continue; }
    if (ch === '"' && !inSingle) { inDouble = !inDouble; cur += ch; continue; }

    if (!inSingle && !inDouble) {
      if ((ch === '$' || ch === '<' || ch === '>') && cmd[i + 1] === '(') {
        parenDepth++;
        cur += cmd.slice(i, i + 2);
        i++;
        continue;
      }
      if (parenDepth > 0) {
        if (ch === '(') parenDepth++;
        else if (ch === ')') parenDepth--;
        cur += ch;
        continue;
      }

      const two = cmd.slice(i, i + 2);
      if (two === '&&' || two === '||' || two === '|&') {
        pushSeg(two);
        i++;
        continue;
      }
      if (ch === ';' || ch === '\n' || ch === '|' || ch === '(' || ch === ')') {
        pushSeg(ch);
        continue;
      }
      if ((ch === '{' && (!cur.trim() || /\s$/.test(cur))) || (ch === '}' && (!cur.trim() || /[;\s&|]$/.test(cur)))) {
        pushSeg(ch);
        continue;
      }
      // Single background `&` (not `>&`, `<&`, `&>`, `&&`)
      if (ch === '&') {
        const prev = i > 0 ? cmd[i - 1] : '';
        const next = cmd[i + 1] || '';
        if (prev !== '>' && prev !== '<' && next !== '>' && next !== '&') {
          pushSeg('&');
          continue;
        }
      }
    }
    cur += ch;
  }
  pushSeg('');
  return segs;
}

function decodeAnsiCChar(seg, startIdx) {
  const ch = seg[startIdx];
  if (ch === 'n') return { val: '\n', advance: 1 };
  if (ch === 'r') return { val: '\r', advance: 1 };
  if (ch === 't') return { val: '\t', advance: 1 };
  if (ch === '\\' || ch === "'" || ch === '"') return { val: ch, advance: 1 };
  if (ch === 'x') {
    const hex = seg.slice(startIdx + 1, startIdx + 3);
    if (/^[0-9a-fA-F]{1,2}$/.test(hex)) {
      return { val: String.fromCharCode(parseInt(hex, 16)), advance: 1 + hex.length };
    }
  }
  if (/^[0-7]$/.test(ch)) {
    const oct = seg.slice(startIdx, startIdx + 3).match(/^[0-7]{1,3}/)[0];
    return { val: String.fromCharCode(parseInt(oct, 8) & 0xff), advance: oct.length };
  }
  return { val: ch || '', advance: ch ? 1 : 0 };
}

function tokenizeShellWords(seg) {
  const tokens = [];
  let cur = '';
  let touched = false;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let substDepth = 0;

  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (escaped) {
      cur += ch;
      touched = true;
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      escaped = true;
      touched = true;
      continue;
    }
    // ANSI-C quoting: $'...' (supports \xHH, \NNN, \' escapes)
    if (!inSingle && !inDouble && substDepth === 0 && ch === '$' && seg[i + 1] === "'") {
      touched = true;
      let j = i + 2;
      while (j < seg.length && seg[j] !== "'") {
        if (seg[j] === '\\' && j + 1 < seg.length) {
          const dec = decodeAnsiCChar(seg, j + 1);
          cur += dec.val;
          j += 1 + dec.advance;
        } else {
          cur += seg[j];
          j++;
        }
      }
      i = j;
      continue;
    }
    if (ch === "'" && !inDouble && substDepth === 0) {
      inSingle = !inSingle;
      touched = true;
      continue;
    }
    if (ch === '"' && !inSingle && substDepth === 0) {
      inDouble = !inDouble;
      touched = true;
      continue;
    }
    if (!inSingle && ch === '$' && seg[i + 1] === '(') {
      substDepth++;
      cur += '$(';
      touched = true;
      i++;
      continue;
    }
    if (substDepth > 0) {
      if (ch === '(') substDepth++;
      else if (ch === ')') substDepth--;
      cur += ch;
      touched = true;
      continue;
    }
    if (!inSingle && !inDouble && /\s/.test(ch)) {
      if (touched) {
        tokens.push(cur);
        cur = '';
        touched = false;
      }
      if (seg[i + 1] === '#') break;
      continue;
    }
    if (!inSingle && !inDouble && !touched && ch === '#') break;
    cur += ch;
    touched = true;
  }
  if (touched) tokens.push(cur);
  return tokens;
}

function isOrcaExecutable(tok, varMap) {
  if (!tok) return false;
  let resolved = tok;
  const varMatch = tok.match(/^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/);
  if (varMatch) {
    const vName = varMatch[1];
    if (vName === 'ORCA_CLI_COMMAND') return true;
    if (varMap.has(vName)) resolved = varMap.get(vName);
  }
  if (/^\$\{?ORCA_CLI_BIN_DIR\}?\/orca$/i.test(tok)) return true;
  const normalized = resolved.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  return ORCA_BIN_BASE_RE.test(base);
}

/**
 * Strip leading shell wrappers (`env`, `command`, `exec`, `nohup`, `time`, `nice`,
 * `timeout`, `stdbuf`, `sudo`, `doas`, `xargs`, `caffeinate`, `arch`) and extract any
 * nested `env -S` / `--split-string=` commands for recursive verification.
 *
 * Security invariant: NEVER honor inline `HARNESS_ALLOW_ORCA_CHAT=1` from the untrusted
 * command string — only host `process.env.HARNESS_ALLOW_ORCA_CHAT === '1'` can opt out.
 */
function unwrapLeadingWrappers(words) {
  let idx = 0;
  let hadXargs = false;
  const splitStringPayloads = [];

  const consumeEnvAssignments = () => {
    while (idx < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[idx])) {
      idx++;
    }
  };

  let progressed = true;
  while (progressed && idx < words.length) {
    progressed = false;
    consumeEnvAssignments();
    if (idx >= words.length) break;

    const headBase = path.posix.basename(words[idx].replace(/\\/g, '/')).toLowerCase();

    if (headBase === 'env') {
      idx++;
      progressed = true;
      while (idx < words.length) {
        const t = words[idx];
        if (t === '--') { idx++; break; }
        if (t === '-S' || t === '--split-string') {
          if (idx + 1 < words.length) {
            splitStringPayloads.push(words[idx + 1]);
            idx += 2;
          } else {
            idx++;
          }
          continue;
        }
        if (t.startsWith('--split-string=')) {
          splitStringPayloads.push(t.slice('--split-string='.length));
          idx++;
          continue;
        }
        if (/^-[a-zA-Z]*S/.test(t) && t.length > 2) {
          const sPos = t.indexOf('S');
          const rest = t.slice(sPos + 1);
          if (rest) {
            splitStringPayloads.push(rest);
            idx++;
          } else if (idx + 1 < words.length) {
            splitStringPayloads.push(words[idx + 1]);
            idx += 2;
          } else {
            idx++;
          }
          continue;
        }
        if (t === '-u' || t === '--unset' || t === '-C' || t === '--chdir') {
          idx += 2;
          continue;
        }
        if (t.startsWith('-')) { idx++; continue; }
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
          idx++;
          continue;
        }
        break;
      }
      continue;
    }

    if (headBase === 'command') {
      if (words[idx + 1] === '-v' || words[idx + 1] === '-V') {
        return { words: [], splitStringPayloads, hadXargs };
      }
      idx++;
      while (idx < words.length && words[idx] === '-p') idx++;
      progressed = true;
      continue;
    }

    if (headBase === 'exec') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-') && words[idx] !== '--') {
        if (words[idx] === '-a') { idx += 2; continue; }
        idx++;
      }
      if (words[idx] === '--') idx++;
      progressed = true;
      continue;
    }

    if (headBase === 'builtin' || headBase === 'nohup' || headBase === 'time') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-') && words[idx] !== '--') idx++;
      if (words[idx] === '--') idx++;
      progressed = true;
      continue;
    }

    if (headBase === 'nice') {
      idx++;
      if (words[idx] === '-n' && idx + 1 < words.length) idx += 2;
      else if (/^-(?:n)?\d+$/.test(words[idx] || '')) idx++;
      progressed = true;
      continue;
    }

    if (headBase === 'timeout') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-')) {
        if (words[idx] === '-k' || words[idx] === '-s' || words[idx] === '--kill-after' || words[idx] === '--signal') idx += 2;
        else idx++;
      }
      if (idx < words.length) idx++;
      progressed = true;
      continue;
    }

    if (headBase === 'stdbuf') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-')) {
        if (/^-[ioe]$/.test(words[idx])) idx += 2;
        else idx++;
      }
      progressed = true;
      continue;
    }

    if (headBase === 'sudo' || headBase === 'doas') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-')) {
        if (/^-[ugCp]$/.test(words[idx])) idx += 2;
        else if (words[idx] === '--') { idx++; break; }
        else idx++;
      }
      progressed = true;
      continue;
    }

    if (headBase === 'xargs') {
      hadXargs = true;
      idx++;
      while (idx < words.length && words[idx].startsWith('-')) {
        if (/^-[nPLIsEdJ]$/.test(words[idx])) idx += 2;
        else if (words[idx] === '--') { idx++; break; }
        else idx++;
      }
      progressed = true;
      continue;
    }

    if (headBase === 'caffeinate') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-') && words[idx] !== '--') {
        if (words[idx] === '-t' || words[idx] === '-w') idx += 2;
        else idx++;
      }
      if (words[idx] === '--') idx++;
      progressed = true;
      continue;
    }

    if (headBase === 'arch') {
      idx++;
      while (idx < words.length && words[idx].startsWith('-') && words[idx] !== '--') {
        if (words[idx] === '-d' || words[idx] === '-e') idx += 2;
        else idx++;
      }
      if (words[idx] === '--') idx++;
      progressed = true;
    }
  }

  return { words: words.slice(idx), splitStringPayloads, hadXargs };
}

function validateOrcaSubcommand(words) {
  const subcmds = [];
  let i = 1;
  while (i < words.length && subcmds.length < 2) {
    const t = words[i];
    if (t === '--') break;
    if (t === '-h' || t === '--help') return null;
    if (GLOBAL_VALUE_FLAGS.has(t)) { i += 2; continue; }
    if ([...GLOBAL_VALUE_FLAGS].some((f) => t.startsWith(`${f}=`))) { i++; continue; }
    if (GLOBAL_BOOL_FLAGS.has(t)) { i++; continue; }
    if (t.startsWith('-')) { i++; continue; }
    subcmds.push(t.toLowerCase());
    i++;
  }

  if (subcmds.length < 2) return null;
  const [sub1, sub2] = subcmds;
  const isAgentLaunch = (sub1 === 'agent' && sub2 === 'launch');
  const isWorktreeCreate = (sub1 === 'worktree' && sub2 === 'create');
  if (!isAgentLaunch && !isWorktreeCreate) return null;

  let hasHelp = false;
  let hasAgentFlag = false;
  const surfaces = [];

  for (; i < words.length; i++) {
    const t = words[i];
    if (t === '--') break;
    if (t === '-h' || t === '--help') {
      hasHelp = true;
      continue;
    }
    if (t === '--surface') {
      const val = (i + 1 < words.length) ? words[++i] : '';
      surfaces.push(String(val).trim().toLowerCase());
      continue;
    }
    if (t.startsWith('--surface=')) {
      surfaces.push(t.slice('--surface='.length).trim().toLowerCase());
      continue;
    }
    if (t === '--agent') {
      hasAgentFlag = true;
      if (i + 1 < words.length) i++;
      continue;
    }
    if (t.startsWith('--agent=')) {
      hasAgentFlag = true;
      continue;
    }
    if (LAUNCH_VALUE_FLAGS.has(t)) {
      if (i + 1 < words.length) i++;
      continue;
    }
  }

  if (hasHelp) return null;

  if (surfaces.some((s) => s === 'chat')) {
    return 'Orca TUI Law: "--surface chat" is forbidden. Launch Orca agents strictly in Orca TUI with "--surface terminal" (or set HARNESS_ALLOW_ORCA_CHAT=1 in host env only when explicitly requested by the user).';
  }
  if (surfaces.some((s) => s !== 'terminal')) {
    return `Orca TUI Law: invalid --surface value "${surfaces.find((s) => s !== 'terminal') || '(empty)'}"; must be "--surface terminal".`;
  }

  if (isAgentLaunch && surfaces.length === 0) {
    return 'Orca TUI Law: "orca agent launch" MUST explicitly include "--surface terminal" so agents run in Orca TUI instead of defaulting to Chat.';
  }

  if (isWorktreeCreate && hasAgentFlag && surfaces.length === 0) {
    return 'Orca TUI Law: "orca worktree create --agent <id>" MUST explicitly include "--surface terminal" so worktree agents run in Orca TUI instead of defaulting to Chat.';
  }

  return null;
}

/**
 * Strictly linear-time O(N) scanner for inline script code (node -e, python3 -c, MCP ctx_execute)
 * spawning Orca agent launch / worktree create --agent without `--surface terminal`.
 * Zero chained `[\s\S]*` quantifiers -> immune to ReDoS.
 */
function checkInlineCodeForOrcaBypass(code) {
  if (!code || typeof code !== 'string') return null;
  if (code.length > MAX_CMD_LENGTH) {
    if (/\borca\b/i.test(code)) {
      return 'Orca TUI Law: oversized inline script referencing orca exceeded safety scan cap (fail-closed).';
    }
    return null;
  }

  // Collapse trivial string literal concatenation (`'or' + 'ca'`) and empty template interpolations (`or${''}ca`)
  const deconcat = code
    .replace(/\$\{\s*(['"`])\1\s*\}/g, '')
    .replace(/(['"])\s*\+\s*\1/g, '');
  const hasExecApi = /\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|fork|subprocess|Popen|os\.system|os\.popen|Bun\.spawn|Deno\.Command|system|backtick|child_process)\b/i.test(deconcat);
  if (!hasExecApi) return null;

  const hasOrca = /\borca(?:-(?:dev|ide))?\b/i.test(deconcat);
  if (!hasOrca) return null;

  const isAgentLaunch = /\bagent\b/i.test(deconcat) && /\blaunch\b/i.test(deconcat);
  const isWorktreeAgent = /\bworktree\b/i.test(deconcat) && /\bcreate\b/i.test(deconcat) && /--agent\b/i.test(deconcat);
  if (!isAgentLaunch && !isWorktreeAgent) return null;

  // Linear-time surface checks (zero backtracking)
  const hasChatSurface = /--surface[='"\s,]{1,8}chat\b/i.test(deconcat);
  const hasTerminalSurface = /--surface[='"\s,]{1,8}terminal\b/i.test(deconcat);
  if (hasChatSurface || !hasTerminalSurface) {
    return 'Orca TUI Law: inline interpreter script invoking Orca agent launch must pass "--surface terminal" (never chat).';
  }
  return null;
}

function checkOrcaTuiCommand(rawCmd, opts = {}, depth = 0) {
  if (!rawCmd || typeof rawCmd !== 'string') return null;
  if (process.env.HARNESS_ALLOW_ORCA_CHAT === '1' || opts.allowOrcaChat === true) return null;
  if (depth > MAX_RECURSION_DEPTH) {
    return 'Orca TUI Law: nested shell recursion limit exceeded while verifying Orca command (fail-closed).';
  }
  if (rawCmd.length > MAX_CMD_LENGTH) {
    if (/\borca\b/i.test(rawCmd)) {
      return 'Orca TUI Law: oversized command referencing orca exceeded safety scan cap (fail-closed).';
    }
    return null;
  }

  const decoded = foldLineContinuations(decodeQuotedString(rawCmd.trim()));
  if (!decoded) return null;

  const compactAlpha = decoded.replace(/["'\\+\s]/g, '');
  if (!/orca|\$/i.test(compactAlpha)) return null;

  // 1. Inspect nested $(...) and `...` command substitutions recursively
  for (const sub of extractCommandSubstitutions(decoded)) {
    const hit = checkOrcaTuiCommand(sub, opts, depth + 1);
    if (hit) return hit;
  }

  // 2. Inspect heredoc bodies piped/redirected into shells (`sh << 'EOF'\n...\nEOF`)
  const heredocRe = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n([\s\S]*?)\n[ \t]*\2(?=\s|$)/g;
  let hm;
  while ((hm = heredocRe.exec(decoded)) !== null) {
    const headerBefore = decoded.slice(0, hm.index).split(/[;&|\n]/).pop() || '';
    if (/\b(?:(?:ba|z|da|k|mk)?sh|eval)\b/i.test(headerBefore)) {
      const hit = checkOrcaTuiCommand(hm[3], opts, depth + 1);
      if (hit) return hit;
    }
  }

  const sessionVars = new Map(opts.inheritedVars || []);
  const segs = splitTopLevelSegments(decoded);
  let prevPipeCore = null;

  for (const segObj of segs) {
    const words = tokenizeShellWords(segObj.text);
    const isPipedNext = segObj.sepAfter === '|' || segObj.sepAfter === '|&';
    if (words.length === 0) {
      prevPipeCore = null;
      continue;
    }

    // Track standalone variable assignments (`B=orca`) without honoring HARNESS_ALLOW_ORCA_CHAT
    if (words[0] === 'export') {
      for (const w of words.slice(1)) {
        const eq = w.indexOf('=');
        if (eq > 0) sessionVars.set(w.slice(0, eq), w.slice(eq + 1));
      }
      prevPipeCore = null;
      continue;
    }
    if (words[0] === 'unset') {
      for (const w of words.slice(1)) sessionVars.delete(w);
      prevPipeCore = null;
      continue;
    }
    if (words.every((w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w))) {
      for (const w of words) {
        const eq = w.indexOf('=');
        sessionVars.set(w.slice(0, eq), w.slice(eq + 1));
      }
      prevPipeCore = null;
      continue;
    }

    const { words: core, splitStringPayloads, hadXargs } = unwrapLeadingWrappers(words);
    for (const sp of splitStringPayloads) {
      const hit = checkOrcaTuiCommand(sp, { ...opts, inheritedVars: sessionVars }, depth + 1);
      if (hit) return hit;
    }
    if (core.length === 0) {
      prevPipeCore = null;
      continue;
    }

    const headBase = path.posix.basename(core[0].replace(/\\/g, '/')).toLowerCase();

    // Helper: inspect piped arguments (handles both `echo "cmd" | ...` and `printf "%s\n" "cmd" | ...`)
    const checkPipedInputs = (pipeCore) => {
      if (!pipeCore || pipeCore.length < 2) return null;
      const pipeHead = path.posix.basename(pipeCore[0].replace(/\\/g, '/')).toLowerCase();
      const rawArgs = pipeCore.slice(1).filter((a) => !a.startsWith('-'));
      const argCandidates = [];
      if (pipeHead === 'printf' && rawArgs.length >= 2) {
        // Scan each printf data arg individually (skipping format specifier at index 0)
        for (const a of rawArgs.slice(1)) argCandidates.push(a);
        argCandidates.push(rawArgs.slice(1).join(' '));
      } else {
        for (const a of rawArgs) argCandidates.push(a);
        if (rawArgs.length > 1) argCandidates.push(rawArgs.join(' '));
      }
      for (const cand of argCandidates) {
        if (!cand) continue;
        const h = checkOrcaTuiCommand(cand, { ...opts, inheritedVars: sessionVars }, depth + 1);
        if (h) return h;
      }
      return null;
    };

    // Piped xargs into shell/command: `echo "orca agent launch" | xargs -I{} sh -c "{}"`
    if (hadXargs && prevPipeCore) {
      const pipeHit = checkPipedInputs(prevPipeCore);
      if (pipeHit) return pipeHit;
    }

    // Unwrap `sh -c "..."`, `bash -lc -- '...'`, `bash <<< "..."`, `zsh -euo pipefail -c "..."`, and `echo/printf "..." | bash`
    if (SHELL_BIN_BASE_RE.test(headBase)) {
      // Check here-string `<<< <payload>` (`bash <<< "orca agent launch"`)
      for (let i = 1; i < core.length; i++) {
        if (core[i] === '<<<' && core[i + 1]) {
          const hit = checkOrcaTuiCommand(core[i + 1], { ...opts, inheritedVars: sessionVars }, depth + 1);
          if (hit) return hit;
        } else if (core[i].startsWith('<<<') && core[i].length > 3) {
          const hit = checkOrcaTuiCommand(core[i].slice(3), { ...opts, inheritedVars: sessionVars }, depth + 1);
          if (hit) return hit;
        }
      }

      let scriptIdx = -1;
      for (let i = 1; i < core.length; i++) {
        const f = core[i];
        if (f === '--') break;
        if (f === '-o' || f === '+o') { i++; continue; }
        if (f.startsWith('-') && !f.startsWith('--') && f.slice(1).includes('c')) {
          scriptIdx = i + 1;
          // Skip optional `--` option terminator after `-c` (`bash -c -- "cmd"`)
          if (core[scriptIdx] === '--') scriptIdx++;
          break;
        }
      }
      if (scriptIdx > 0 && scriptIdx < core.length) {
        const hit = checkOrcaTuiCommand(core[scriptIdx], { ...opts, inheritedVars: sessionVars }, depth + 1);
        if (hit) return hit;
      } else if (prevPipeCore) {
        const pipeHit = checkPipedInputs(prevPipeCore);
        if (pipeHit) return pipeHit;
      }
      prevPipeCore = isPipedNext ? core : null;
      continue;
    }

    // Unwrap `eval ...`
    if (headBase === 'eval' && core.length > 1) {
      const hit = checkOrcaTuiCommand(core.slice(1).join(' '), { ...opts, inheritedVars: sessionVars }, depth + 1);
      if (hit) return hit;
      prevPipeCore = isPipedNext ? core : null;
      continue;
    }

    // Guard inline interpreter one-liners (`node -e`, `python3 -c`) using strictly linear-time O(N) checks
    if (INLINE_INTERP_RE.test(headBase)) {
      for (let i = 1; i < core.length; i++) {
        if ((core[i] === '-e' || core[i] === '--eval' || core[i] === '-p' || core[i] === '-c') && core[i + 1]) {
          const hit = checkInlineCodeForOrcaBypass(core[i + 1]);
          if (hit) return hit;
        }
      }
      prevPipeCore = isPipedNext ? core : null;
      continue;
    }

    // Direct Orca CLI invocation (or `$VAR agent launch` / `$VAR worktree create` variable indirection)
    const looksLikeVarIndirection =
      /^\$/.test(core[0]) &&
      ((core[1] === 'agent' && core[2] === 'launch') || (core[1] === 'worktree' && core[2] === 'create'));

    if (isOrcaExecutable(core[0], sessionVars) || looksLikeVarIndirection) {
      const reason = validateOrcaSubcommand(core);
      if (reason) return reason;
    }

    prevPipeCore = isPipedNext ? core : null;
  }

  return null;
}

function evaluateOrcaTuiToolCall(payload, opts = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { allow: false, reason: 'Invalid non-object hook payload (fail-closed)' };
  }
  if (process.env.HARNESS_ALLOW_ORCA_CHAT === '1' || opts.allowOrcaChat === true) {
    return { allow: true };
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
      input = parsed && typeof parsed === 'object' ? parsed : { command: input };
    } catch {
      input = { command: input };
    }
  }
  if (!input || typeof input !== 'object') input = {};

  const isShellLike = !toolName || /(bash|shell|command|terminal|exec|powershell|ctx_)/.test(toolName);
  if (!isShellLike) return { allow: true };

  const candidates = [];
  for (const key of ['CommandLine', 'command', 'cmd', 'script']) {
    const val = input[key];
    if (typeof val === 'string' && val) {
      candidates.push(val);
    } else if (Array.isArray(val) && val.length > 0) {
      const strs = val.map(String);
      const base0 = path.posix.basename(strs[0].replace(/\\/g, '/')).toLowerCase();
      if (SHELL_BIN_BASE_RE.test(base0)) {
        for (let i = 1; i < strs.length; i++) {
          if (strs[i].startsWith('-') && !strs[i].startsWith('--') && strs[i].slice(1).includes('c')) {
            let sIdx = i + 1;
            if (strs[sIdx] === '--') sIdx++;
            if (strs[sIdx]) candidates.push(strs[sIdx]);
          }
        }
      }
      candidates.push(strs.map((s) => (/\s/.test(s) ? JSON.stringify(s) : s)).join(' '));
    }
  }

  // Cover MCP `ctx_execute` across BOTH shell and non-shell languages (`python`, `javascript`, `typescript`, etc.)
  if (typeof input.code === 'string' && input.code) {
    const lang = String(input.language || '').toLowerCase();
    if (!lang || /^(?:sh|bash|zsh|shell)$/.test(lang)) {
      candidates.push(input.code);
    } else {
      const codeHit = checkInlineCodeForOrcaBypass(input.code);
      if (codeHit) return { allow: false, reason: codeHit };
    }
  }
  if (Array.isArray(input.commands)) {
    for (const entry of input.commands) {
      if (typeof entry === 'string') candidates.push(entry);
      else if (entry && typeof entry.command === 'string') candidates.push(entry.command);
    }
  }

  for (const cmdStr of candidates) {
    const reason = checkOrcaTuiCommand(cmdStr, opts);
    if (reason) return { allow: false, reason };
  }

  return { allow: true };
}

module.exports = {
  tokenizeShellWords,
  checkInlineCodeForOrcaBypass,
  checkOrcaTuiCommand,
  evaluateOrcaTuiToolCall,
};
