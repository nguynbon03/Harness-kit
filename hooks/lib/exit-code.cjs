'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { resolveStateDir } = require('../../scripts/pack-manager.cjs');
const {
  withMemoryLock,
  writeFileAtomic,
  recordCommandOutcome,
  sanitizeAndRedact,
} = require('../../scripts/memory-engine.cjs');
const { recordReceipt } = require('./receipts.cjs');
const { evaluateVerifyScope, recordVerifyOutcomeUnlocked } = require('./turn-state.cjs');

const SHELL_TOOL_RE = /^(?:run_command|bash|shell|shell_command|exec_command|local_shell|powershell)$/i;
const EXIT_LINE_RE = /(?:^|\n)\s*(?:Exit code:?|Process exited with code|Command exited with code)\s+(-?\d+)/i;
const PENDING_RECEIPT_TTL_MS = 30 * 60 * 1000;
const MAX_PENDING_RECEIPTS = 50;
const MAX_SEEN_KEYS = 200;

function decodeQuotedString(v) {
  if (typeof v === 'string' && v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      const parsed = JSON.parse(v);
      if (typeof parsed === 'string') return parsed;
    } catch {}
  }
  return v;
}

function extractCall(payload, target = '') {
  const p = payload && typeof payload === 'object' ? payload : {};
  const tc = (target !== 'claude' && target !== 'codex' && p.toolCall && typeof p.toolCall === 'object') ? p.toolCall : null;
  let args = tc ? (tc.args ?? tc.arguments ?? tc.input) : (p.tool_input ?? p.toolInput ?? p.input);
  if (typeof args === 'string') {
    try {
      const parsed = JSON.parse(args);
      args = parsed && typeof parsed === 'object' ? parsed : { command: args };
    } catch {
      args = { command: args };
    }
  }
  if (!args || typeof args !== 'object') args = {};
  const rawCmd = decodeQuotedString(args.CommandLine ?? args.command ?? args.cmd);
  const command = Array.isArray(rawCmd)
    ? rawCmd.map((x) => String(x)).join(' ')
    : (typeof rawCmd === 'string' ? rawCmd : '');
  const toolName = String((tc && (tc.name || tc.toolName)) || p.tool_name || p.toolName || p.tool || '');
  const toolUseId = String((tc && tc.id) || p.tool_use_id || p.toolUseId || '');
  return {
    agy: Boolean(tc),
    toolName,
    toolUseId,
    args,
    command,
  };
}

function extractErrorHint(text) {
  if (typeof text !== 'string' || !text.trim()) return '';
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:Created At:|Completed At:|Command exited with code|Command output:)/i.test(l));
  if (lines.length === 0) return '';
  const errLine = lines.find((l) => /(?:error|fail|assert|exception|cannot|not found|syntaxerror|typeerror)/i.test(l));
  return sanitizeAndRedact(errLine || lines[lines.length - 1], 180);
}

/**
 * Returns { exitCode: number, errorHint?: string } | { pending: true } | null.
 * null means unknown / non-authoritative -> NEVER record a receipt.
 * Failure events (payload.error) NEVER return exitCode 0.
 */
function inferExit(payload, call, target = '') {
  if (!call || !SHELL_TOOL_RE.test(call.toolName)) return null;
  const p = payload && typeof payload === 'object' ? payload : {};

  if (call.agy) {
    if (call.args.IsDaemon === true || call.args.IsDaemon === 'true') return null;
    if (typeof p.error === 'string' && p.error.trim()) {
      const m = p.error.match(/^\s*exit\s+(?:status|code):?\s*(-?\d+)\b/i);
      const code = m ? Number(m[1]) : NaN;
      return Number.isInteger(code) && code !== 0
        ? { exitCode: code, errorHint: extractErrorHint(p.error) }
        : null;
    }
    return { pending: true };
  }

  // Claude Code PostToolUseFailure: anchored first-line check, NEVER return exit 0
  if (typeof p.error === 'string' && p.error.trim()) {
    if (p.is_interrupt) return null;
    const m = p.error.match(/^Exit code:?\s*(-?\d+)\b/);
    const code = m ? Number(m[1]) : NaN;
    return Number.isInteger(code) && code !== 0
      ? { exitCode: code, errorHint: extractErrorHint(p.error) }
      : null;
  }

  const r = p.tool_response ?? p.toolResponse ?? p.output;
  if (r && typeof r === 'object') {
    for (const k of ['exit_code', 'exitCode']) {
      if (Number.isInteger(r[k])) {
        const hint = r[k] !== 0 ? extractErrorHint(r.stderr || r.stdout || '') : '';
        return { exitCode: r[k], errorHint: hint };
      }
    }
    for (const k of ['exit_code', 'exitCode']) {
      if (Number.isInteger(p[k])) return { exitCode: p[k] };
    }
    if (
      target === 'claude' &&
      /^bash$/i.test(call.toolName) &&
      typeof r.stdout === 'string' &&
      r.interrupted === false &&
      !r.backgroundTaskId &&
      !r.returnCodeInterpretation &&
      !call.args.run_in_background
    ) {
      return { exitCode: 0 };
    }
    return null;
  }

  for (const k of ['exit_code', 'exitCode']) {
    if (Number.isInteger(p[k])) return { exitCode: p[k] };
  }

  if (typeof r === 'string') {
    // Only inspect header before Codex `Output:` body; ignore still-running sessions
    const header = r.split(/\r?\nOutput:\r?\n/)[0];
    if (/Process running with session ID/i.test(header)) return null;
    const m = header.match(EXIT_LINE_RE);
    if (m) {
      const code = Number(m[1]);
      return { exitCode: code, errorHint: code !== 0 ? extractErrorHint(r) : '' };
    }
  }
  return null;
}

