'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { verifyKit } = require('../scripts/verify-kit.cjs');
const { verifySkillLinks } = require('../scripts/verify-refs.cjs');

test('Harness Kit integrity passes (11 workflows, 9 domains, 14 core skills, 14 agents, CORE.md)', () => {
  const res = verifyKit();
  assert.equal(res.ok, true, `Kit verification errors: ${res.errors.join('; ')}`);
  assert.equal(res.agentCount, 14);
  // 11 workflows + 9 domains + 14 core skills = 34
  assert.equal(res.skillCount, 34);
});

test('All SKILL.md entrypoint relative links resolve on disk (0 broken links)', () => {
  const res = verifySkillLinks();
  assert.equal(res.ok, true, `Broken SKILL.md links: ${res.broken.join('; ')}`);
  assert.ok(res.checkedFiles >= 34);
});

test('SessionStart hook emits Antigravity protojson by default and Claude/Codex hookSpecificOutput when bridged', () => {
  const hookBin = path.resolve(__dirname, '../hooks/session-start.cjs');

  const agyRes = spawnSync(process.execPath, [hookBin], { encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: '', HARNESS_BRIDGE_TARGET: '' } });
  assert.equal(agyRes.status, 0);
  const agyJson = JSON.parse(agyRes.stdout);
  assert.ok(Array.isArray(agyJson.injectSteps));
  assert.match(agyJson.injectSteps[0].systemMessage.systemMessage, /\/harness:init/);
  assert.match(agyJson.injectSteps[0].systemMessage.systemMessage, /\/harness:fe/);

  const codexRes = spawnSync(process.execPath, [hookBin], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: '/fake/claude', HARNESS_BRIDGE_TARGET: 'codex' },
  });
  assert.equal(codexRes.status, 0);
  const codexJson = JSON.parse(codexRes.stdout);
  assert.equal(codexJson.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(codexJson.hookSpecificOutput.additionalContext, /HarnessKit v4\.0/);
});
