#!/usr/bin/env node
'use strict';

const { evaluateToolCall } = require('./lib/security.cjs');

function readStdin() {
  try {
    const chunks = [];
    const buf = Buffer.alloc(4096);
    let n;
    const fd = 0;
    while (true) {
      try {
        n = require('node:fs').readSync(fd, buf, 0, buf.length, null);
        if (n <= 0) break;
        chunks.push(Buffer.from(buf.subarray(0, n)));
      } catch (e) {
        if (e.code === 'EAGAIN') continue;
        break;
      }
    }
    return Buffer.concat(chunks).toString('utf8').trim();
  } catch {
    return '';
  }
}

function main() {
  const raw = readStdin();
  if (!raw) process.exit(0);

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  const verdict = evaluateToolCall(payload);
  if (!verdict.allow) {
    process.stderr.write(`[HarnessKit Security Guard] BLOCKED: ${verdict.reason}\n`);
    process.exit(2);
  }
  process.exit(0);
}

main();
