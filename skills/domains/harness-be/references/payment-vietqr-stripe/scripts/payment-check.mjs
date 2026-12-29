#!/usr/bin/env node
/**
 * payment-check.mjs — Deterministic Payment, Webhook Signature, Integer Money & Atomic Balance Gate
 * Enforces @anonystick & @OBRosewell Payment Invariants:
 *   - FAIL: `parseFloat` on money fields (`amount/price/balance/total`) or `FLOAT/DOUBLE` money columns.
 *   - FAIL: Non-atomic in-memory `(balance|credits|stock) -=` followed by `.save()` / `.update()`.
 *   - FAIL: Timing-unsafe webhook digest `===` comparison without `timingSafeEqual` / `hash_equals` / `compare_digest` / `constructEvent`.
 *   - WARN: Webhook handler missing idempotency (`idempotency` / `event_id` / `transaction_id`).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const hasSelfCheck = process.argv.includes('--self-check');
const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (hasSelfCheck) {
  console.log('payment-check: ready (Idempotency Key + Timing-Safe Signature + Integer Money + Atomic Balance)');
  process.exit(0);
}
if (!arg) {
  console.error('FAIL: Provide a payment source file/directory path or --self-check');
  process.exit(1);
}
if (!existsSync(resolve(arg))) {
  console.error(`FAIL: Target path does not exist: ${resolve(arg)}`);
  process.exit(1);
}

const root = resolve(arg);
const files = [];
const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'vendor', 'dist', 'build', '.next']);

function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(ts|js|cjs|mjs|py|php|go|rs|sql|prisma)$/.test(e.name)) files.push(full);
  }
}

if (statSync(root).isFile()) files.push(root);
else walk(root);

let fail = 0;
let warn = 0;
let scanned = 0;

for (const f of files) {
  if (f.endsWith('payment-check.mjs') || /\.(test|spec)\.|__tests__/.test(f)) continue;
  const txt = readFileSync(f, 'utf8');
  if (!txt.trim()) continue;
  scanned += 1;

  if (/\bparseFloat\s*\([^)]*(?:amount|price|balance|total|subtotal|fee|payout)/i.test(txt)) {
    console.error(`FAIL [float-currency-math]: parseFloat used on monetary value in ${f} — use integer minor units`);
    fail += 1;
  }
  if (
    (f.endsWith('.sql') && /(?:^|[\s,(])["'`]?(?:price|amount|balance|total|subtotal|fee|tax|discount|payout|credits?)["'`]?\s+(?:FLOAT\d*|DOUBLE(?:\s+PRECISION)?|REAL)\b/im.test(txt)) ||
    (f.endsWith('.prisma') && /^\s*(?:price|amount|balance|total|subtotal|fee|tax|discount|payout|credits?)\s+Float\b/m.test(txt))
  ) {
    console.error(`FAIL [float-money-column]: FLOAT/DOUBLE monetary column in ${f} — use BIGINT/NUMERIC/Decimal`);
    fail += 1;
  }
  if (/\b(?:user|wallet|account|product|item)\.(?:balance|credits?|stock)\s*-=\s*[^;\n]+[\s\S]{0,140}?\.(?:save|update)\s*\(/i.test(txt)) {
    console.error(`FAIL [non-atomic-deduction]: In-memory balance/credits/stock -= before save() in ${f} — use atomic SQL/row lock`);
    fail += 1;
  }
  if (/\b(?:signature|hmac|digest|expectedSig\w*)\s*(?:={2,3}|!={1,2})\s*(?:signature|hmac|digest|computedSig\w*|expectedSig\w*|req\.headers)/i.test(txt) && !/(?:timingSafeEqual|hash_equals|compare_digest|constructEvent)/i.test(txt)) {
    console.error(`FAIL [timing-unsafe-signature]: Non-constant-time webhook signature comparison in ${f}`);
    fail += 1;
  }
  const isWebhookFile = /webhook/i.test(f) || /['"`]\/(?:api\/)?webhooks?\/(?:stripe|sepay|vietqr|polar|paddle|payment)/i.test(txt);
  if (isWebhookFile) {
    if (!/(?:timingSafeEqual|hash_equals|compare_digest|constructEvent|verifySignature)/i.test(txt)) {
      console.error(`FAIL [missing-webhook-signature]: Webhook handler ${f} lacks constant-time signature/HMAC verification`);
      fail += 1;
    }
    if (!/(?:idempoten|event_id|transaction_id|webhook_id|inbox_messages|unique)/i.test(txt)) {
      console.log(`WARN [webhook-idempotency]: Webhook handler ${f} shows no idempotency/event_id guard`);
      warn += 1;
    }
  }
}

if (scanned === 0) {
  console.error(`FAIL [empty-target]: No non-empty payment source files found in ${root}`);
  process.exit(1);
}
console.log(`payment-check: scanned ${scanned} file(s) (${fail} FAIL, ${warn} WARN)`);
process.exit(fail > 0 ? 1 : 0);
