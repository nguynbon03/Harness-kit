'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const HEX64_RE = /^[0-9a-f]{64}$/i;
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

const PREFIX_RE = String.raw`(?:(?:[A-Za-z_]\w*=\S*|timeout\s+\S+|rtk|npx|bunx|pnpm\s+(?:exec|dlx)|uv\s+run|poetry\s+run|python3?\s+-m)\s+)*`;
const TOOL_RE = String.raw`(?:node\s+--test|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|build|verify|typecheck|check)(?::[\w:-]+)?|pytest|vitest|jest|tsc|cargo\s+(?:test|check|build|clippy)|go\s+(?:test|vet|build)|make\s+(?:test|check|lint)|harness\s+(?:doctor|verify|gate(?:\s+(?:--json|--deep))*\s+(?!-|(?:mmo|progress|growth|data|fe)\b)[a-zA-Z0-9_-]+|progress\s+check))`;
const VERIFY_SEG_RE = new RegExp(`^\\s*${PREFIX_RE}${TOOL_RE}\\b`, 'i');
const NON_EXEC_SHORT_FLAG_RE = /(?:^|\s)(?:-h|-V)(?=\s|$)/;
const NON_EXEC_LONG_FLAG_RE = /(?:^|\s)(?:--help|--version|--list|--collect-only|--dry-run)(?=\s|$)/i;
const TSC_SHORT_VERSION_RE = /\btsc\b[^\n]*\s-v(?=\s|$)/;

function isValidVerifySegment(seg) {
  if (!VERIFY_SEG_RE.test(seg)) return false;
  if (/^\s*!/.test(seg)) return false;
  if (NON_EXEC_SHORT_FLAG_RE.test(seg) || NON_EXEC_LONG_FLAG_RE.test(seg) || TSC_SHORT_VERSION_RE.test(seg)) {
    return false;
  }
  return true;
}

function sleepMs(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

function maskQuoted(str) {
  return String(str || '').replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, '""');
}

function splitCommandSegments(cmd) {
  return maskQuoted(String(cmd || '').trim()).split(/(\|\||&&|;|\n|\||(?<![<>&|0-9])&(?![>&]))/);
}

function isVerificationCommand(cmd) {
  if (typeof cmd !== 'string' || !cmd.trim()) return false;
  return splitCommandSegments(cmd).some((seg, idx) => idx % 2 === 0 && isValidVerifySegment(seg));
}

function isExitAuthoritative(cmd) {
  if (typeof cmd !== 'string' || !cmd.trim()) return false;
  const parts = splitCommandSegments(cmd);
  let lastVerifyIdx = -1;
  for (let i = 0; i < parts.length; i += 2) {
    if (isValidVerifySegment(parts[i])) lastVerifyIdx = i;
  }
  if (lastVerifyIdx < 0) return false;

  // Reject any preceding || or background & that could short-circuit/skip the verification command
  for (let i = 1; i < lastVerifyIdx; i += 2) {
    if (parts[i] === '||' || parts[i] === '&') return false;
  }

  // Track pipefail state strictly across segments preceding lastVerifyIdx (honoring set +o pipefail)
  let hasPipefail = false;
  for (let i = 0; i < lastVerifyIdx; i += 2) {
    const seg = parts[i].trim();
    if (/^set\s+(?:-[a-zA-Z]*o\s+pipefail|-[a-zA-Z]*e[a-zA-Z]*\s+.*pipefail)/i.test(seg) || /^set\s+-o\s+pipefail\b/i.test(seg)) {
      hasPipefail = true;
    } else if (/^set\s+\+o\s+pipefail\b/i.test(seg)) {
      hasPipefail = false;
    }
  }

  const trailingSeps = [];
  for (let i = lastVerifyIdx + 1; i < parts.length; i += 2) {
    trailingSeps.push(parts[i]);
  }
  return trailingSeps.every((sep) => sep === '&&' || (sep === '|' && hasPipefail));
}

function resolveStateDir(opts = {}) {
  return opts.stateDir || process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
}

