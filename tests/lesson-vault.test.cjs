'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  loadVaultIndex,
  searchVault,
  buildVaultDigestSnippet,
  setVaultPath,
} = require('../scripts/lesson-vault.cjs');
const { recallMemory, buildSessionMemoryDigest } = require('../scripts/memory-engine.cjs');

test('Lesson-Everyday vault indexer parses canon YouTube frontmatter, searches Vietnamese/English diacritic-insensitively, deduplicates instincts, redacts secrets, and injects into SessionStart digest', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-vault-'));
  const vaultDir = path.join(tmpRoot, 'lesson-everyday');
  const stateDir = path.join(tmpRoot, 'state');

  fs.mkdirSync(path.join(vaultDir, 'canon', 'system-design'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'canon', 'database-performance'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'memory'), { recursive: true });

  fs.writeFileSync(path.join(vaultDir, 'canon', 'system-design', 'ban-ve-tau-redis-lock.md'), [
    '---',
    'title: Tối Ưu API Bán Vé Tàu Tết Với Distributed Lock Redisson Và Redis',
    'slug: ban-ve-tau-redis-lock',
    'source: https://www.youtube.com/watch?v=demo12345',
    'author: @anonystick',
    'keywords: redis, distributed-lock, redisson, ban-ve-tau, high-concurrency',
    'verdict: ADOPT_NOW',
    'topic: system-design',
    'repo_fit: Chống oversell vé tàu bằng lock phân tán và double-check cache.',
    '---',
    '# Demo',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'database-performance', 'mysql-esr-index.md'), [
    '---',
    'title: Tối Ưu MySQL Composite Index Theo Quy Tắc ESR',
    'slug: mysql-esr-index',
    'source: https://www.youtube.com/watch?v=mysql999',
    'author: @anonystick',
    'keywords: mysql, esr-index, explain, query-tuning',
    'verdict: ADOPT_NOW',
    'topic: database-performance',
    '---',
    '# Demo DB',
  ].join('\n'));

  // Duplicate instincts across two machine files + an embedded secret that MUST be redacted
  const secretKey = 'sk-proj-' + 'Z'.repeat(28);
  fs.writeFileSync(path.join(vaultDir, 'memory', 'instincts.mac-a.jsonl'), [
    JSON.stringify({ pattern: 'verify-before-done', action: 'Run tests before reporting done', domain: 'verification', confidence: 0.9, hits: 100 }),
    JSON.stringify({ pattern: 'secret-leak', action: `Never print ${secretKey}`, domain: 'security', confidence: 0.95, hits: 5 }),
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(vaultDir, 'memory', 'instincts.mac-b.jsonl'), [
    JSON.stringify({ pattern: 'verify-before-done', action: 'Run tests before reporting done', domain: 'verification', confidence: 0.9, hits: 50 }),
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(vaultDir, 'memory', 'experiences.mac-a.jsonl'), [
    JSON.stringify({ id: 'exp-1', ts: '2026-12-20T00:00:00Z', project: 'demo', summary: `Fixed Redis timeout with ${secretKey}`, verified: true }),
  ].join('\n') + '\n');

  setVaultPath(vaultDir, { stateDir });
  const idx = loadVaultIndex({ stateDir, vaultDir });
  assert.equal(idx.count, 2);
  assert.equal(idx.youtubeCount, 2);
  assert.equal(idx.instincts.length, 2); // deduplicated from 3 rows
  const verifyInst = idx.instincts.find((i) => i.pattern === 'verify-before-done');
  assert.equal(verifyInst.hits, 150);
  // Secrets MUST be redacted in both instincts and experiences
  assert.equal(JSON.stringify(idx).includes(secretKey), false);

  // Vietnamese diacritic-insensitive search ("ban ve tau" matches "Bán Vé Tàu")
  const hit1 = searchVault('ban ve tau redis', { stateDir, vaultDir });
  assert.equal(hit1.lessons.length, 1);
  assert.equal(hit1.lessons[0].source, 'https://www.youtube.com/watch?v=demo12345');

  // Domain filtering (--domain db returns only database-performance)
  const dbOnly = searchVault('', { stateDir, vaultDir, domain: 'db' });
  assert.equal(dbOnly.lessons.length, 1);
  assert.equal(dbOnly.lessons[0].topic, 'database-performance');

  // Unified memory recall & SessionStart digest automatically include the vault
  const recalled = recallMemory('redis lock', { stateDir, vaultDir });
  assert.equal(recalled.vaultConnected, true);
  assert.equal(recalled.vaultLessons.length, 1);

  const digest = buildSessionMemoryDigest(tmpRoot, { stateDir, vaultDir });
  assert.match(digest, /Lesson-Everyday Vault Connected \(2 curated lessons: 2 YouTube/);
  assert.equal(digest.includes(secretKey), false);

  // CLI `harness vault search --domain be "ban ve tau"` works end-to-end
  const cli = spawnSync(process.execPath, [
    path.resolve(__dirname, '../bin/harness'), 'vault', 'search', '--domain', 'be', 'ban ve tau',
  ], { encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: stateDir, HARNESS_LESSON_VAULT: vaultDir } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /https:\/\/www\.youtube\.com\/watch\?v=demo12345/);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test('Lesson-Everyday vault fingerprint invalidates on older-mtime memory jsonl, deduplicates synced row.id hits, cleans JSON keywords, and truncates snippets cleanly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-vault-fp-'));
  const vaultDir = path.join(tmpRoot, 'vault');
  const stateDir = path.join(tmpRoot, 'state');

  fs.mkdirSync(path.join(vaultDir, 'canon', 'backend-engineering'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'memory'), { recursive: true });

  fs.writeFileSync(path.join(vaultDir, 'canon', 'backend-engineering', 'sample.md'), [
    '---',
    'title: Sample Lesson',
    'slug: sample',
    'source: https://www.youtube.com/watch?v=abc123',
    'keywords: ["redis", "lock", "caching"]',
    'topic: backend-engineering',
    '---',
    '# Sample',
  ].join('\n'));

  const longAction = 'Always run full verification pipeline before reporting completion across Antigravity, Claude Code, Codex CLI, and Orca workers so zero silent regressions reach production users today';
  fs.writeFileSync(path.join(vaultDir, 'memory', 'instincts.mac-a.jsonl'),
    JSON.stringify({ id: 'inst-same-1', pattern: 'always-verify', action: longAction, domain: 'verification', confidence: 0.92, hits: 100 }) + '\n'
  );

  const idx1 = loadVaultIndex({ stateDir, vaultDir });
  assert.equal(idx1.lessons[0].keywords, 'redis, lock, caching');
  assert.equal(idx1.instincts[0].hits, 100);

  // Add second synced file with SAME row.id AND an OLDER mtime (2020-01-01) -> fingerprint MUST still invalidate, and hits MUST stay 100 (not 200)
  const secondFile = path.join(vaultDir, 'memory', 'instincts.mac-b.jsonl');
  fs.writeFileSync(secondFile, [
    JSON.stringify({ id: 'inst-same-1', pattern: 'always-verify', action: longAction, domain: 'verification', confidence: 0.95, hits: 100 }),
    JSON.stringify({ id: 'inst-new-2', pattern: 'new-pattern', action: 'Keep modules deep', domain: 'design', confidence: 0.9, hits: 12 }),
  ].join('\n') + '\n');
  const oldDate = new Date('2020-01-01T00:00:00.000Z');
  fs.utimesSync(secondFile, oldDate, oldDate);

  const idx2 = loadVaultIndex({ stateDir, vaultDir });
  assert.equal(idx2.instincts.length, 2, 'Cache fingerprint must invalidate even when added file has older mtime');
  const merged = idx2.instincts.find((i) => i.pattern === 'always-verify');
  assert.equal(merged.hits, 100, 'Synced instinct with identical row.id must not double-count hits');
  assert.equal(merged.confidence, 0.95);

  const snippet = buildVaultDigestSnippet({ stateDir, vaultDir });
  assert.match(snippet, /…/);
  assert.equal(snippet.includes('production users today'), false);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