function isAllowedTranscriptPath(realPath, opts = {}) {
  if (!realPath || !realPath.endsWith('.jsonl')) return false;
  const roots = [os.homedir()];
  try {
    const realHome = fs.realpathSync(os.homedir());
    if (realHome !== os.homedir()) roots.push(realHome);
  } catch {}
  if (Array.isArray(opts.allowedTranscriptRoots)) {
    for (const r of opts.allowedTranscriptRoots) {
      if (typeof r === 'string' && r) {
        try { roots.push(fs.realpathSync(r)); } catch { roots.push(path.resolve(r)); }
      }
    }
  }
  if (process.env.NODE_ENV === 'test' && process.env.HARNESS_TEST_TRANSCRIPT_ROOT) {
    const envRoot = process.env.HARNESS_TEST_TRANSCRIPT_ROOT;
    try { roots.push(fs.realpathSync(envRoot)); } catch { roots.push(path.resolve(envRoot)); }
  }
  return roots.some((root) => {
    const normRoot = root.endsWith(path.sep) ? root : root + path.sep;
    return realPath.startsWith(normRoot);
  });
}

function readAgyStep(transcriptPath, stepIdx, opts = {}) {
  try {
    if (typeof transcriptPath !== 'string' || !transcriptPath || !Number.isInteger(stepIdx)) return null;
    const real = fs.realpathSync(transcriptPath);
    if (!isAllowedTranscriptPath(real, opts)) return null;

    const { size } = fs.statSync(real);
    if (size === 0) return null;
    const len = Math.min(size, 4 << 20);
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(real, 'r');
    try {
      fs.readSync(fd, buf, 0, len, size - len);
    } finally {
      fs.closeSync(fd);
    }

    const lines = buf.toString('utf8').split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      let d;
      try { d = JSON.parse(line); } catch { continue; }
      if (Number(d.step_index) !== stepIdx) continue;
      if (d.status !== 'DONE') return { state: d.status || 'UNKNOWN' };
      if (d.exit_code !== undefined && d.exit_code !== null && Number.isInteger(Number(d.exit_code))) {
        const code = Number(d.exit_code);
        return { exitCode: code, errorHint: code !== 0 ? extractErrorHint(d.content) : '' };
      }
      if (typeof d.content === 'string') {
        const m = d.content.match(/(?:^|\n)Command exited with code (-?\d+)\.\s*$/);
        if (m) {
          const code = Number(m[1]);
          return { exitCode: code, errorHint: code !== 0 ? extractErrorHint(d.content) : '' };
        }
      }
      return { state: 'NO_EXIT' };
    }
  } catch {}
  return null;
}

function readPendingQueue(queuePath) {
  if (!fs.existsSync(queuePath)) return { pending: [], seen: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
    const pending = Array.isArray(parsed && parsed.pending) ? parsed.pending : [];
    const seen = Array.isArray(parsed && parsed.seen) ? parsed.seen.filter((x) => typeof x === 'string') : [];
    return { pending, seen };
  } catch {
    return { pending: [], seen: [] };
  }
}

