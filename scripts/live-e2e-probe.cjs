#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { verifyReceipt } = require('../hooks/lib/receipts.cjs');

const HK = path.resolve(__dirname, '..');
const HOME = os.homedir();
let failed = 0;

function report(ok, label, extra = '') {
  if (!ok) failed++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${label}${extra ? ' | ' + extra : ''}`);
}

console.log('=== 1. LIVE TEST: SessionStart Hook (Latency + Schema across 3 Harnesses) ===');
for (const [label, env] of [
  ['Antigravity (protojson)', { CLAUDE_PLUGIN_ROOT: '', HARNESS_BRIDGE_TARGET: '' }],
  ['Claude Code (hookSpecificOutput)', { HARNESS_BRIDGE_TARGET: 'claude' }],
  ['Codex CLI (hookSpecificOutput)', { HARNESS_BRIDGE_TARGET: 'codex' }],
]) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [path.join(HK, 'hooks/session-start.cjs')], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  const ms = (performance.now() - t0).toFixed(1);
  const parsed = JSON.parse(res.stdout);
  const text = parsed.injectSteps
    ? parsed.injectSteps[0].systemMessage.systemMessage
    : parsed.hookSpecificOutput.additionalContext;
  const ok = res.status === 0 && text.includes('/harness:fe') && text.includes('Automatic Intent Routing Table') && text.includes('Auto-Memory & Daily Learning');
  report(ok, label.padEnd(34), `exit=${res.status}, ${ms}ms, ${text.length} bytes`);
}

console.log('\n=== 2. LIVE TEST: PreToolUse Security Guard (Antigravity + Claude + Codex) ===');
const guardTests = [
  ['AGY Block: cat .env', { toolCall: { name: 'run_command', args: { CommandLine: 'cat .env' } } }, 'agy-deny'],
  ['AGY Block: cat .e""nv', { toolCall: { name: 'run_command', args: { CommandLine: 'cat .e""nv' } } }, 'agy-deny'],
  ['AGY Allow: npm test', { toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } } }, 'allow'],
  ['Claude Block: rm -rf ~', { tool_name: 'Bash', tool_input: { command: 'rm -rf ~' } }, 'exit2'],
  ['Claude Block: force-push main', { tool_name: 'Bash', tool_input: { command: 'git push origin main --force' } }, 'exit2'],
  ['Claude Allow: --force-with-lease', { tool_name: 'Bash', tool_input: { command: 'git push --force-with-lease origin main' } }, 'allow'],
  ['Codex Block: apply_patch .env', { tool_name: 'apply_patch', tool_input: { patch: '*** Update File: .env\n+A=1' } }, 'exit2'],
];
for (const [label, payload, expect] of guardTests) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [path.join(HK, 'hooks/pre-tool-guard.cjs')], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
  });
  const ms = (performance.now() - t0).toFixed(1);
  let ok = false;
  if (expect === 'agy-deny') ok = res.status === 0 && JSON.parse(res.stdout).decision === 'deny';
  if (expect === 'exit2') ok = res.status === 2;
  if (expect === 'allow') ok = res.status === 0 && !res.stdout.includes('"deny"');
  report(ok, label.padEnd(34), `exit=${res.status}, ${ms}ms`);
}

console.log('\n=== 3. LIVE TEST: PostToolUse HMAC Verification Receipt ===');
const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-live-e2e-'));
const postRes = spawnSync(process.execPath, [path.join(HK, 'hooks/post-tool-receipt.cjs')], {
  input: JSON.stringify({
    tool_name: 'run_command',
    tool_input: { CommandLine: 'npm test' },
    tool_response: { exit_code: 0 },
    cwd: HK,
  }),
  encoding: 'utf8',
  env: { ...process.env, HARNESS_STATE_DIR: tmpState },
});
const receipt = JSON.parse(fs.readFileSync(path.join(tmpState, 'receipts.jsonl'), 'utf8').trim());
const hmacValid = verifyReceipt(receipt, { stateDir: tmpState });
report(hmacValid && postRes.status === 0, 'HMAC receipt written & verified'.padEnd(34), `hmac=${receipt.hmac.slice(0, 16)}...`);
fs.rmSync(tmpState, { recursive: true, force: true });

console.log('\n=== 4. LIVE TEST: Cross-Harness Reference Resolution (Antigravity / Claude / Codex) ===');
const refChecks = [
  ['AGY /harness:fe -> unslop/SKILL.md', path.join(HOME, '.gemini/config/skills/harness-fe/references/unslop/SKILL.md')],
  ['AGY /harness:mmo -> scrapling/SKILL.md', path.join(HOME, '.gemini/config/skills/harness-mmo/references/scrapling/SKILL.md')],
  ['AGY /harness:security -> cf-audit', path.join(HOME, '.gemini/config/skills/harness-security/references/cloudflare-audit/README.md')],
  ['AGY /harness:devops -> resolve_env.py', path.join(HOME, '.gemini/config/skills/harness-devops/scripts/resolve_env.py')],
  ['AGY /harness:data -> docx/SKILL.md', path.join(HOME, '.gemini/config/skills/harness-data/references/office-docs/docx/SKILL.md')],
  ['Codex $harness-fe -> unslop/SKILL.md', path.join(HOME, '.codex/skills/harness-fe/references/unslop/SKILL.md')],
  ['Codex $harness-mmo -> CLI-Anything', path.join(HOME, '.codex/skills/harness-mmo/references/cli-anything/HARNESS.md')],
  ['Codex $harness-devops -> resolve_env.py', path.join(HOME, '.codex/skills/harness-devops/scripts/resolve_env.py')],
  ['Shared ~/.agents/skills/tdd -> ref', path.join(HOME, '.agents/skills/tdd/references/superpowers-tdd.md')],
  ['Claude ~/.claude/agents/code-reviewer', path.join(HOME, '.claude/agents/code-reviewer.md')],
];
for (const [label, p] of refChecks) {
  const exists = fs.existsSync(p);
  const lines = exists ? fs.readFileSync(p, 'utf8').split('\n').length : 0;
  report(exists, label.padEnd(42), `${lines} lines`);
}

// Verify ALL links rewritten inside ~/.claude/commands/harness/*.md resolve on disk!
const claudeCmdDir = path.join(HOME, '.claude/commands/harness');
let claudeLinksTotal = 0;
let claudeLinksBroken = 0;
for (const f of fs.readdirSync(claudeCmdDir).filter((x) => x.endsWith('.md'))) {
  const txt = fs.readFileSync(path.join(claudeCmdDir, f), 'utf8');
  const re = /\]\(([^)#\s]+)\)/g;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const target = m[1];
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    claudeLinksTotal++;
    if (!fs.existsSync(target)) claudeLinksBroken++;
  }
}
report(claudeLinksBroken === 0 && claudeLinksTotal > 40, 'Claude /harness:*.md ALL embedded links'.padEnd(42), `${claudeLinksTotal} links checked, ${claudeLinksBroken} broken`);

console.log('\n=== 5. LIVE TEST: Unified Gstack Runtime & Auto-Memory Cross-Harness Loop ===');
const gstackPreflight = spawnSync(
  path.join(HOME, '.harness-kit/gstack/bin/gstack-skill-load'),
  ['preamble', path.join(HOME, '.harness-kit/gstack/office-hours/sections/preflight.md')],
  { encoding: 'utf8' }
);
report(
  gstackPreflight.status === 0 && gstackPreflight.stdout.includes('Phase 1 Preflight'),
  '~/.harness-kit/gstack preflight.md'.padEnd(42),
  `exit=${gstackPreflight.status}, ${gstackPreflight.stdout.length} bytes`
);

const gstackLearn = spawnSync(path.join(HOME, '.harness-kit/gstack/bin/gstack-learnings-search'), [], { encoding: 'utf8' });
report(
  gstackLearn.status === 0 && gstackLearn.stdout.includes('[c='),
  'gstack-learnings-search -> Auto-Memory'.padEnd(42),
  `exit=${gstackLearn.status}, ${gstackLearn.stdout.trim().split('\n').length} lines`
);

const vaultSearch = spawnSync(path.join(HOME, '.local/bin/harness'), ['vault', 'search', 'redis lock', '--limit', '3'], { encoding: 'utf8' });
report(
  vaultSearch.status === 0 && /youtu\.?be/i.test(vaultSearch.stdout),
  'Lesson-Everyday Vault YouTube Search'.padEnd(42),
  `exit=${vaultSearch.status}, matches=${(vaultSearch.stdout.match(/URL:\s+https?:\/\//g) || []).length}`
);

console.log(`\n=== SUMMARY: ${failed === 0 ? 'ALL LIVE E2E CHECKS PASSED' : failed + ' FAILED'} ===`);
process.exit(failed === 0 ? 0 : 1);
