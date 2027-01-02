#!/usr/bin/env node
/**
 * db-gate.mjs — Deterministic SQL, Migration, RLS & Pagination Gate
 * Enforces @anonystick, @OBRosewell & Trần Đồng SA/09 Production Database Invariants:
 *   - FAIL: Unchecked `DROP TABLE` without `IF EXISTS` (excluding session-local `pg_temp`/unqualified TEMP tables created earlier in the same file).
 *   - FAIL: IEEE-754 `FLOAT/DOUBLE/REAL` on monetary columns (`price/amount/balance/total/fee/payout/credit`).
 *   - FAIL: Supabase/Postgres RLS `CREATE POLICY` write/implicit-ALL `USING (true)` or `WITH CHECK (true)` bypass (including quoted policy names).
 *   - FAIL: Hardcoded deep `OFFSET >= 1000` pagination trap.
 *   - FAIL: Table-rewriting `ALTER TABLE ... ALTER [COLUMN] <col> [SET DATA] TYPE` without active `SET [LOCAL|SESSION] lock_timeout`.
 *   - WARN: App-code `SELECT * FROM`, `SET stock = stock -` without inline `WHERE stock >=`, oversized files (> 2 MB), and in-memory Excel loads (`xlsx.readFile`/`xlsx.read`/`workbook.xlsx.readFile`) without `WorkbookReader` streaming.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const target = resolve(process.argv[2] || '.');
const MAX_FILE_BYTES = 2 * 1024 * 1024;
let fail = 0;
let warn = 0;

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'vendor', 'dist', 'build', '.next']);

let targetStat = null;
try {
  targetStat = lstatSync(target);
} catch (err) {
  if (!err || err.code !== 'ENOENT') {
    console.error(`FAIL [unsafe-target]: Cannot inspect target ${target}: ${err ? err.message : 'unknown error'}`);
    process.exit(1);
  }
}
if (targetStat && (targetStat.isSymbolicLink() || (!targetStat.isFile() && !targetStat.isDirectory()))) {
  console.error(`FAIL [unsafe-target]: Refusing to follow symlink or non-regular target ${target}`);
  process.exit(1);
}
const targetIsDir = Boolean(targetStat && targetStat.isDirectory());

function walk(dir, out = []) {
  if (!targetStat) return out;
  if (dir === target && targetStat.isFile()) return [dir];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.isSymbolicLink() || SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.isFile() && /\.(sql|prisma|py|ts|js|cjs|mjs|php|go|rs)$/.test(e.name)) out.push(full);
  }
  return out;
}

function readFileSafe(filePath, maxBytes = MAX_FILE_BYTES) {
  let st;
  try {
    st = lstatSync(filePath);
  } catch {
    return null;
  }
  if (st.isSymbolicLink() || !st.isFile()) return null;
  if (st.size > maxBytes) {
    console.log(`WARN [oversized-file-skipped]: Skipping ${filePath} (${st.size} bytes > ${maxBytes} byte limit)`);
    warn += 1;
    return null;
  }
  let fd;
  try {
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
    fd = openSync(filePath, flags);
    const fst = fstatSync(fd);
    if (!fst.isFile()) return null;
    if (fst.size > maxBytes) {
      console.log(`WARN [oversized-file-skipped]: Skipping ${filePath} (${fst.size} bytes > ${maxBytes} byte limit)`);
      warn += 1;
      return null;
    }
    const chunks = [];
    const buf = Buffer.allocUnsafe(65536);
    let total = 0;
    while (true) {
      const bytesRead = readSync(fd, buf, 0, Math.min(buf.length, maxBytes - total + 1), null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        console.log(`WARN [oversized-file-skipped]: Skipping ${filePath} (exceeded ${maxBytes} byte limit during read)`);
        warn += 1;
        return null;
      }
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }
    return Buffer.concat(chunks, total).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

function scanSql(txt) {
  const n = txt.length;
  const noCommentParts = [];
  const statements = [];
  let rawParts = [];
  let blankedParts = [];
  let segStart = 0;

  const flushSeg = (end) => {
    if (end > segStart) {
      const seg = txt.slice(segStart, end);
      noCommentParts.push(seg);
      rawParts.push(seg);
      blankedParts.push(seg);
    }
  };

  const pushStmt = () => {
    const raw = rawParts.join('').trim();
    const blanked = blankedParts.join('').trim();
    if (raw || blanked) {
      statements.push({ raw, blanked });
    }
    rawParts = [];
    blankedParts = [];
  };

  let i = 0;
  let atLineStart = true;
  while (i < n) {
    const ch = txt[i];

    // psql/client backslash meta-command on its own line (e.g. \set ON_ERROR_STOP on)
    if (atLineStart && ch === '\\') {
      flushSeg(i);
      pushStmt();
      while (i < n && txt[i] !== '\n') i += 1;
      if (i < n) {
        noCommentParts.push('\n');
        i += 1;
      }
      atLineStart = true;
      segStart = i;
      continue;
    }

    // Line comment: -- ... \n
    if (ch === '-' && txt[i + 1] === '-') {
      flushSeg(i);
      i += 2;
      while (i < n && txt[i] !== '\n') i += 1;
      const hasNl = i < n;
      const sep = hasNl ? '\n' : ' ';
      if (hasNl) i += 1;
      noCommentParts.push(sep);
      rawParts.push(sep);
      blankedParts.push(sep);
      atLineStart = hasNl;
      segStart = i;
      continue;
    }

    // Block comment (supports PostgreSQL nested comments and unterminated /*)
    if (ch === '/' && txt[i + 1] === '*') {
      flushSeg(i);
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (txt[i] === '/' && txt[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (txt[i] === '*' && txt[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      noCommentParts.push(' ');
      rawParts.push(' ');
      blankedParts.push(' ');
      atLineStart = false;
      segStart = i;
      continue;
    }

    // Single-quoted string literal ('...' with '' escape, plus PG E'...' with \' escape)
    if (ch === "'") {
      flushSeg(i);
      const isEscapeStr = i > 0 && (txt[i - 1] === 'E' || txt[i - 1] === 'e') && (i < 2 || !/[A-Za-z0-9_$]/.test(txt[i - 2]));
      const start = i;
      i += 1;
      while (i < n) {
        if (isEscapeStr && txt[i] === '\\') {
          i = Math.min(i + 2, n);
          continue;
        }
        if (txt[i] === "'") {
          if (txt[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      const lit = txt.slice(start, i);
      noCommentParts.push(lit);
      rawParts.push(lit);
      blankedParts.push("''");
      atLineStart = false;
      segStart = i;
      continue;
    }

    // Double-quoted or backtick identifier ("..." / `...`)
    if (ch === '"' || ch === '`') {
      flushSeg(i);
      const quote = ch;
      const start = i;
      i += 1;
      while (i < n) {
        if (txt[i] === quote) {
          if (txt[i + 1] === quote) {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      const ident = txt.slice(start, i);
      noCommentParts.push(ident);
      rawParts.push(ident);
      blankedParts.push(ident);
      atLineStart = false;
      segStart = i;
      continue;
    }

    // PostgreSQL dollar-quoted string: $$...$$ or $tag$...$tag$
    if (ch === '$') {
      let tagEnd = -1;
      if (txt[i + 1] === '$') {
        tagEnd = i + 1;
      } else if (i + 1 < n && /[A-Za-z_]/.test(txt[i + 1])) {
        let j = i + 2;
        while (j < n && /[A-Za-z0-9_]/.test(txt[j])) j += 1;
        if (j < n && txt[j] === '$') tagEnd = j;
      }
      if (tagEnd !== -1) {
        flushSeg(i);
        const tag = txt.slice(i, tagEnd + 1);
        const closeIdx = txt.indexOf(tag, tagEnd + 1);
        const end = closeIdx === -1 ? n : closeIdx + tag.length;
        const lit = txt.slice(i, end);
        noCommentParts.push(lit);
        rawParts.push(lit);
        blankedParts.push("''");
        i = end;
        atLineStart = false;
        segStart = i;
        continue;
      }
    }

    // Statement terminator
    if (ch === ';') {
      flushSeg(i);
      noCommentParts.push(';');
      pushStmt();
      i += 1;
      atLineStart = false;
      segStart = i;
      continue;
    }

    if (ch === '\n') {
      atLineStart = true;
    } else if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
      atLineStart = false;
    }
    i += 1;
  }

  flushSeg(n);
  pushStmt();

  return {
    sqlNoComments: noCommentParts.join(''),
    statements,
  };
}

const JS_REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'await', 'yield', 'else', 'do',
]);

function stripJsComments(code) {
  const n = code.length;
  const out = [];
  const templateBraceStack = [];
  let prevSigChar = '';
  let prevWord = '';
  let segStart = 0;
  let inTemplateText = false;

  const flushSeg = (end) => {
    if (end > segStart) out.push(code.slice(segStart, end));
  };

  const canStartRegex = () => {
    if (!prevSigChar) return true;
    if ('([{:;,=!?&|^~+-*%<>'.includes(prevSigChar)) return true;
    if (prevWord && JS_REGEX_PREFIX_KEYWORDS.has(prevWord)) return true;
    return false;
  };

  let i = 0;
  while (i < n) {
    if (inTemplateText) {
      const ch = code[i];
      if (ch === '\\') {
        i = Math.min(i + 2, n);
        continue;
      }
      if (ch === '`') {
        i += 1;
        inTemplateText = false;
        prevSigChar = '`';
        prevWord = '';
        continue;
      }
      if (ch === '$' && code[i + 1] === '{') {
        i += 2;
        inTemplateText = false;
        templateBraceStack.push(1);
        prevSigChar = '{';
        prevWord = '';
        continue;
      }
      i += 1;
      continue;
    }

    const ch = code[i];

    // Line comment: // ...
    if (ch === '/' && code[i + 1] === '/') {
      flushSeg(i);
      i += 2;
      while (i < n && code[i] !== '\n') i += 1;
      if (i < n) {
        out.push('\n');
        i += 1;
      }
      segStart = i;
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && code[i + 1] === '*') {
      flushSeg(i);
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i += 1;
      if (i < n) i += 2;
      out.push(' ');
      segStart = i;
      continue;
    }

    // Single or double-quoted string literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < n) {
        if (code[i] === '\\') {
          i = Math.min(i + 2, n);
          continue;
        }
        if (code[i] === quote) {
          i += 1;
          break;
        }
        if (code[i] === '\n' || code[i] === '\r') break;
        i += 1;
      }
      prevSigChar = quote;
      prevWord = '';
      continue;
    }

    // Template literal start: `...`
    if (ch === '`') {
      i += 1;
      inTemplateText = true;
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      i += 1;
      let inCharClass = false;
      while (i < n) {
        if (code[i] === '\\') {
          i = Math.min(i + 2, n);
          continue;
        }
        if (code[i] === '[') {
          inCharClass = true;
          i += 1;
          continue;
        }
        if (code[i] === ']' && inCharClass) {
          inCharClass = false;
          i += 1;
          continue;
        }
        if (code[i] === '/' && !inCharClass) {
          i += 1;
          while (i < n && /[a-z]/i.test(code[i])) i += 1;
          break;
        }
        if (code[i] === '\n' || code[i] === '\r') break;
        i += 1;
      }
      prevSigChar = '/';
      prevWord = '';
      continue;
    }

    // Increment/decrement cannot precede a regex literal
    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      prevSigChar = '0';
      prevWord = '';
      i += 2;
      continue;
    }

    if (ch === '{') {
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] += 1;
      }
      prevSigChar = '{';
      prevWord = '';
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] -= 1;
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop();
          inTemplateText = true;
          i += 1;
          continue;
        }
      }
      prevSigChar = '}';
      prevWord = '';
      i += 1;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < n && /[A-Za-z0-9_$]/.test(code[i])) i += 1;
      prevWord = code.slice(start, i);
      prevSigChar = prevWord[prevWord.length - 1];
      continue;
    }

    if (!/\s/.test(ch)) {
      prevSigChar = ch;
      prevWord = '';
    }
    i += 1;
  }

  flushSeg(n);
  return out.join('');
}

function splitOutsideQuotes(str, delim) {
  const parts = [];
  let cur = '';
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '"' || ch === '`') {
      const q = ch;
      cur += ch;
      i += 1;
      while (i < str.length) {
        cur += str[i];
        if (str[i] === q) {
          if (str[i + 1] === q) {
            cur += str[i + 1];
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === delim) {
      parts.push(cur);
      cur = '';
      i += 1;
      continue;
    }
    cur += ch;
    i += 1;
  }
  parts.push(cur);
  return parts;
}

function unquoteSqlIdentPart(raw) {
  const s = raw.trim();
  if (!s) return null;
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
    const inner = s.slice(1, -1);
    let out = '';
    for (let i = 0; i < inner.length; i += 1) {
      if (inner[i] === '"') {
        if (inner[i + 1] !== '"') return null;
        out += '"';
        i += 1;
      } else {
        out += inner[i];
      }
    }
    return out.toLowerCase();
  }
  if (s.length >= 2 && s[0] === '`' && s[s.length - 1] === '`') {
    const inner = s.slice(1, -1);
    let out = '';
    for (let i = 0; i < inner.length; i += 1) {
      if (inner[i] === '`') {
        if (inner[i + 1] !== '`') return null;
        out += '`';
        i += 1;
      } else {
        out += inner[i];
      }
    }
    return out.toLowerCase();
  }
  if (/^[\w$]+$/.test(s)) return s.toLowerCase();
  return null;
}

function parseSqlTableIdent(raw) {
  const segments = splitOutsideQuotes(raw.trim(), '.');
  if (segments.length === 0 || segments.length > 2) return null;
  const normalized = segments.map(unquoteSqlIdentPart);
  if (normalized.some((p) => p === null)) return null;
  if (normalized.length === 1) return { schema: null, table: normalized[0] };
  return { schema: normalized[0], table: normalized[1] };
}

const CREATE_TEMP_TABLE_RE = /^CREATE\s+(?:(?:LOCAL|GLOBAL)\s+)?(?:TEMP|TEMPORARY)\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:"(?:""|[^"])+"|`(?:``|[^`])+`|[\w$]+)(?:\s*\.\s*(?:"(?:""|[^"])+"|`(?:``|[^`])+`|[\w$]+))?)/i;
const DROP_TABLE_RE = /^DROP\s+TABLE\b(?!\s+IF\s+EXISTS\b)\s+([\s\S]+)$/i;

function hasUncheckedPersistentDrop(statements) {
  const tempTables = new Set();
  for (const { blanked } of statements) {
    if (/^DISCARD\s+(?:ALL|TEMP|TEMPORARY)$/i.test(blanked)) {
      tempTables.clear();
      continue;
    }
    const createMatch = CREATE_TEMP_TABLE_RE.exec(blanked);
    if (createMatch) {
      const parsed = parseSqlTableIdent(createMatch[1]);
      if (parsed && (parsed.schema === null || parsed.schema === 'pg_temp')) {
        tempTables.add(parsed.table);
      }
      continue;
    }
    const dropMatch = DROP_TABLE_RE.exec(blanked);
    if (!dropMatch) continue;

    let targetList = dropMatch[1].trim();
    const upper = targetList.toUpperCase();
    if (upper.endsWith('CASCADE') && targetList.length > 7 && /\s/.test(targetList[targetList.length - 8])) {
      targetList = targetList.slice(0, -7).trimEnd();
    } else if (upper.endsWith('RESTRICT') && targetList.length > 8 && /\s/.test(targetList[targetList.length - 9])) {
      targetList = targetList.slice(0, -8).trimEnd();
    }

    const targets = splitOutsideQuotes(targetList, ',').map((p) => p.trim()).filter(Boolean);
    if (targets.length === 0) return true;

    for (const rawTarget of targets) {
      const parsed = parseSqlTableIdent(rawTarget);
      if (!parsed) return true;
      if (parsed.schema !== null && parsed.schema !== 'pg_temp') return true;
      if (!tempTables.has(parsed.table)) return true;
    }
  }
  return false;
}

const SET_LOCK_TIMEOUT_RE = /^SET\s+(?:(LOCAL|SESSION)\s+)?(?:"lock_timeout"|lock_timeout)\s*(?:=|TO)\s*([\s\S]+)$/i;
const RESET_LOCK_TIMEOUT_RE = /^(?:RESET\s+(?:(?:"lock_timeout"|lock_timeout)|ALL)|DISCARD\s+ALL)$/i;
const TXN_END_RE = /^(?:COMMIT|ROLLBACK|END|ABORT)(?:\s+(?:WORK|TRANSACTION))?(?:\s+AND\s+(?:NO\s+)?CHAIN)?$/i;
const ALTER_TABLE_START_RE = /^ALTER\s+TABLE\b/i;
const ALTER_COLUMN_TYPE_CLAUSE_RE = /\bALTER\s+(?:COLUMN\s+)?(?!COLUMN\b)(?:"(?:""|[^"])+"|`(?:``|[^`])+`|[\w$]+)\s+(?:SET\s+DATA\s+)?TYPE\b/i;

function isNonZeroTimeout(rawVal) {
  let inner = rawVal.trim();
  if (!inner || /^DEFAULT$/i.test(inner)) return false;
  if ((inner.startsWith("'") && inner.endsWith("'")) || (inner.startsWith('"') && inner.endsWith('"'))) {
    inner = inner.slice(1, -1).trim();
  }
  const m = /^(\d+(?:\.\d+)?|\.\d+)\s*(?:us|ms|s|min|h|d)?$/i.exec(inner);
  return Boolean(m && Number(m[1]) > 0);
}

function hasUnprotectedAlterColumnType(statements) {
  let sessionLockTimeout = false;
  let localLockTimeout = null;

  for (const { raw, blanked } of statements) {
    const setMatch = SET_LOCK_TIMEOUT_RE.exec(raw);
    if (setMatch) {
      const scope = setMatch[1] ? setMatch[1].toUpperCase() : 'SESSION';
      const valid = isNonZeroTimeout(setMatch[2]);
      if (scope === 'LOCAL') {
        localLockTimeout = valid;
      } else {
        sessionLockTimeout = valid;
        localLockTimeout = null;
      }
      continue;
    }
    if (RESET_LOCK_TIMEOUT_RE.test(blanked)) {
      sessionLockTimeout = false;
      localLockTimeout = null;
      continue;
    }
    if (TXN_END_RE.test(blanked)) {
      localLockTimeout = null;
      continue;
    }
    if (ALTER_TABLE_START_RE.test(blanked) && ALTER_COLUMN_TYPE_CLAUSE_RE.test(blanked)) {
      const active = localLockTimeout !== null ? localLockTimeout : sessionLockTimeout;
      if (!active) return true;
    }
  }
  return false;
}

const SQL_FLOAT_MONEY_RE = /(?:^|[\s,(])["'`]?(?:price|amount|balance|total|subtotal|fee|tax|discount|payout|credits?)["'`]?\s+(?:FLOAT\d*|DOUBLE(?:\s+PRECISION)?|REAL)\b/im;
const PRISMA_FLOAT_MONEY_RE = /^\s*(?:price|amount|balance|total|subtotal|fee|tax|discount|payout|credits?)\s+Float\b/m;
const DEEP_OFFSET_RE = /\bOFFSET\s+[1-9]\d{3,}\b/i;
const RLS_WRITE_BYPASS_RE = /CREATE\s+POLICY\s+[\s\S]{0,200}?\bFOR\s+(?:INSERT|UPDATE|DELETE|ALL)\b[\s\S]{0,160}?(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i;
const RLS_IMPLICIT_ALL_BYPASS_RE = /CREATE\s+POLICY\s+(?:"(?:""|[^"])+"|\S+)\s+ON\s+\S+(?![\s\S]{0,80}?\bFOR\s+(?:SELECT|INSERT|UPDATE|DELETE|ALL)\b)[\s\S]{0,160}?(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i;
const RLS_SENSITIVE_SELECT_RE = /CREATE\s+POLICY\s+(?:"(?:""|[^"])+"|\S+)\s+ON\s+(?:\S+\.)?["']?(?:users|profiles|accounts|wallets|orders|payments|subscriptions|api_keys|credits)\b["']?[\s\S]{0,160}?USING\s*\(\s*true\s*\)/i;
const BULK_EXCEL_IN_MEMORY_RE = /\b(?:xlsx\.readFile|xlsx\.read|workbook\.xlsx\.readFile)\s*\(/i;
const EXCEL_STREAMING_RE = /\bWorkbookReader\b/;

const files = walk(target);
for (const f of files) {
  const relPath = targetIsDir ? relative(target, f) : basename(f);
  if (basename(f) === 'db-gate.mjs' || /\.(test|spec)\.|__tests__/.test(relPath)) continue;
  const txt = readFileSafe(f);
  if (txt === null) continue;

  if (f.endsWith('.sql')) {
    const { sqlNoComments: sql, statements } = scanSql(txt);
    if (hasUncheckedPersistentDrop(statements)) {
      console.error(`FAIL [unchecked-drop-table]: DROP TABLE without IF EXISTS in ${f}`);
      fail += 1;
    }
    if (SQL_FLOAT_MONEY_RE.test(sql)) {
      console.error(`FAIL [float-money-column]: Monetary column uses FLOAT/DOUBLE/REAL instead of NUMERIC/BIGINT in ${f}`);
      fail += 1;
    }
    if (statements.some(({ raw }) => RLS_WRITE_BYPASS_RE.test(raw) || RLS_IMPLICIT_ALL_BYPASS_RE.test(raw) || RLS_SENSITIVE_SELECT_RE.test(raw))) {
      console.error(`FAIL [rls-using-true-bypass]: Unsafe RLS USING(true)/WITH CHECK(true) policy in ${f}`);
      fail += 1;
    }
    if (DEEP_OFFSET_RE.test(sql)) {
      console.error(`FAIL [deep-offset-pagination]: Hardcoded OFFSET >= 1000 in ${f} — use keyset cursor pagination`);
      fail += 1;
    }
    if (hasUnprotectedAlterColumnType(statements)) {
      console.error(`FAIL [alter-column-without-lock-timeout]: ALTER COLUMN TYPE without preceding SET lock_timeout in ${f} — risks full-table write lock outage; use Expand-Contract + SET lock_timeout = '2s'`);
      fail += 1;
    }
    if (/\bUPDATE\s+\S+\s+SET\s+(?:stock|quantity|balance|credits?)\s*=\s*(?:stock|quantity|balance|credits?)\s*-/i.test(sql) && !/\bWHERE\b[\s\S]{0,120}?>=\s*/i.test(sql)) {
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
    if (/\.(?:js|cjs|mjs|ts)$/.test(f)) {
      const code = stripJsComments(txt);
      if (BULK_EXCEL_IN_MEMORY_RE.test(code) && !EXCEL_STREAMING_RE.test(code)) {
        console.log(`WARN [bulk-excel-in-memory]: In-memory Excel parse detected in ${f} — large .xlsx expands 10-100x in RAM; convert to CSV stream + PostgreSQL COPY staging`);
        warn += 1;
      }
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
