'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyKit } = require('../scripts/verify-kit.cjs');

test('Harness Kit integrity passes (skills, workflows, agents, CORE.md)', () => {
  const res = verifyKit();
  assert.equal(res.ok, true, `Kit verification errors: ${res.errors.join('; ')}`);
  assert.equal(res.agentCount, 6);
  // 8 workflows + 7 core skills + 6 pack skills = 21
  assert.equal(res.skillCount, 21);
});
