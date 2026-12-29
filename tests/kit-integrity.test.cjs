'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { verifyKit, scanStaleUnprefixedCommands } = require('../scripts/verify-kit.cjs');
const { verifySkillLinks } = require('../scripts/verify-refs.cjs');

test('Stale unprefixed command scanner catches bare commands & table cells while allowing /build/ dir paths and /harness:*', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-scan-'));
  const sample = path.join(tmp, 'sample.md');
  fs.writeFileSync(sample, [
    'Good: /harness:build and /harness:review and docs/plans/plan.md and `/build/` and `/plan/*`',
    'Bad1: run `/review` before `/ship`',
    'Bad2: |/plan| and >/fix',
  ].join('\n'));
  const errs = [];
  scanStaleUnprefixedCommands(sample, 'sample.md', errs);
  assert.equal(errs.length, 4, `Expected 4 hits, got: ${errs.join('; ')}`);
  assert.match(errs[0], /\/review/);
  assert.match(errs[1], /\/ship/);
  assert.match(errs[2], /\/plan/);
  assert.match(errs[3], /\/fix/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('Harness Kit integrity passes (11 workflows, 9 domains, 14 core skills, 14 agents, <=8000c Layer-1, 0 stale prefixes, synced versions)', () => {
  const res = verifyKit();
  assert.equal(res.ok, true, `Kit verification errors: ${res.errors.join('; ')}`);
  assert.equal(res.agentCount, 14);
  assert.equal(res.skillCount, 34);
  assert.ok(res.layer1Chars > 1000 && res.layer1Chars <= 8000, `Unexpected Layer-1 budget: ${res.layer1Chars}`);
});

test('All SKILL.md entrypoint relative links resolve on disk (0 broken links)', () => {
  const res = verifySkillLinks();
  assert.equal(res.ok, true, `Broken SKILL.md links: ${res.broken.join('; ')}`);
  assert.ok(res.checkedFiles >= 34);
});

test('SessionStart hook emits Antigravity protojson by default and Claude/Codex hookSpecificOutput when bridged', () => {
  const hookBin = path.resolve(__dirname, '../hooks/session-start.cjs');

  const agyRes = spawnSync(process.execPath, [hookBin], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: '', HARNESS_BRIDGE_TARGET: '' },
  });
  assert.equal(agyRes.status, 0);
  const agyJson = JSON.parse(agyRes.stdout);
  assert.ok(Array.isArray(agyJson.injectSteps));
  const agyMsg = agyJson.injectSteps[0].systemMessage.systemMessage;
  assert.match(agyMsg, /HarnessKit v5\.0/);
  assert.match(agyMsg, /5-Angle Consultant/);
  assert.match(agyMsg, /Deep-Ref Fan-Out/);
  assert.match(agyMsg, /Auto-Active MCPs: harness.*graphify/);
  assert.match(agyMsg, /\/harness:init/);
  assert.match(agyMsg, /\/harness:fe/);
  assert.match(agyMsg, /Auto-Memory & Daily Learning/);
  assert.match(agyMsg, /never pause waiting for human/i);

  const codexRes = spawnSync(process.execPath, [hookBin], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: '/fake/claude', HARNESS_BRIDGE_TARGET: 'codex' },
  });
  assert.equal(codexRes.status, 0);
  const codexJson = JSON.parse(codexRes.stdout);
  assert.equal(codexJson.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(codexJson.hookSpecificOutput.additionalContext, /HarnessKit v5\.0/);
  assert.match(codexJson.hookSpecificOutput.additionalContext, /Auto-Memory & Daily Learning/);

  const coreMd = fs.readFileSync(path.resolve(__dirname, '../rules/CORE.md'), 'utf8');
  assert.match(coreMd, /## 9\. Multi-Angle Product Consultant/);
  assert.match(coreMd, /## 10\. Deep-Reference Fan-Out/);
  assert.match(coreMd, /deduplicate against `docs\/CHERRY_PICK_MATRIX\.md`/);
});
