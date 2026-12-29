#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { verifyReceipt } = require('../hooks/lib/receipts.cjs');
const { checkAntigravityPluginHooks } = require('./doctor.cjs');

const HK = path.resolve(__dirname, '..');
const HOME = os.homedir();
const BRIDGE = path.join(HK, 'hooks', 'bridge.cjs');
let failed = 0;

function report(ok, label, extra = '') {
  if (!ok) failed++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${label}${extra ? ' | ' + extra : ''}`);
}

console.log('=== 1. LIVE TEST: SessionStart Hook via bridge.cjs (Schema, Absolute Links, Size Budget) ===');
for (const [label, target] of [
  ['Antigravity (protojson)', 'antigravity'],
  ['Claude Code (hookSpecificOutput)', 'claude'],
  ['Codex CLI (hookSpecificOutput)', 'codex'],
]) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [BRIDGE, target, 'session-start'], {
    input: JSON.stringify({ cwd: HK }),
    encoding: 'utf8',
  });
  const ms = (performance.now() - t0).toFixed(1);
  const parsed = JSON.parse(res.stdout);
  const text = parsed.injectSteps
    ? parsed.injectSteps[0].systemMessage.systemMessage
    : parsed.hookSpecificOutput.additionalContext;
  const noRelRefs = !text.includes('](references/') && !text.includes('`workflows/') && !text.includes('`skills/domains/');
  const underBudget = text.length < 10000;
  const ok = res.status === 0 && noRelRefs && underBudget &&
    text.includes('/harness:fe') && text.includes('Automatic Intent Routing Table') && text.includes('Auto-Memory & Daily Learning');
  report(ok, label.padEnd(36), `exit=${res.status}, ${ms}ms, ${text.length}c, relLinks=${noRelRefs ? '0' : 'BROKEN'}`);
}

console.log('\n=== 2. LIVE TEST: PreToolUse Security Guard via bridge.cjs (Antigravity + Claude + Codex) ===');
const guardTests = [
  ['AGY Block: cat .env', 'antigravity', { toolCall: { name: 'run_command', args: { CommandLine: 'cat .env' } } }, 'agy-deny'],
  ['AGY Block: cat .e""nv', 'antigravity', { toolCall: { name: 'run_command', args: { CommandLine: 'cat .e""nv' } } }, 'agy-deny'],
  ['AGY Block: malformed JSON fail-closed', 'antigravity', '{broken json', 'agy-deny'],
  ['AGY Allow: npm test ({} protojson)', 'antigravity', { toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } } }, 'agy-allow'],
  ['Claude Block: rm -rf build ~', 'claude', { tool_name: 'Bash', tool_input: { command: 'rm -rf build ~' } }, 'exit2'],
  ['Claude Block: git -C r push -f main', 'claude', { tool_name: 'Bash', tool_input: { command: 'git -C r push -f origin main' } }, 'exit2'],
  ['Claude Allow: --force-with-lease', 'claude', { tool_name: 'Bash', tool_input: { command: 'git push --force-with-lease origin main' } }, 'allow'],
  ['Codex Block: apply_patch via command', 'codex', { tool_name: 'apply_patch', tool_input: { command: '*** Update File: .env\n+A=1' } }, 'exit2'],
];
for (const [label, target, payload, expect] of guardTests) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [BRIDGE, target, 'pre-tool'], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
  });
  const ms = (performance.now() - t0).toFixed(1);
  let ok = false;
  if (expect === 'agy-deny') ok = res.status === 0 && JSON.parse(res.stdout).decision === 'deny';
  if (expect === 'agy-allow') ok = res.status === 0 && res.stdout.trim() === '{}';
  if (expect === 'exit2') ok = res.status === 2;
  if (expect === 'allow') ok = res.status === 0 && !res.stdout.includes('"deny"');
  report(ok, label.padEnd(38), `exit=${res.status}, ${ms}ms`);
}

console.log('\n=== 3. LIVE TEST: PostToolUse + Stop Deferred Receipts & Failure DNA (AGY + Claude + Codex) ===');
const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-live-e2e-'));
const transcriptFile = path.join(tmpState, 'transcript.jsonl');
const testEnv = { ...process.env, NODE_ENV: 'test', HARNESS_STATE_DIR: tmpState, HARNESS_TEST_TRANSCRIPT_ROOT: tmpState };

// 3a. Antigravity deferred transcript resolution: fail (exit 1) -> pass (exit 0) + background RUNNING ignored
const agyPost1 = spawnSync(process.execPath, [BRIDGE, 'antigravity', 'post-tool'], {
  input: JSON.stringify({
    conversationId: 'e2e-agy',
    transcriptPath: transcriptFile,
    stepIdx: 10,
    cwd: HK,
    toolCall: { id: 'tc-1', name: 'run_command', args: { CommandLine: 'npm test' } },
  }),
  encoding: 'utf8',
  env: testEnv,
});
// Simulate backgrounded RUNNING command on step 11 (must NEVER produce a receipt)
spawnSync(process.execPath, [BRIDGE, 'antigravity', 'post-tool'], {
  input: JSON.stringify({
    conversationId: 'e2e-agy',
    transcriptPath: transcriptFile,
    stepIdx: 11,
    cwd: HK,
    toolCall: { id: 'tc-bg', name: 'run_command', args: { CommandLine: 'npm test' } },
  }),
  encoding: 'utf8',
  env: testEnv,
});
fs.writeFileSync(transcriptFile, [
  JSON.stringify({ step_index: 10, status: 'DONE', exit_code: 1, content: 'AssertionError: boom' }),
  JSON.stringify({ step_index: 11, status: 'RUNNING', content: 'Tool is running as a background task' }),
].join('\n') + '\n');

const agyStop1 = spawnSync(process.execPath, [BRIDGE, 'antigravity', 'stop'], {
  input: JSON.stringify({ conversationId: 'e2e-agy', cwd: HK, hookEventName: 'Stop' }),
  encoding: 'utf8',
  env: testEnv,
});
fs.appendFileSync(transcriptFile, JSON.stringify({ step_index: 12, status: 'DONE', exit_code: 0, content: 'All passed' }) + '\n');
const agyPost2 = spawnSync(process.execPath, [BRIDGE, 'antigravity', 'post-tool'], {
  input: JSON.stringify({
    conversationId: 'e2e-agy',
    transcriptPath: transcriptFile,
    stepIdx: 12,
    cwd: HK,
    toolCall: { id: 'tc-2', name: 'run_command', args: { CommandLine: 'npm test' } },
  }),
  encoding: 'utf8',
  env: testEnv,
});

const agyReceipts = fs.readFileSync(path.join(tmpState, 'receipts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const agyExps = fs.readFileSync(path.join(tmpState, 'memory', 'experiences.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
report(
  agyPost1.stdout.trim() === '{}' &&
  agyStop1.stdout.trim() === '{"decision":""}' &&
  agyPost2.stdout.trim() === '{}' &&
  agyReceipts.length === 2 &&
  agyReceipts[0].exitCode === 1 &&
  agyReceipts[1].exitCode === 0 &&
  agyReceipts.every((r) => verifyReceipt(r, { stateDir: tmpState })) &&
  agyExps.some((e) => e.kind === 'failure-dna'),
  'AGY PostToolUse+Stop receipts & DNA'.padEnd(38),
  `receipts=${agyReceipts.length} (RUNNING skipped), dna=${agyExps.length}`
);

// 3b. Claude Code PostToolUseFailure -> PostToolUse Bash object
const claudeFail = spawnSync(process.execPath, [BRIDGE, 'claude', 'post-tool'], {
  input: JSON.stringify({
    session_id: 'e2e-claude',
    tool_name: 'Bash',
    tool_use_id: 'tu-c1',
    tool_input: { command: 'npx vitest' },
    error: 'Exit code 1\nFAIL src/a.test.ts',
    cwd: HK,
  }),
  encoding: 'utf8',
  env: testEnv,
});
const claudePass = spawnSync(process.execPath, [BRIDGE, 'claude', 'post-tool'], {
  input: JSON.stringify({
    session_id: 'e2e-claude',
    tool_name: 'Bash',
    tool_use_id: 'tu-c2',
    tool_input: { command: 'npx vitest' },
    tool_response: { stdout: 'PASS', stderr: '', interrupted: false, isImage: false },
    cwd: HK,
  }),
  encoding: 'utf8',
  env: testEnv,
});
const allReceipts = fs.readFileSync(path.join(tmpState, 'receipts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
report(
  claudeFail.status === 0 && claudePass.status === 0 && allReceipts.length === 4 &&
  allReceipts[2].exitCode === 1 && allReceipts[3].exitCode === 0,
  'Claude PostToolUseFailure + Bash pass'.padEnd(38),
  `total receipts=${allReceipts.length}`
);

// 3c. Codex Exit code: N format
const codexRes = spawnSync(process.execPath, [BRIDGE, 'codex', 'post-tool'], {
  input: JSON.stringify({
    session_id: 'e2e-codex',
    tool_name: 'exec_command',
    tool_use_id: 'tu-x1',
    tool_input: { command: 'python3 -m pytest' },
    tool_response: 'Exit code: 0\n2 passed in 0.4s',
    cwd: HK,
  }),
  encoding: 'utf8',
  env: testEnv,
});
const afterCodex = fs.readFileSync(path.join(tmpState, 'receipts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
report(
  codexRes.status === 0 && afterCodex.length === 5 && afterCodex[4].exitCode === 0,
  'Codex Exit code: N receipt'.padEnd(38),
  `total receipts=${afterCodex.length}`
);

// 3d. hooks.json schema check
const hjCheck = checkAntigravityPluginHooks(path.join(HK, 'hooks.json'), HK);
report(hjCheck.ok, 'hooks.json bridge schema check'.padEnd(38), hjCheck.detail);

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

console.log('\n=== 5. LIVE TEST: Unified Gstack Runtime, Auto-Memory & Vault Loop ===');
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
