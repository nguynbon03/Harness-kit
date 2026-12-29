#!/usr/bin/env node
/**
 * factory-maskara-gate.mjs — Maskara-grade 11-rule coding-agent secret scanner/redactor
 * + Trusted Control Surface diff check (SISF invariant).
 *
 * Usage:
 *   node skills/software-factory-supervisor/scripts/factory-maskara-gate.mjs --self-check
 *   node skills/software-factory-supervisor/scripts/factory-maskara-gate.mjs govern-check
 *   node skills/software-factory-supervisor/scripts/factory-maskara-gate.mjs scan <file-or-dir>
 *   node skills/software-factory-supervisor/scripts/factory-maskara-gate.mjs redact <file>
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const MASKARA_RULES = [
  { id: 'openai-api-key', severity: 'critical', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: 'anthropic-api-key', severity: 'critical', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { id: 'github-token', severity: 'critical', re: /\b(?:gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { id: 'aws-access-key', severity: 'high', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'google-api-key', severity: 'high', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'slack-token', severity: 'high', re: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g },
  { id: 'stripe-live-key', severity: 'critical', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g },
  { id: 'jwt', severity: 'high', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { id: 'database-url', severity: 'critical', re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'<>`]+/gi },
  { id: 'private-key', severity: 'critical', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
];

export function maskPreview(val) {
  const s = String(val || '');
  if (s.length <= 8) return '***';
  return `${s.slice(0, 4)}...${s.slice(-3)}`;
}

export function scanSecretsInText(content, fileLabel = 'memory') {
  const findings = [];
  const text = String(content || '');
  for (const rule of MASKARA_RULES) {
    const regex = new RegExp(rule.re.source, rule.re.flags);
    let m;
    while ((m = regex.exec(text)) !== null) {
      const val = m[0];
      if (val.includes('MASKARA_REDACTED') || val.includes('REDACTED') || val.includes('user:pass@localhost')) continue;
      const line = text.slice(0, m.index).split('\n').length;
      findings.push({
        ruleId: rule.id,
        severity: rule.severity,
        file: fileLabel,
        line,
        preview: maskPreview(val),
        sha256: createHash('sha256').update(val).digest('hex').slice(0, 16),
      });
    }
  }
  return findings;
}

export function redactSecretsInText(content) {
  let out = String(content || '');
  for (const rule of MASKARA_RULES) {
    const regex = new RegExp(rule.re.source, rule.re.flags);
    out = out.replace(regex, (val) => {
      if (val.includes('MASKARA_REDACTED') || val.includes('REDACTED')) return val;
      return `[MASKARA_REDACTED:${rule.id}]`;
    });
  }
  return out;
}

export function checkTrustedControlSurface(changedFiles = [], ownerApproved = false) {
  const protectedPatterns = [/^REVIEW\.md$/i, /^DECISIONS\.md$/i, /^\.sisf\/factory\.yaml$/i, /rollback-policy/i, /signing-keys/i];
  const touched = changedFiles.filter((f) => protectedPatterns.some((re) => re.test(f)));
  if (touched.length > 0 && !ownerApproved) {
    return { ok: false, blocked: touched };
  }
  return { ok: true, blocked: [] };
}

export function parseOrphanProcesses(psOutput) {
  const orphans = [];
  const targetRe = /\b(vite|vitest|playwright|headless_shell|next-server|wrangler)\b/i;
  for (const line of String(psOutput || '').split(/\r?\n/)) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    const ppid = Number(m[2]);
    const rssKb = Number(m[3]);
    const cmd = m[4];
    if (ppid === 1 && targetRe.test(cmd)) {
      orphans.push({ pid, ramMb: Math.round((rssKb / 1024) * 10) / 10, cmd: cmd.slice(0, 100) });
    }
  }
  return orphans;
}

export function validateTaskContract(text) {
  const src = String(text || '');
  const lineField = (pattern) => new RegExp(`^\\s*(?:[-*#>]+\\s*)?(?:\\*\\*)?(?:${pattern})\\b[^:,\\n]*(?:\\*\\*)?:`, 'im');
  const checks = [
    { id: 'trigger', re: lineField('trigger') },
    { id: 'inputs-outputs-services', re: lineField('inputs?(?:\\s*\\/\\s*outputs?)?|outputs?|services?') },
    { id: 'downstream-trigger', re: lineField('downstream(?:\\s+trigger)?') },
    { id: 'human-reentry', re: lineField('human\\s+re-?entry') },
    { id: 'deduplication-guard', re: lineField('dedup\\w*|deduplicat\\w*|idempoten\\w*') },
  ];
  const missing = checks.filter((c) => !c.re.test(src)).map((c) => c.id);
  return { ok: missing.length === 0, missing };
}

export function validateTriageState(text) {
  const src = String(text || '');
  const catVals = [];
  const stateVals = [];
  for (const ln of src.split(/\r?\n/)) {
    const catMatch = ln.match(/^\s*(?:[-*#>]+\s*)?(?:\*\*)?(?:category|type)(?:\*\*)?\s*:\s*(.+)$/i);
    if (catMatch) {
      for (const m of catMatch[1].matchAll(/\b(bug|enhancement)\b/gi)) catVals.push(m[1].toLowerCase());
    }
    const stMatch = ln.match(/^\s*(?:[-*#>]+\s*)?(?:\*\*)?state(?:\*\*)?\s*:\s*(.+)$/i);
    if (stMatch) {
      for (const m of stMatch[1].matchAll(/\b(needs-triage|needs-info|ready-for-agent|ready-for-human|wontfix)\b/gi)) {
        stateVals.push(m[1].toLowerCase());
      }
    }
    const lblMatch = ln.match(/^\s*(?:[-*#>]+\s*)?(?:\*\*)?labels(?:\*\*)?\s*:\s*(.+)$/i);
    if (lblMatch) {
      for (const m of lblMatch[1].matchAll(/\b(bug|enhancement)\b/gi)) catVals.push(m[1].toLowerCase());
      for (const m of lblMatch[1].matchAll(/\b(needs-triage|needs-info|ready-for-agent|ready-for-human|wontfix)\b/gi)) {
        stateVals.push(m[1].toLowerCase());
      }
    }
  }
  const categories = [...new Set(catVals)];
  const states = [...new Set(stateVals)];
  const errors = [];
  if (categories.length !== 1) errors.push(`expected exactly 1 category (bug|enhancement), found [${categories.join(', ')}]`);
  if (states.length !== 1) errors.push(`expected exactly 1 state, found [${states.join(', ')}]`);
  return { ok: errors.length === 0, categories, states, errors };
}

const args = process.argv.slice(2);
if (args[0] === 'govern-check') {
  const ps = spawnSync('ps', ['-ax', '-o', 'pid=,ppid=,rss=,command='], { encoding: 'utf8' });
  const orphans = parseOrphanProcesses(ps.stdout || '');
  const totalMb = Math.round(orphans.reduce((s, o) => s + o.ramMb, 0) * 10) / 10;
  console.log(`GOVERN-CHECK (Report-Only, Zero Auto-Kill): ${orphans.length} orphan dev/test process(es), ~${totalMb} MB RAM.`);
  for (const o of orphans) {
    console.log(`  [ORPHAN pid=${o.pid} | ${o.ramMb} MB] ${o.cmd}`);
  }
  process.exit(0);
}

if (args.includes('--self-check')) {
  const fakeOpenAi = 'sk-proj-' + 'x'.repeat(26);
  const fakeStripe = 'sk_live_' + '9'.repeat(20);
  const sample = `log line 1: key=${fakeOpenAi}\nline 2: stripe=${fakeStripe}\n`;
  const found = scanSecretsInText(sample, 'session.jsonl');
  const redacted = redactSecretsInText(sample);
  const rescan = scanSecretsInText(redacted, 'session.jsonl');
  const tcsBlocked = checkTrustedControlSurface(['src/app.ts', 'REVIEW.md'], false);
  const tcsAllowed = checkTrustedControlSurface(['src/app.ts'], false);
  const orphanCheck = parseOrphanProcesses('  4123     1  358400 node /app/node_modules/.bin/vitest\n  5001   999   50000 node server.js\n');
  const taskOk = validateTaskContract('Trigger: issue\nInputs/Outputs: diff\nDownstream: review\nHuman re-entry: merge\nIdempotency: sha');
  const taskFail = validateTaskContract('We have a downstream trigger, a service, human re-entry and dedup.');
  const triageOk = validateTriageState('Category: enhancement\nState: needs-info\n\nBody: this is not a bug.');
  const triageFail = validateTriageState('Category: bug\nState: needs-triage\nState: wontfix');

  if (found.length !== 2 || rescan.length !== 0 || tcsBlocked.ok || !tcsAllowed.ok || orphanCheck.length !== 1 || !taskOk.ok || taskFail.ok || !triageOk.ok || triageFail.ok) {
    console.error('FAIL: factory-maskara-gate self-check failed', { found, rescan, tcsBlocked, tcsAllowed, orphanCheck, taskOk, taskFail, triageOk, triageFail });
    process.exit(1);
  }
  console.log('PASS: factory-maskara-gate.mjs --self-check verified Maskara redaction, Trusted Control Surface, Task/Triage contracts & Orphan Governance.');
  process.exit(0);
}

const mode = args[0] || 'scan';
const target = args[1];
if (!target) {
  console.error('Usage: node factory-maskara-gate.mjs --self-check | govern-check | scan <path> | redact <file> | task-check <file> | triage-check <file>');
  process.exit(2);
}

const full = resolve(target);
if (!existsSync(full)) {
  console.error(`FAIL: Path not found: ${full}`);
  process.exit(1);
}

if (mode === 'task-check') {
  const res = validateTaskContract(readFileSync(full, 'utf8'));
  if (!res.ok) {
    console.error(`FAIL: Task contract missing required sections: ${res.missing.join(', ')}`);
    process.exit(1);
  }
  console.log(`PASS: Task contract in ${target} answers all 5 factory questions.`);
  process.exit(0);
}

if (mode === 'triage-check') {
  const res = validateTriageState(readFileSync(full, 'utf8'));
  if (!res.ok) {
    console.error(`FAIL: Invalid triage state: ${res.errors.join('; ')}`);
    process.exit(1);
  }
  console.log(`PASS: Triage state valid (${res.categories[0]} / ${res.states[0]}).`);
  process.exit(0);
}

if (mode === 'redact') {
  const orig = readFileSync(full, 'utf8');
  const next = redactSecretsInText(orig);
  if (orig !== next) {
    copyFileSync(full, `${full}.maskara.bak`);
    writeFileSync(full, next, 'utf8');
    console.log(`PASS: Redacted secrets in ${target} (backup saved to ${target}.maskara.bak).`);
  } else {
    console.log(`PASS: No secrets found in ${target}.`);
  }
  process.exit(0);
}

function collectFiles(p, acc = []) {
  const st = statSync(p);
  if (st.isDirectory()) {
    for (const entry of readdirSync(p)) {
      if (entry === '.git' || entry === 'node_modules' || entry.endsWith('.maskara.bak')) continue;
      collectFiles(join(p, entry), acc);
    }
  } else if (/\.(jsonl|json|log|md|txt|env|yaml|yml)$/i.test(p)) {
    acc.push(p);
  }
  return acc;
}

const files = collectFiles(full);
let totalFindings = 0;
for (const f of files) {
  const hits = scanSecretsInText(readFileSync(f, 'utf8'), f);
  for (const h of hits) {
    console.error(`FAIL [${h.severity}] ${h.ruleId} at ${h.file}:${h.line} (${h.preview} sha256=${h.sha256})`);
    totalFindings += 1;
  }
}
console.log(`SCAN COMPLETE: ${files.length} file(s) checked, ${totalFindings} finding(s).`);
process.exit(totalFindings > 0 ? 1 : 0);