function assertNotSymlink(p) {
  try {
    if (fs.lstatSync(p).isSymbolicLink()) {
      throw new Error(`Refusing symlink at ${p}`);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}

function ensureStateDir(dir) {
  assertNotSymlink(dir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  try {
    if (!fs.lstatSync(dir).isSymbolicLink()) fs.chmodSync(dir, 0o700);
  } catch {}
}

function readValidHmacKey(keyPath) {
  for (let attempt = 0; attempt < 6; attempt++) {
    assertNotSymlink(keyPath);
    try {
      const key = fs.readFileSync(keyPath, 'utf8').trim();
      if (HEX64_RE.test(key)) return key;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    sleepMs(20);
  }
  throw new Error(`Invalid or unreadable HMAC key at ${keyPath}`);
}

function getOrCreateHmacKey(keyPath) {
  ensureStateDir(path.dirname(keyPath));
  assertNotSymlink(keyPath);
  if (fs.existsSync(keyPath)) {
    return readValidHmacKey(keyPath);
  }

  const key = crypto.randomBytes(32).toString('hex');
  const tmpPath = `${keyPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmpPath, key + '\n', { flag: 'wx', mode: 0o600 });
    try { fs.chmodSync(tmpPath, 0o600); } catch {}
    try {
      fs.linkSync(tmpPath, keyPath);
      try { fs.chmodSync(keyPath, 0o600); } catch {}
      return key;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      return readValidHmacKey(keyPath);
    }
  } finally {
    try { fs.unlinkSync(tmpPath); } catch {}
  }
}

function signPayload(entry, key) {
  const canonicalObj = entry.v === 2
    ? {
        v: 2,
        ts: entry.ts,
        cwd: entry.cwd,
        command: entry.command,
        exitCode: entry.exitCode,
        toolUseId: entry.toolUseId || '',
        harness: entry.harness || '',
        ...(typeof entry.fullRepo === 'boolean' ? { fullRepo: entry.fullRepo } : {}),
      }
    : {
        ts: entry.ts,
        cwd: entry.cwd,
        command: entry.command,
        exitCode: entry.exitCode,
      };
  return crypto.createHmac('sha256', key).update(JSON.stringify(canonicalObj)).digest('hex');
}

function recordReceipt({ cwd, command, exitCode, toolUseId = '', harness = '', ts = '', fullRepo }, opts = {}) {
  const stateDir = resolveStateDir(opts);
  const receiptsPath = opts.receiptsPath || path.join(stateDir, 'receipts.jsonl');
  const keyPath = opts.keyPath || path.join(stateDir, '.hmac-key');
  const key = getOrCreateHmacKey(keyPath);
  const parsedTs = typeof ts === 'number' && Number.isFinite(ts)
    ? new Date(ts).toISOString()
    : (typeof ts === 'string' && ts && Number.isFinite(Date.parse(ts)) ? new Date(Date.parse(ts)).toISOString() : new Date().toISOString());
  const entry = {
    v: 2,
    ts: parsedTs,
    cwd: cwd || process.cwd(),
    command: String(command || '').slice(0, 300),
    exitCode: Number(exitCode),
    toolUseId: String(toolUseId || ''),
    harness: String(harness || ''),
    ...(typeof fullRepo === 'boolean' ? { fullRepo } : {}),
  };
  entry.hmac = signPayload(entry, key);
  ensureStateDir(path.dirname(receiptsPath));
  assertNotSymlink(receiptsPath);
  fs.appendFileSync(receiptsPath, JSON.stringify(entry) + '\n', { mode: 0o600 });
  try { fs.chmodSync(receiptsPath, 0o600); } catch {}
  return entry;
}

function verifyReceipt(entry, opts = {}) {
  if (!entry || typeof entry !== 'object' || !HEX64_RE.test(String(entry.hmac || ''))) return false;
  const stateDir = resolveStateDir(opts);
  const keyPath = opts.keyPath || path.join(stateDir, '.hmac-key');
  if (!fs.existsSync(keyPath)) return false;
  let key;
  try {
    key = readValidHmacKey(keyPath);
  } catch {
    return false;
  }
  const expected = signPayload(entry, key);
  const a = Buffer.from(String(entry.hmac), 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readRecentReceipts(opts = {}) {
  const stateDir = resolveStateDir(opts);
  const receiptsPath = opts.receiptsPath || path.join(stateDir, 'receipts.jsonl');
  const limit = Math.max(1, Math.min(500, Number(opts.limit) || 100));
  if (!fs.existsSync(receiptsPath)) return [];
  try {
    assertNotSymlink(receiptsPath);
    const lines = fs.readFileSync(receiptsPath, 'utf8').split(/\r?\n/).filter(Boolean);
    const slice = lines.slice(-limit);
    const out = [];
    for (const line of slice) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object') out.push(parsed);
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

module.exports = {
  VERIFY_SEG_RE,
  isValidVerifySegment,
  isVerificationCommand,
  isExitAuthoritative,
  recordReceipt,
  verifyReceipt,
  readRecentReceipts,
};
