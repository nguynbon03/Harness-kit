'use strict';

const fs = require('node:fs');
const tty = require('node:tty');

const SLEEP = new Int32Array(new SharedArrayBuffer(4));

/**
 * Reads all of stdin (fd 0) synchronously WITHOUT touching `process.stdin`,
 * because accessing `process.stdin.isTTY` puts fd 0 into O_NONBLOCK mode and
 * causes `fs.readFileSync(0)` to throw EAGAIN on >64 KB or late-arriving pipes.
 */
function readStdinSync({ maxBytes = 16 << 20, deadlineMs = 3500 } = {}) {
  try {
    if (tty.isatty(0)) return { ok: true, raw: '' };
  } catch {}

  const chunks = [];
  const buf = Buffer.allocUnsafe(1 << 16);
  let total = 0;
  const end = Date.now() + deadlineMs;

  for (;;) {
    let n;
    try {
      n = fs.readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      if (e && e.code === 'EAGAIN' && Date.now() < end) {
        Atomics.wait(SLEEP, 0, 0, 2);
        continue;
      }
      if (e && e.code === 'EOF') break;
      return { ok: false, raw: '', error: (e && e.code) || String(e) };
    }
    if (n === 0) break;
    total += n;
    if (total > maxBytes) {
      return { ok: false, raw: '', error: 'E2BIG' };
    }
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }

  return { ok: true, raw: Buffer.concat(chunks).toString('utf8').trim() };
}

module.exports = { readStdinSync };
