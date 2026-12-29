#!/usr/bin/env node
/**
 * db-gate.mjs — Deterministic SQL, Migration, RLS & Pagination Gate
 * Enforces @anonystick & @OBRosewell Production Database Invariants:
 *   - FAIL: Unchecked `DROP TABLE` without `IF EXISTS`.
 *   - FAIL: IEEE-754 `FLOAT/DOUBLE/REAL` on monetary columns (`price/amount/balance/total/fee/payout/credit`).
 *   - FAIL: Supabase/Postgres RLS `CREATE POLICY` write/implicit-ALL `USING (true)` or `WITH CHECK (true)` bypass.
 *   - FAIL: Hardcoded deep `OFFSET >= 1000` pagination trap.
 *   - WARN: App-code `SELECT * FROM` and `SET stock = stock -` without inline `WHERE stock >=`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const target = resolve(process.argv[2] || '.');
let fail = 0;
let warn = 0;

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'vendor', 'dist', 'build', '.next']);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  if (statSync(dir).isFile()) return [dir];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(sql|prisma|py|ts|js|php|go|rs)$/.test(e.name)) out.push(full);
  }
  return out;
}

const SQL_FLOAT_MONEY_RE = /(?:^|[\s,(])["'`]?(?:price|amount|balance|total|subtotal|fee|tax|discount|payout|credits?)["'`]?\s+(?:FLOAT\d*|DOUBLE(?:\s+PRECISION)?|REAL)\b/im;
const PRISMA_FLOAT_MONEY_RE = /^\s*(?:price|amount|balance|total|subtotal|fee|tax|discount|payout|credits?)\s+Float\b/m;
const DEEP_OFFSET_RE = /\bOFFSET\s+[1-9]\d{3,}\b/i;
const RLS_WRITE_BYPASS_RE = /CREATE\s+POLICY\s+[\s\S]{0,200}?\bFOR\s+(?:INSERT|UPDATE|DELETE|ALL)\b[\s\S]{0,160}?(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i;
const RLS_IMPLICIT_ALL_BYPASS_RE = /CREATE\s+POLICY\s+\S+\s+ON\s+\S+(?![\s\S]{0,80}?\bFOR\s+(?:SELECT|INSERT|UPDATE|DELETE|ALL)\b)[\s\S]{0,160}?(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i;
const RLS_SENSITIVE_SELECT_RE = /CREATE\s+POLICY\s+\S+\s+ON\s+(?:\S+\.)?["']?(?:users|profiles|accounts|wallets|orders|payments|subscriptions|api_keys|credits)["']?\b[\s\S]{0,160}?USING\s*\(\s*true\s*\)/i;

const files = walk(target);
for (const f of files) {
  if (f.endsWith('db-gate.mjs') || /\.(test|spec)\.|__tests__/.test(f)) continue;
  const txt = readFileSync(f, 'utf8');

  if (f.endsWith('.sql')) {
    if (/\bDROP\s+TABLE\b(?!\s+IF\s+EXISTS)/i.test(txt)) {
      console.error(`FAIL [unchecked-drop-table]: DROP TABLE without IF EXISTS in ${f}`);
      fail += 1;
    }
    if (SQL_FLOAT_MONEY_RE.test(txt)) {
      console.error(`FAIL [float-money-column]: Monetary column uses FLOAT/DOUBLE/REAL instead of NUMERIC/BIGINT in ${f}`);
      fail += 1;
    }
    if (RLS_WRITE_BYPASS_RE.test(txt) || RLS_IMPLICIT_ALL_BYPASS_RE.test(txt) || RLS_SENSITIVE_SELECT_RE.test(txt)) {
      console.error(`FAIL [rls-using-true-bypass]: Unsafe RLS USING(true)/WITH CHECK(true) policy in ${f}`);
      fail += 1;
    }
    if (DEEP_OFFSET_RE.test(txt)) {
      console.error(`FAIL [deep-offset-pagination]: Hardcoded OFFSET >= 1000 in ${f} — use keyset cursor pagination`);
      fail += 1;
    }
    if (/\bUPDATE\s+\S+\s+SET\s+(?:stock|quantity|balance|credits?)\s*=\s*(?:stock|quantity|balance|credits?)\s*-/i.test(txt) && !/\bWHERE\b[\s\S]{0,120}?>=\s*/i.test(txt)) {
      console.log(`WARN [atomic-stock-guard]: Deduction without inline WHERE >= guard in ${f}`);
      warn += 1;
    }
  } else if (f.endsWith('.prisma')) {
    if (PRISMA_FLOAT_MONEY_RE.test(txt)) {
      console.error(`FAIL [prisma-float-money]: Monetary field uses Float instead of Int/Decimal in ${f}`);
      fail += 1;
    }
  } else {
    if (DEEP_OFFSET_RE.test(txt)) {
      console.error(`FAIL [deep-offset-pagination]: Hardcoded OFFSET >= 1000 in ${f}`);
      fail += 1;
    }
    if (/["'`]\s*SELECT\s+\*\s+FROM\s+[a-zA-Z_]/i.test(txt)) {
      console.log('WARN [select-star]: Explicit column list preferred over SELECT * FROM in', f);
      warn += 1;
    }
  }
}

const perfPy = join(__dirname, 'vendor/databases/db_performance_check.py');
if (existsSync(perfPy)) {
  const r = spawnSync('python3', ['-I', '-B', '-c', "import ast, sys; ast.parse(open(sys.argv[1], 'rb').read(), sys.argv[1])", perfPy], { encoding: 'utf8', cwd: tmpdir() });
  if (r.status !== 0) { console.error(`FAIL: py_compile ${perfPy}: ${r.stderr}`); fail += 1; }
  else console.log('PASS: db_performance_check.py syntax valid');
}
console.log(`${fail ? 'FAIL' : 'PASS'}: Scanned ${files.length} SQL/schema/code files (${fail} FAIL, ${warn} WARN)`);
process.exit(fail ? 1 : 0);
