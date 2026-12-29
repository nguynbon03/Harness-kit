'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const VERIFY_CMD_RE = /(?:^|[;&|]\s*)(?:rtk\s+)?(?:node\s+--test|npm\s+(?:run\s+)?(?:test|lint|build|verify|typecheck)|pnpm\s+(?:test|lint|build)|yarn\s+(?:test|lint|build)|bun\s+test|pytest|vitest|jest|tsc\b|cargo\s+(?:test|check|build)|go\s+test|harness\s+(?:doctor|verify))\b/i;
const HEX64_RE = /^[0-9a-f]{64}$/i;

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
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  try { fs.chmodSync(dir, 0o700); } catch {}
}

function getOrCreateHmacKey(keyPath) {
  ensureStateDir(path.dirname(keyPath));
  assertNotSymlink(keyPath);
  const key = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(keyPath, key + '\n', { flag: 'wx', mode: 0o600 });
    return key;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    assertNotSymlink(keyPath);
    try { fs.chmodSync(keyPath, 0o600); } catch {}
    return fs.readFileSync(keyPath, 'utf8').trim();
  }
}

function signPayload(entry, key) {
  const canonical = JSON.stringify({
    ts: entry.ts,
    cwd: entry.cwd,
    command: entry.command,
    exitCode: entry.exitCode,
  });
  return crypto.createHmac('sha256', key).update(canonical).digest('hex');
}

function isVerificationCommand(cmd) {
  return typeof cmd === 'string' && VERIFY_CMD_RE.test(cmd.trim());
}

function recordReceipt({ cwd, command, exitCode }, opts = {}) {
  const stateDir = resolveStateDir(opts);
  const receiptsPath = opts.receiptsPath || path.join(stateDir, 'receipts.jsonl');
  const keyPath = opts.keyPath || path.join(stateDir, '.hmac-key');
  const key = getOrCreateHmacKey(keyPath);
  const entry = {
    ts: new Date().toISOString(),
    cwd: cwd || process.cwd(),
    command: String(command || '').slice(0, 300),
    exitCode: Number(exitCode),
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
  const key = fs.readFileSync(keyPath, 'utf8').trim();
  if (!key) return false;
  const expected = signPayload(entry, key);
  const a = Buffer.from(String(entry.hmac), 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  isVerificationCommand,
  recordReceipt,
  verifyReceipt,
};
