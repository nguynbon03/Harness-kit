'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const STATE_DIR = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
const KEY_PATH = path.join(STATE_DIR, '.hmac-key');
const RECEIPTS_PATH = path.join(STATE_DIR, 'receipts.jsonl');

const VERIFY_CMD_RE = /\b(node\s+--test|npm\s+(?:run\s+)?(?:test|lint|build|verify|typecheck)|pnpm\s+(?:test|lint|build)|yarn\s+(?:test|lint|build)|bun\s+test|pytest|vitest|jest|tsc\b|cargo\s+(?:test|check|build)|go\s+test|harness\s+(?:doctor|verify))\b/i;

function ensureStateDir(dir = STATE_DIR) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function getOrCreateHmacKey(keyPath = KEY_PATH) {
  ensureStateDir(path.dirname(keyPath));
  if (fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, 'utf8').trim();
  }
  const key = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(keyPath, key + '\n', { mode: 0o600 });
  return key;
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
  return typeof cmd === 'string' && VERIFY_CMD_RE.test(cmd);
}

function recordReceipt({ cwd, command, exitCode }, opts = {}) {
  const receiptsPath = opts.receiptsPath || RECEIPTS_PATH;
  const keyPath = opts.keyPath || KEY_PATH;
  const key = getOrCreateHmacKey(keyPath);
  const entry = {
    ts: new Date().toISOString(),
    cwd: cwd || process.cwd(),
    command: String(command || '').slice(0, 300),
    exitCode: Number(exitCode),
  };
  entry.hmac = signPayload(entry, key);
  ensureStateDir(path.dirname(receiptsPath));
  fs.appendFileSync(receiptsPath, JSON.stringify(entry) + '\n', { mode: 0o600 });
  return entry;
}

function verifyReceipt(entry, opts = {}) {
  if (!entry || typeof entry !== 'object' || !entry.hmac) return false;
  const keyPath = opts.keyPath || KEY_PATH;
  if (!fs.existsSync(keyPath)) return false;
  const key = fs.readFileSync(keyPath, 'utf8').trim();
  const expected = signPayload(entry, key);
  const a = Buffer.from(String(entry.hmac), 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  STATE_DIR,
  RECEIPTS_PATH,
  isVerificationCommand,
  recordReceipt,
  verifyReceipt,
};
