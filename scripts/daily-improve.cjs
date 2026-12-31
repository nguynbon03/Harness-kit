#!/usr/bin/env node
'use strict';

/**
 * daily-improve.cjs — Actionable Daily Continuous Improvement & Lesson-to-Enforcement Engine.
 *
 * Implements Lauren Tan's (@poteto) Inverse Pyramid of Trust & /correct + /no-prose + /meditate
 * as a deterministic executable command (`harness improve [dir] [--json] [--apply-dream] [--strict]`):
 *
 *   1. Audits/compacts Auto-Memory via `dreamMemory({ dryRun: !applyDream })` BEFORE scoring lessons/failures
 *      so `--apply-dream` reports fresh post-compaction ground truth.
 *   2. Runs live Agent-Memory Hygiene Gate (`pstack-hygiene-gate.mjs`) on target repo with scrubbed child env
 *      and fail-closed error handling.
 *   3. Audits Auto-Memory lessons for Enforcement Coverage (`enforcedBy`) & escalates repeated (2x+)
 *      unenforced prose lessons into Inverse Trust Pyramid actions (L1 Arch -> L2 Types -> L3 Lint -> L4 Test/Hook).
 *   4. Audits repo-scoped non-ephemeral Failure DNA (honoring consolidated `resolutions` weights >= 2x).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const {
  ensureSeeded,
  resolveMemoryDir,
  deriveProjectScope,
  dreamMemory,
  redactSecrets,
} = require('./memory-engine.cjs');

const ROOT = path.resolve(__dirname, '..');
const HYGIENE_GATE = path.join(ROOT, 'skills', 'core', 'verification-gate', 'scripts', 'pstack-hygiene-gate.mjs');
const SECRET_ENV_RE = /(?:API_KEY|TOKEN|SECRET|PASSWORD|PRIVATE_KEY|COOKIE|SESSION|^AWS_|^GITHUB_|^GH_|^OPENAI_|^ANTHROPIC_|^GEMINI_|^GOOGLE_API|^NODE_OPTIONS$|^BASH_ENV$|^ENV$|^LD_PRELOAD$|^DYLD_)/i;

// Known live Harness Kit enforcement mechanisms referenced in lessons (detected even on legacy lessons lacking explicit enforcedBy)
const KNOWN_RUNTIME_ENFORCERS = [
  { re: /\b(?:poteto-guards|block-sleep)\b/i, id: 'hook:poteto-guards' },
  { re: /\b(?:pstack-hygiene-gate)\b/i, id: 'gate:pstack-hygiene-gate' },
  { re: /\b(?:url-fetch-cascade|Silent-Recon-Law)\b/i, id: 'hook:silent-recon-law' },
  { re: /\b(?:orca-tui-guard|--surface\s+terminal)\b/i, id: 'hook:orca-tui-guard' },
  { re: /\b(?:harness\s+inventory|check-drift)\b/i, id: 'gate:inventory-drift' },
  { re: /\b(?:harness\s+absorb-audit|absorb-check|ABSORB_MANIFEST)\b/i, id: 'gate:absorb-audit' },
  { re: /\b(?:verify-refs\.cjs|verify-kit\.cjs)\b/i, id: 'gate:verify-refs' },
  { re: /\b(?:pre-tool-guard|block-no-verify|config-protection)\b/i, id: 'hook:pre-tool-guard' },
  { re: /\b(?:stop-handoff|HMAC|receipts\.cjs)\b/i, id: 'hook:stop-hmac-gate' },
  { re: /\b(?:harness\s+gate\s+(?:fe|be|db|devops|security|mmo|growth|data|ai|all))\b/i, id: 'gate:domain-gates' },
  { re: /\b(?:harness\s+memory\s+learn|memory-engine\.cjs)\b/i, id: 'script:memory-engine' },
];

function sanitizeOut(text, maxLen = 220) {
  return redactSecrets(String(text || ''))
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1F\x7F-\x9F\p{Cf}\u{E0000}-\u{E007F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function posixSingleQuote(str) {
  return `'${sanitizeOut(str, 200).replace(/'/g, `'\\''`)}'`;
}

function buildScrubbedChildEnv() {
  const clean = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (SECRET_ENV_RE.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

function assertSafeTargetDir(rawDir) {
  const resolved = path.resolve(rawDir || process.cwd());
  if (!fs.existsSync(resolved)) {
    throw new Error(`Target directory does not exist: ${sanitizeOut(rawDir, 120)}`);
  }
  const real = fs.realpathSync(resolved);
  const st = fs.statSync(real);
  if (!st.isDirectory()) {
    throw new Error(`Target path is not a directory: ${sanitizeOut(rawDir, 120)}`);
  }
  const parsedRoot = path.parse(real).root;
  const homeReal = fs.realpathSync(os.homedir());
  if (real === parsedRoot || real === homeReal || homeReal.startsWith(real + path.sep)) {
    throw new Error(`Refusing broad root/home target directory: ${sanitizeOut(real, 120)}`);
  }
  const sensHit = isSensitivePath(real);
  if (sensHit) {
    throw new Error(`Blocked sensitive target directory: ${sanitizeOut(sensHit, 120)}`);
  }
  return real;
}

function readJsonlSafe(filePath) {
  if (!fs.existsSync(filePath)) return [];
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) return [];
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      try {
        const parsed = JSON.parse(t);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.push(parsed);
        }
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

function inferEnforcement(lesson) {
  if (lesson && typeof lesson.enforcedBy === 'string' && lesson.enforcedBy.trim()) {
    return sanitizeOut(lesson.enforcedBy, 120);
  }
  const combined = `${lesson?.trigger || ''} ${lesson?.rule || ''}`;
  for (const m of KNOWN_RUNTIME_ENFORCERS) {
    if (m.re.test(combined)) return m.id;
  }
  return '';
}

function classifyTrustLadder(text) {
  const s = String(text || '').toLowerCase();
  if (/\b(?:duplicate|legacy|migration|boundary|layer|architecture|canonical|delete|remove|import)\b/.test(s)) {
    return {
      level: 'L1_ARCHITECTURE',
      action: 'Eliminate duplicate/legacy path or enforce module boundary so wrong code cannot be imported.',
    };
  }
  if (/\b(?:type|schema|zod|validation|null|undefined|enum|contract|payload|json)\b/.test(s)) {
    return {
      level: 'L2_TYPES_SCHEMA',
      action: 'Encode invariant in strict TypeScript/JSON schema types so invalid states fail compile/parse.',
    };
  }
  if (/\b(?:lint|eslint|ast-grep|format|comment|todo|suppress|style|prose|agents\.md|claude\.md)\b/.test(s)) {
    return {
      level: 'L3_LINT_GATE',
      action: 'Add a deterministic lint rule or gate check (whose error names the exact replacement) and delete prose.',
    };
  }
  if (/\b(?:hook|pretooluse|sleep|security|secret|credential|shell|command|git|push|commit|test|race|idempoten|retry)\b/.test(s)) {
    return {
      level: 'L4_TEST_HOOK',
      action: 'Add a regression unit test and/or PreToolUse/PostToolUse hook guard with exit-0 verification.',
    };
  }
  return {
    level: 'L3_LINT_GATE',
    action: 'Promote recurring prose rule into a deterministic check/test via `/harness:retro` + `pstack /correct`.',
  };
}

function runHygieneScan(targetDir) {
  try {
    const stdout = execFileSync(process.execPath, [HYGIENE_GATE, targetDir, '--json'], {
      cwd: targetDir,
      env: buildScrubbedChildEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Malformed JSON object from pstack-hygiene-gate');
    }
    return parsed;
  } catch (err) {
    return {
      ok: false,
      error: sanitizeOut(err.stderr || err.message, 200),
      scannedCodeFiles: 0,
      scannedProseFiles: 0,
      totalFindings: 0,
      byRule: {
        SUPPRESSION_NO_REASON: 0,
        ORPHAN_TODO_WORKAROUND: 0,
        AGENT_PROSE_BLOAT: 0,
        PATTERN_FRAGMENTATION: 0,
      },
      findings: [],
    };
  }
}

function runDailyImprove(rawTargetDir, opts = {}) {
  const targetDir = assertSafeTargetDir(rawTargetDir || process.cwd());
  const memOpts = opts.memoryDir ? { memoryDir: opts.memoryDir } : {};
  ensureSeeded(memOpts);
  const memDir = resolveMemoryDir(memOpts);
  const scope = deriveProjectScope(targetDir);

  // 1. Run Memory Dream consolidation FIRST so `--apply-dream` reports fresh post-compaction state
  let dream = null;
  try {
    dream = dreamMemory({ ...memOpts, dryRun: !opts.applyDream });
  } catch (err) {
    dream = { error: sanitizeOut(err.message, 160) };
  }

  // 2. Live Agent-Memory Hygiene Gate (scrubbed env, fail-closed error tracking)
  const hygiene = runHygieneScan(targetDir);

  // 3. Auto-Memory Enforcement Coverage & Escalation Audit
  const allLessons = readJsonlSafe(path.join(memDir, 'lessons.jsonl'));
  const scopedLessons = allLessons.filter((l) => l.scope === 'global' || l.scope === scope);
  const enforcedLessons = [];
  const unenforcedLessons = [];
  const repeatedUnenforced = [];

  for (const l of scopedLessons) {
    const safeId = sanitizeOut(l.id || 'unknown', 40);
    const enf = inferEnforcement(l);
    if (enf) {
      enforcedLessons.push({ id: safeId, enforcedBy: enf, hits: Number(l.hits) || 1, trigger: sanitizeOut(l.trigger, 100) });
    } else {
      const ladder = classifyTrustLadder(`${l.trigger || ''} ${l.rule || ''}`);
      const hits = Number(l.hits) || 1;
      const item = {
        id: safeId,
        hits,
        confidence: Number(l.confidence) || 3,
        scope: sanitizeOut(l.scope || 'global', 60),
        trigger: sanitizeOut(l.trigger, 110),
        rule: sanitizeOut(l.rule, 160),
        recommendedLevel: ladder.level,
        recommendedAction: ladder.action,
      };
      unenforcedLessons.push(item);
      if (hits >= 2) repeatedUnenforced.push(item);
    }
  }

  // 4. Recurring Failure DNA Audit (repo-scoped, non-ephemeral, honoring consolidated `resolutions` weights)
  const experiences = readJsonlSafe(path.join(memDir, 'experiences.jsonl'));
  const failureCounts = new Map();
  for (const e of experiences) {
    if (e.kind !== 'failure-dna' || e.ephemeral === true) continue;
    if (e.scope && e.scope !== 'global' && e.scope !== scope) continue;
    const key = sanitizeOut(e.title || e.detail || '', 100).toLowerCase();
    if (!key) continue;
    const rec = failureCounts.get(key) || { title: sanitizeOut(e.title || e.detail || '', 100), count: 0, latest: '' };
    const weight = Number.isFinite(Number(e.resolutions)) && Number(e.resolutions) >= 1
      ? Math.floor(Number(e.resolutions))
      : 1;
    rec.count += weight;
    const d = sanitizeOut(String(e.ts || '').slice(0, 10), 10);
    if (d > rec.latest) rec.latest = d;
    failureCounts.set(key, rec);
  }
  const recurringFailures = [...failureCounts.values()]
    .filter((f) => f.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15)
    .map((f) => {
      const ladder = classifyTrustLadder(f.title);
      return {
        ...f,
        recommendedLevel: ladder.level,
        recommendedAction: ladder.action,
      };
    });

  // Build ordered concrete Action Plan (highest Inverse Trust Pyramid leverage first)
  const actions = [];
  if (hygiene.error) {
    actions.push({
      priority: 'P1',
      level: 'L4_TEST_HOOK',
      source: 'pstack-hygiene-gate',
      count: 1,
      action: `Agent-memory hygiene scanner failed: ${hygiene.error}`,
      command: 'harness script run pstack-hygiene-gate -- --json',
    });
  }
  if (dream && dream.error) {
    actions.push({
      priority: 'P1',
      level: 'L4_TEST_HOOK',
      source: 'memory-dream',
      count: 1,
      action: `Auto-Memory Dream audit failed: ${dream.error}`,
      command: 'harness memory dream --dry-run',
    });
  }
  if (hygiene.byRule && hygiene.byRule.PATTERN_FRAGMENTATION > 0) {
    actions.push({
      priority: 'P1',
      level: 'L1_ARCHITECTURE',
      source: 'pstack-hygiene-gate',
      count: hygiene.byRule.PATTERN_FRAGMENTATION,
      action: 'Canonicalize duplicate libraries in package.json to ONE pattern and delete the rest.',
      command: 'harness script run pstack-hygiene-gate -- --json',
    });
  }
  if (hygiene.byRule && hygiene.byRule.SUPPRESSION_NO_REASON > 0) {
    actions.push({
      priority: 'P1',
      level: 'L3_LINT_GATE',
      source: 'pstack-hygiene-gate',
      count: hygiene.byRule.SUPPRESSION_NO_REASON,
      action: 'Remove unjustified eslint-disable/@ts-ignore/# noqa suppressions or fix underlying type/lint violations (`/no-comments`).',
      command: 'harness script run pstack-hygiene-gate -- --strict',
    });
  }
  if (hygiene.byRule && hygiene.byRule.AGENT_PROSE_BLOAT > 0) {
    actions.push({
      priority: 'P2',
      level: 'L3_LINT_GATE',
      source: 'pstack-hygiene-gate',
      count: hygiene.byRule.AGENT_PROSE_BLOAT,
      action: 'Audit bloated AGENTS.md/CLAUDE.md/.cursor/rules via `/no-prose`: encode enforceable claims in lints/tests and delete dead prose.',
      command: 'harness script run pstack-hygiene-gate -- --json',
    });
  }
  if (hygiene.byRule && hygiene.byRule.ORPHAN_TODO_WORKAROUND > 0) {
    actions.push({
      priority: 'P2',
      level: 'L1_ARCHITECTURE',
      source: 'pstack-hygiene-gate',
      count: hygiene.byRule.ORPHAN_TODO_WORKAROUND,
      action: 'Resolve or delete orphan TODO/FIXME/HACK comments so agents stop cloning legacy workarounds.',
      command: 'harness script run pstack-hygiene-gate',
    });
  }
  for (const rf of recurringFailures.slice(0, 5)) {
    actions.push({
      priority: 'P1',
      level: rf.recommendedLevel,
      source: 'failure-dna',
      count: rf.count,
      action: `Recurring Failure DNA (${rf.count}x): "${rf.title}" -> ${rf.recommendedAction}`,
      command: `harness memory learn ${posixSingleQuote(rf.title)} '<rule>' --enforced-by '<hook|gate|lint|test>'`,
    });
  }
  for (const ul of repeatedUnenforced.slice(0, 5)) {
    actions.push({
      priority: 'P1',
      level: ul.recommendedLevel,
      source: `lesson:${ul.id}`,
      count: ul.hits,
      action: `Repeated unenforced lesson (${ul.hits}x): "${ul.trigger}" -> ${ul.recommendedAction}`,
      command: `harness memory learn ${posixSingleQuote(ul.trigger)} ${posixSingleQuote(ul.rule)} --enforced-by '<hook|gate|lint|test>'`,
    });
  }
  const dreamPendingClean = dream && dream.actions
    ? (dream.actions.lessonsMerged || 0) +
      (dream.actions.lessonsPoisonedQuarantined || 0) +
      (dream.actions.lessonsStalePruned || 0) +
      (dream.actions.experiencesScratchPruned || 0) +
      (dream.actions.experiencesFailureDnaMerged || 0)
    : 0;
  if (!opts.applyDream && dreamPendingClean > 0) {
    actions.push({
      priority: 'P3',
      level: 'L4_TEST_HOOK',
      source: 'memory-dream',
      count: dreamPendingClean,
      action: `Memory consolidation has ${dreamPendingClean} pending cleanup(s) (duplicates/stale/scratch).`,
      command: 'harness improve --apply-dream',
    });
  }

  const totalLessons = scopedLessons.length;
  const enforcedPct = totalLessons > 0 ? Math.round((enforcedLessons.length / totalLessons) * 100) : 100;
  const hasBlockingGaps =
    Boolean(hygiene.error) ||
    Boolean(dream && dream.error) ||
    (hygiene.totalFindings || 0) > 0 ||
    repeatedUnenforced.length > 0 ||
    recurringFailures.length > 0;

  return {
    ok: !opts.strict || !hasBlockingGaps,
    scope,
    appliedDream: Boolean(opts.applyDream),
    hygiene: {
      ...(hygiene.error ? { error: hygiene.error } : {}),
      scannedCodeFiles: hygiene.scannedCodeFiles || 0,
      scannedProseFiles: hygiene.scannedProseFiles || 0,
      totalFindings: hygiene.totalFindings || 0,
      byRule: hygiene.byRule || {},
      findings: (hygiene.findings || []).slice(0, 20),
    },
    enforcement: {
      totalLessons,
      enforcedCount: enforcedLessons.length,
      unenforcedCount: unenforcedLessons.length,
      repeatedUnenforcedCount: repeatedUnenforced.length,
      enforcedPct,
      repeatedUnenforced: repeatedUnenforced.slice(0, 10),
      topUnenforcedProse: unenforcedLessons
        .sort((a, b) => (b.hits - a.hits) || (b.confidence - a.confidence))
        .slice(0, 8),
    },
    recurringFailures,
    dream: dream && !dream.error
      ? {
          dryRun: !opts.applyDream,
          pendingCleanups: dreamPendingClean,
          contradictions: (dream.details && dream.details.contradictions ? dream.details.contradictions.length : 0),
          beforeLessons: dream.before ? dream.before.lessons : totalLessons,
          afterLessons: dream.after ? dream.after.lessons : totalLessons,
        }
      : { error: dream ? dream.error : 'unavailable' },
    actions,
  };
}

function printImproveReport(rep) {
  const badge = rep.actions.length === 0 ? 'CLEAN' : `${rep.actions.length} ACTION(S)`;
  console.log(`=== Harness Daily Continuous Improvement (${badge} | scope: ${sanitizeOut(rep.scope, 60)}) ===`);
  if (rep.hygiene.error) {
    console.log(`  • Agent-Memory Hygiene:  [ERROR] ${sanitizeOut(rep.hygiene.error, 180)}`);
  } else {
    console.log(
      `  • Agent-Memory Hygiene:  ${rep.hygiene.scannedCodeFiles} code · ${rep.hygiene.scannedProseFiles} prose scanned | ` +
      `${rep.hygiene.totalFindings} finding(s) ` +
      `(suppressions=${rep.hygiene.byRule.SUPPRESSION_NO_REASON || 0}, orphanTodos=${rep.hygiene.byRule.ORPHAN_TODO_WORKAROUND || 0}, ` +
      `proseBloat=${rep.hygiene.byRule.AGENT_PROSE_BLOAT || 0}, fragmentation=${rep.hygiene.byRule.PATTERN_FRAGMENTATION || 0})`
    );
  }
  console.log(
    `  • Lesson Enforcement:    ${rep.enforcement.enforcedCount}/${rep.enforcement.totalLessons} (${rep.enforcement.enforcedPct}%) backed by code/hook/gate/test | ` +
    `${rep.enforcement.repeatedUnenforcedCount} repeated (2x+) unenforced prose lesson(s)`
  );
  console.log(`  • Recurring Failure DNA: ${rep.recurringFailures.length} failure pattern(s) seen >= 2x`);
  if (rep.dream && !rep.dream.error) {
    const modeLabel = rep.dream.dryRun ? 'dry-run' : 'applied';
    console.log(`  • Memory Dream (${modeLabel}): ${rep.dream.pendingCleanups} cleanup(s) · ${rep.dream.contradictions} contradiction(s)`);
  } else if (rep.dream && rep.dream.error) {
    console.log(`  • Memory Dream:          [ERROR] ${sanitizeOut(rep.dream.error, 180)}`);
  }

  if (rep.actions.length === 0) {
    console.log('[PASS] Zero pending structural enforcement gaps — codebase hygiene & repeated lessons are fully enforced.');
    return;
  }

  console.log('\n--- Ordered Action Plan (Inverse Pyramid of Trust: L1 Arch -> L2 Types -> L3 Lint/Gate -> L4 Test/Hook) ---');
  for (let i = 0; i < rep.actions.length; i++) {
    const a = rep.actions[i];
    console.log(`  ${i + 1}. [${a.priority}|${a.level}] (${sanitizeOut(a.source, 48)}) ${sanitizeOut(a.action, 220)}`);
    console.log(`       Run: ${a.command}`);
  }
}

function runDailyImproveCli(rawArgs) {
  let values;
  let positionals;
  try {
    const parsed = parseArgs({
      args: rawArgs,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: 'boolean', default: false },
        strict: { type: 'boolean', default: false },
        'apply-dream': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (err) {
    console.error(`[FAIL] ${sanitizeOut(err.message, 180)}`);
    return 2;
  }

  if (values.help) {
    console.log([
      'Usage: harness improve [target-dir] [--json] [--apply-dream] [--strict] [-h|--help]',
      '',
      'Daily Continuous Improvement & Lesson-to-Enforcement Engine (Inverse Pyramid of Trust):',
      '  1. Audits Auto-Memory consolidation via Dream (read-only unless --apply-dream is passed)',
      '  2. Runs pstack-hygiene-gate (suppressions, orphan TODOs, prose bloat, library fragmentation)',
      '  3. Audits Auto-Memory lesson enforcement coverage & escalates 2x+ unenforced prose lessons',
      '  4. Detects 2x+ repo-scoped Failure DNA patterns for structural encoding (/correct)',
    ].join('\n'));
    return 0;
  }

  if (positionals.length > 1) {
    console.error(`[FAIL] Unexpected extra positional arguments: ${sanitizeOut(positionals.slice(1).join(' '), 120)}`);
    return 2;
  }

  let report;
  try {
    report = runDailyImprove(positionals[0] || process.cwd(), {
      applyDream: values['apply-dream'],
      strict: values.strict,
    });
  } catch (err) {
    console.error(`[FAIL] ${sanitizeOut(err.message, 180)}`);
    return 2;
  }

  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printImproveReport(report);
  }
  return report.ok ? 0 : 1;
}

if (require.main === module) {
  process.exit(runDailyImproveCli(process.argv.slice(2)));
}

module.exports = {
  runDailyImprove,
  runDailyImproveCli,
  inferEnforcement,
  classifyTrustLadder,
  assertSafeTargetDir,
  posixSingleQuote,
};
