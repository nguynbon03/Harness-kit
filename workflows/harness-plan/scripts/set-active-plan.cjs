#!/usr/bin/env node
/**
 * Update or query Harness Kit session state with the active plan path (locked atomic RMW, repo/worktree-scoped).
 *
 * Usage:
 *   node workflows/harness-plan/scripts/set-active-plan.cjs <plan-path>
 *   node workflows/harness-plan/scripts/set-active-plan.cjs --get [cwd]
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { resolveStateDir } = require('../../../scripts/pack-manager.cjs');
const {
  withMemoryLock,
  deriveProjectScope,
  assertNotSymlink,
  writeFileAtomic,
} = require('../../../scripts/memory-engine.cjs');
const { resolveCanonicalRepoRoot } = require('../../../hooks/lib/turn-state.cjs');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const arg = process.argv[2];
if (!arg || arg === '-h' || arg === '--help') {
  console.log('Usage: node workflows/harness-plan/scripts/set-active-plan.cjs <plan-path>');
  console.log('       node workflows/harness-plan/scripts/set-active-plan.cjs --get [cwd]');
  console.log('Example: node workflows/harness-plan/scripts/set-active-plan.cjs docs/plans/2026-feature/plan.md');
  process.exit(arg ? 0 : 1);
}

const stateDir = path.join(resolveStateDir(), 'state');
const stateFile = path.join(stateDir, 'active-plan.json');

function readPlanStateSafe(filePath) {
  assertNotSymlink(path.dirname(filePath));
  assertNotSymlink(filePath);
  if (!fs.existsSync(filePath)) return {};
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

function sanitizePlanEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.activePlan !== 'string' || !raw.activePlan || /[\r\n\0]/.test(raw.activePlan)) return null;
  return {
    activePlan: raw.activePlan,
    cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : 'default',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

if (arg === '--get') {
  try {
    const queryCwd = process.argv[3] ? path.resolve(process.argv[3]) : process.cwd();
    const repoRoot = resolveCanonicalRepoRoot(queryCwd);
    const scope = deriveProjectScope(repoRoot);
    const parsed = readPlanStateSafe(stateFile);
    if (
      parsed.byScope &&
      typeof parsed.byScope === 'object' &&
      !Array.isArray(parsed.byScope) &&
      Object.hasOwn(parsed.byScope, scope)
    ) {
      const scoped = sanitizePlanEntry(parsed.byScope[scope]);
      if (scoped) {
        console.log(scoped.activePlan);
        process.exit(0);
      }
    }
    const legacyTop = sanitizePlanEntry(parsed);
    if (legacyTop && legacyTop.cwd && resolveCanonicalRepoRoot(legacyTop.cwd) === repoRoot) {
      console.log(legacyTop.activePlan);
      process.exit(0);
    }
    process.exit(1);
  } catch (err) {
    console.error(`Failed to read active plan state: ${err.message}`);
    process.exit(1);
  }
}

if (arg.startsWith('-')) {
  console.error(`Unknown flag: ${arg}. Use --help, --get [cwd], or pass <plan-path>.`);
  process.exit(1);
}
if (/[\r\n\0]/.test(arg)) {
  console.error('Invalid plan path containing control characters.');
  process.exit(1);
}

const absolutePlan = path.resolve(arg);
const cwd = process.cwd();
const repoRoot = resolveCanonicalRepoRoot(cwd);
const scope = deriveProjectScope(repoRoot);

try {
  assertNotSymlink(stateDir);
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(stateDir, 0o700); } catch {}

  withMemoryLock(stateDir, () => {
    let current = {};
    try {
      current = readPlanStateSafe(stateFile);
    } catch (e) {
      if (/symlink/i.test(String(e.message || ''))) throw e;
      current = {};
    }

    const prevByScope = Object.create(null);
    if (current.byScope && typeof current.byScope === 'object' && !Array.isArray(current.byScope)) {
      for (const [k, v] of Object.entries(current.byScope)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        const clean = sanitizePlanEntry(v);
        if (clean) prevByScope[k] = clean;
      }
    }

    // Backwards-compatible migration: preserve pre-v5.0 single top-level entry under its repo scope
    if (typeof current.activePlan === 'string' && current.activePlan && typeof current.cwd === 'string' && current.cwd) {
      const legacyScope = deriveProjectScope(resolveCanonicalRepoRoot(current.cwd));
      if (!FORBIDDEN_KEYS.has(legacyScope) && !Object.prototype.hasOwnProperty.call(prevByScope, legacyScope)) {
        const legacyEntry = sanitizePlanEntry(current);
        if (legacyEntry) prevByScope[legacyScope] = legacyEntry;
      }
    }

    const entry = {
      activePlan: absolutePlan,
      cwd: repoRoot,
      sessionId: process.env.CK_SESSION_ID || process.env.HARNESS_SESSION_ID || 'default',
      updatedAt: new Date().toISOString(),
    };
    prevByScope[scope] = entry;

    const sorted = Object.entries(prevByScope)
      .sort((a, b) => (Date.parse((b[1] && b[1].updatedAt) || '') || 0) - (Date.parse((a[1] && a[1].updatedAt) || '') || 0))
      .slice(0, 32);

    const boundedByScope = Object.create(null);
    for (const [k, v] of sorted) boundedByScope[k] = v;

    const next = {
      ...entry,
      byScope: boundedByScope,
    };

    writeFileAtomic(stateFile, JSON.stringify(next, null, 2) + '\n', 0o600);
  });

  console.log(`Active plan set to: ${absolutePlan} (scope: ${scope})`);
} catch (err) {
  console.error(`Failed to update active plan state: ${err.message}`);
  process.exit(1);
}