function writePendingQueue(queuePath, state) {
  const bounded = {
    pending: state.pending.slice(-MAX_PENDING_RECEIPTS),
    seen: state.seen.slice(-MAX_SEEN_KEYS),
  };
  writeFileAtomic(queuePath, JSON.stringify(bounded, null, 2) + '\n', 0o600);
}

function makeReceiptKey(conversationId, toolUseId, stepIdx) {
  const conv = String(conversationId || 'local');
  if (toolUseId) return `${conv}:${toolUseId}`;
  if (Number.isInteger(stepIdx)) return `${conv}:step:${stepIdx}`;
  return '';
}

function claimReceiptKey(key, opts = {}) {
  if (!key) return true;
  const stateDir = resolveStateDir(opts);
  const queuePath = path.join(stateDir, 'pending-receipts.json');
  return withMemoryLock(stateDir, () => {
    const state = readPendingQueue(queuePath);
    if (state.seen.includes(key)) return false;
    state.seen.push(key);
    writePendingQueue(queuePath, state);
    return true;
  });
}

function enqueuePending(entry, opts = {}) {
  if (!entry || !entry.transcriptPath || !Number.isInteger(entry.stepIdx)) return false;
  const stateDir = resolveStateDir(opts);
  const queuePath = path.join(stateDir, 'pending-receipts.json');
  return withMemoryLock(stateDir, () => {
    const state = readPendingQueue(queuePath);
    if (entry.key && (state.seen.includes(entry.key) || state.pending.some((p) => p.key === entry.key))) {
      return false;
    }
    state.pending.push({
      key: entry.key || '',
      sessionId: entry.sessionId || '',
      cwd: entry.cwd || process.cwd(),
      command: String(entry.command || '').slice(0, 300),
      toolUseId: entry.toolUseId || '',
      harness: entry.harness || 'antigravity',
      transcriptPath: entry.transcriptPath,
      stepIdx: entry.stepIdx,
      ts: entry.ts || Date.now(),
    });
    writePendingQueue(queuePath, state);
    return true;
  });
}

function resolvePending(opts = {}) {
  const stateDir = resolveStateDir(opts);
  const queuePath = path.join(stateDir, 'pending-receipts.json');
  if (!fs.existsSync(queuePath)) return [];

  const ttlMs = typeof opts.ttlMs === 'number' ? opts.ttlMs : PENDING_RECEIPT_TTL_MS;
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const resolvedItems = [];

  withMemoryLock(stateDir, () => {
    const state = readPendingQueue(queuePath);
    if (state.pending.length === 0) return;

    const remaining = [];
    let mutated = false;

    for (const item of state.pending) {
      if (item.key && state.seen.includes(item.key)) {
        mutated = true;
        continue;
      }
      const step = readAgyStep(item.transcriptPath, item.stepIdx, opts);
      if (step && typeof step.exitCode === 'number' && Number.isFinite(step.exitCode)) {
        const eventMs = Number(item.ts) || Date.now();
        const scope = evaluateVerifyScope(item.cwd, item.command);
        // Record signed receipt & update turn-state atomically BEFORE popping from pending queue
        recordReceipt(
          {
            cwd: item.cwd,
            command: item.command,
            exitCode: step.exitCode,
            toolUseId: item.toolUseId,
            harness: item.harness,
            ts: eventMs,
            fullRepo: scope.fullRepo,
          },
          opts
        );
        recordVerifyOutcomeUnlocked(item.cwd, item.command, step.exitCode, {
          ...opts,
          sessionId: item.sessionId || '',
          eventTs: eventMs,
          clearsTurnState: scope.clearsTurnState,
        });
        if (item.key) state.seen.push(item.key);
        resolvedItems.push({ ...item, exitCode: step.exitCode, errorHint: step.errorHint || '' });
        mutated = true;
      } else {
        const ageMs = now - (Number(item.ts) || 0);
        if (ageMs > ttlMs) {
          mutated = true;
        } else {
          remaining.push(item);
        }
      }
    }

    if (mutated) {
      state.pending = remaining;
      writePendingQueue(queuePath, state);
    }
  });

  for (const r of resolvedItems) {
    recordCommandOutcome(
      { cwd: r.cwd, command: r.command, exitCode: r.exitCode, errorHint: r.errorHint },
      opts
    );
  }
  return resolvedItems;
}

module.exports = {
  SHELL_TOOL_RE,
  decodeQuotedString,
  extractCall,
  extractErrorHint,
  inferExit,
  readAgyStep,
  makeReceiptKey,
  claimReceiptKey,
  enqueuePending,
  resolvePending,
};
