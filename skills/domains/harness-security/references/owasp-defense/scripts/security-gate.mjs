#!/usr/bin/env node
/**
 * security-gate.mjs — Deterministic OWASP, Secret, Mass-Assignment & Paid-AI Guardrail Gate
 * Enforces OWASP Top 10 + @OBRosewell Vibe-Coding Security Audit Rules:
 *   - FAIL: Hardcoded secrets / private keys.
 *   - FAIL: Unsafe `eval(req.|body.|query.|input)`.
 *   - FAIL: Billing/Privilege Mass-Assignment (`$guarded = []` or sensitive `$fillable` on User/Wallet/Account/Subscription,
 *           or `prisma.(user|wallet|account|subscription).(update|create|upsert)` with raw `data: req.body`).
 *   - WARN: Paid LLM SDK (`openai` / `@anthropic-ai/sdk`) in `package.json` without `MOCK_AI` toggle in `.env.example`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (targetArg && !existsSync(resolve(targetArg))) {
  console.error(`FAIL: Target path does not exist: ${resolve(targetArg)}`);
  process.exit(1);
}
const root = resolve(targetArg || '.');
let fail = 0;
let warn = 0;

const BAD_PATTERNS = [
  { name: 'hardcoded secret', re: /(?:(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]{16,}|sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/ },
  { name: 'unsafe eval/exec', re: /\beval\s*\(\s*(?:req\.|body\.|query\.|input)/ },
  { name: 'prisma raw req.body mass-assignment', re: /\bprisma\.(?:user|account|wallet|subscription)\.(?:update|create|upsert)\s*\(\s*\{[\s\S]{0,120}?data\s*:\s*req\.body\b/i },
  { name: 'sql-injection-interpolation', re: /(?:["']\s*(?:SELECT\b[^"'\n]{0,120}\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b)[^"'\n]{0,120}["']\s*\+\s*(?:req\.|params\.|query\.|body\.|user|id\b)|`[^`\n]{0,80}\b(?:SELECT\b[^`\n]{0,120}\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b)[^`\n]{0,120}\$\{(?!\s*(?:Number|parseInt|parseFloat)\s*\()[^}]+\}|f["'][^"'\n]{0,80}\b(?:SELECT\b[^"'\n]{0,120}\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b)[^"'\n]{0,120}\{[^}]+\}|DB::(?:select|raw|statement)\s*\(\s*"[^"\n]*\$[a-zA-Z_])/i },
];

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'vendor', 'dist', 'build', '.next']);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  if (statSync(dir).isFile()) return [dir];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|jsx|cjs|mjs|py|php|go|rs)$/.test(e.name)) out.push(full);
  }
  return out;
}

const SENSITIVE_PHP_MODEL_RE = /^(?:User|Account|Wallet|Subscription)\.php$/i;
const PHP_UNGUARDED_RE = /protected\s+\$guarded\s*=\s*\[\s*\]/;
const PHP_SENSITIVE_FILLABLE_RE = /protected\s+\$fillable\s*=\s*\[[\s\S]{0,400}?['"](?:is_admin|role|credits?|balance|plan|subscription_status)['"]/i;

const files = walk(root);
for (const f of files) {
  if (f.endsWith('security-gate.mjs') || /\.(test|spec)\.|__tests__/.test(f)) continue;
  const txt = readFileSync(f, 'utf8');
  for (const p of BAD_PATTERNS) {
    if (p.re.test(txt)) { console.error(`FAIL [${p.name}] in ${f}`); fail += 1; }
  }
  if (SENSITIVE_PHP_MODEL_RE.test(basename(f))) {
    if (PHP_UNGUARDED_RE.test(txt)) {
      console.error(`FAIL [laravel-unguarded-sensitive-model]: protected $guarded = [] on ${basename(f)} allows privilege/credit escalation`);
      fail += 1;
    } else if (/^User\.php$/i.test(basename(f)) && PHP_SENSITIVE_FILLABLE_RE.test(txt)) {
      console.error(`FAIL [separate-table-privilege-fillable]: User.php $fillable exposes role/is_admin/credits/balance/plan (${f})`);
      fail += 1;
    }
  }
}

if (existsSync(root) && statSync(root).isDirectory()) {
  const pkgFile = join(root, 'package.json');
  const envExFile = join(root, '.env.example');
  if (existsSync(pkgFile)) {
    const pkgTxt = readFileSync(pkgFile, 'utf8');
    if (/"(?:openai|@anthropic-ai\/sdk)"/.test(pkgTxt) && existsSync(envExFile)) {
      const envTxt = readFileSync(envExFile, 'utf8');
      if (!/\bMOCK_AI\b/.test(envTxt)) {
        console.log(`WARN [missing-mock-ai-toggle]: Paid LLM SDK in package.json without MOCK_AI=1 in .env.example (${envExFile})`);
        warn += 1;
      }
    }
  }
}

const vf = join(__dirname, 'vendor/validate-findings.cjs');
if (existsSync(vf)) {
  const r = spawnSync(process.execPath, ['--check', vf], { encoding: 'utf8' });
  if (r.status !== 0) { console.error('FAIL syntax validate-findings.cjs'); fail += 1; }
  else console.log('PASS: validate-findings.cjs ready');
}
for (const opt of ['ecc-agentshield', 'agentshield']) {
  const probe = spawnSync('which', [opt], { encoding: 'utf8' });
  if (probe.status === 0) console.log(`PASS: CLI "${opt}" (${probe.stdout.trim()})`);
}
console.log(`SECURITY-GATE: scanned ${files.length} files (${fail} FAIL, ${warn} WARN)`);
process.exit(fail ? 1 : 0);
