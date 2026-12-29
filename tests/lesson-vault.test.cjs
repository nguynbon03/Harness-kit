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

test('searchVault & intent-router reject substring/stopword/diacritic/NFD/homograph false positives while keeping accurate tech Vault refs', () => {
  const { routePrompt, formatCompactRouteHint } = require('../scripts/intent-router.cjs');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-vault-prec-'));
  const vaultDir = path.join(tmpRoot, 'vault');
  const stateDir = path.join(tmpRoot, 'state');

  fs.mkdirSync(path.join(vaultDir, 'canon', 'ai-agents'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'canon', 'backend-engineering'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'canon', 'database-performance'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'canon', 'security-defense'), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, 'canon', 'system-design'), { recursive: true });

  // >= 6 lessons so docCount >= 5 IDF ranking branch is actively exercised
  fs.writeFileSync(path.join(vaultDir, 'canon', 'ai-agents', 'thiet-lap-claude-code-4-che-do-quyen.md'), [
    '---',
    'title: "Thiết Lập Claude Code Chuẩn Kỹ Sư: Chọn VS Code Extension, 4 Chế Độ Quyền (Plan Mode vs Bypass), Viết Skills Và Kết Nối MCP"',
    'slug: thiet-lap-claude-code-4-che-do-quyen',
    'source: https://www.youtube.com/watch?v=aSEhzM23-Ek',
    'keywords: claude-code, vs-code, plan-mode, skills, mcp, permissions',
    'topic: ai-agents',
    '---',
    '# Claude Code',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'ai-agents', 'agy-byom-go-gateway.md'), [
    '---',
    'title: "agy-byom: Local Go BYOM Gateway Cho Antigravity"',
    'slug: agy-byom-go-gateway',
    'source: https://www.youtube.com/watch?v=gogw1',
    'keywords: agy-byom, go, llm-gateway, mcp',
    'topic: ai-agents',
    '---',
    '# Go Gateway',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'database-performance', 'mysql-esr-index.md'), [
    '---',
    'title: "Tối Ưu Bảng MySQL Composite Index Theo Quy Tắc ESR Và EXPLAIN ANALYZE"',
    'slug: mysql-esr-index',
    'source: https://www.youtube.com/watch?v=mysql999',
    'keywords: mysql, composite-index, esr, explain, query-tuning',
    'topic: database-performance',
    '---',
    '# MySQL ESR',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'system-design', 'tu-dong-huy-don-hang-redis.md'), [
    '---',
    'title: "Tự Động Hủy Đơn Hàng Chưa Thanh Toán Bằng Redis Keyspace Notifications"',
    'slug: tu-dong-huy-don-hang-redis',
    'source: https://www.youtube.com/watch?v=redisHuy1',
    'keywords: huy-don, redis, keyspace-notifications, order-ttl, ecommerce',
    'topic: system-design',
    '---',
    '# Redis Cancel',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'system-design', 'ban-ve-tau-redis-lock.md'), [
    '---',
    'title: "Tối Ưu API Bán Vé Tàu Tết Với Distributed Lock Redisson Và Redis"',
    'slug: ban-ve-tau-redis-lock',
    'source: https://www.youtube.com/watch?v=banvetau1',
    'keywords: ',
    'topic: system-design',
    '---',
    '# Ban Ve Tau',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'backend-engineering', 'bun-elysiajs-express-benchmark.md'), [
    '---',
    'title: "So Sánh Hiệu Năng Bun, ElysiaJS Và Express Cho API Backend"',
    'slug: bun-elysiajs-express-benchmark',
    'source: https://www.youtube.com/watch?v=bunelysia1',
    'keywords: ',
    'topic: backend-engineering',
    '---',
    '# Bun ElysiaJS Express',
  ].join('\n'));

  fs.writeFileSync(path.join(vaultDir, 'canon', 'security-defense', 'xac-thuc-phan-quyen-ma-hoa-jwt.md'), [
    '---',
    'title: "Xác Thực, Phân Quyền RBAC & Mã Hóa Mật Khẩu An Toàn Với JWT"',
    'slug: xac-thuc-phan-quyen-ma-hoa-jwt',
    'source: https://www.youtube.com/watch?v=authjwt1',
    'keywords: jwt, rbac, authentication, authorization, encryption',
    'topic: security-defense',
    '---',
    '# Auth JWT',
  ].join('\n'));

  const prevVault = process.env.HARNESS_LESSON_VAULT;
  const prevState = process.env.HARNESS_STATE_DIR;
  process.env.HARNESS_LESSON_VAULT = vaultDir;
  process.env.HARNESS_STATE_DIR = stateDir;

  try {
    // 1. Substring & short -es tokens must NOT match inside unrelated words ("form" != "performance", "goes" != "go")
    assert.equal(searchVault('form', { stateDir, vaultDir }).lessons.length, 0, '"form" must not substring-match "database-performance"');
    assert.equal(searchVault('goes', { stateDir, vaultDir }).lessons.length, 0, '"goes" must not strip -es to match "go"');

    // 2. Stopword-only non-empty queries (NFC, closed-syllable ngoài/loại, and macOS NFD) must return []
    assert.equal(searchVault('và cho tôi để có thể nhanh nhất ngoài loại', { stateDir, vaultDir }).lessons.length, 0);
    assert.equal(searchVault('những người được hiểu nhanh nhất ngoài loại'.normalize('NFD'), { stateDir, vaultDir }).lessons.length, 0, 'NFD stopword-only query must return []');

    // 3. Empty query with strict=true must return []
    assert.equal(searchVault('', { stateDir, vaultDir, strict: true }).lessons.length, 0);

    // 4. Exact screenshot prompt + Huy/đơn homograph prompts (even with huy-don in keywords!) must NOT inject Vault ref
    const uscisPrompt = 'Form a Huy Huy Quyền đọc ở đây và hiểu quy tắc harness:research cho tôi và đưa ra cái form để tôi có thể điền và thực hiện nhanh nhất nhé , tuỳ vào hồ sơ của từng người nên điền thế nào là chính xác đầy đủ. đây là 2 form đã có lịch hẹn và lăn tay thành công';
    const routedUscis = routePrompt(uscisPrompt, { cwd: tmpRoot, vaultLimit: 2 });
    assert.equal(routedUscis.matched, true);
    assert.equal(routedUscis.command, '/harness:research');
    assert.deepEqual(routedUscis.vaultLessons, [], `Off-topic USCIS prompt must not match tech Vault lessons, got: ${JSON.stringify(routedUscis.vaultLessons)}`);
    assert.equal(formatCompactRouteHint(routedUscis).includes('Vault ref'), false);

    // 5. Additional off-topic prompts (including huy-don keyword conflict, single VI words, 4-char -es, uppercase URIs)
    const offTopicPrompts = [
      '/harness:research anh Huy điền đơn USCIS giúp tôi nhé',
      'Form a Huy điền đơn này giúp tôi với /harness:research',
      '/harness:research hồ sơ của Huy với đơn I-589',
      '/harness:research giúp tôi điền đơn I-589 và I-765 của USCIS cho hồ sơ tị nạn',
      '/harness:research tìm hiểu quy định xin visa du lịch Mỹ và lịch hẹn lăn tay',
      '/harness:research lập kế hoạch du lịch Đà Nẵng 4 ngày 3 đêm và chi phí ăn ở',
      '/harness:research hướng dẫn kiểm toán báo cáo tài chính doanh nghiệp vừa và nhỏ',
      '/harness:research quyền của tôi là gì?',
      '/harness:research giúp tôi làm cái đơn này',
      '/harness:research how it goes',
      '/harness:research HTTPS://EXAMPLE.COM/REDIS-MYSQL-DOCKER FILE:///USERS/FOO/CLAUDE-CODE.MD giúp tôi điền đơn USCIS',
    ];
    for (const p of offTopicPrompts) {
      const r = routePrompt(p, { cwd: tmpRoot, vaultLimit: 2 });
      assert.deepEqual(r.vaultLessons, [], `Off-topic prompt "${p}" unexpectedly matched: ${JSON.stringify(r.vaultLessons)}`);
    }

    // 6. Accented Vietnamese tech terms MUST NOT be stripped by ASCII_STOPWORDS, and macOS Telex tone variants (hoá/hóa) + NFD must match
    const authRes = searchVault('xác thực phân quyền mã hoá', { stateDir, vaultDir });
    assert.equal(authRes.lessons.length > 0, true, 'Accented Vietnamese tech terms (xác thực / phân quyền / mã hoá) must match');
    assert.equal(authRes.lessons[0].source, 'https://www.youtube.com/watch?v=authjwt1');

    const nfdTech = routePrompt('/harness:research tối ưu bán vé tàu tết'.normalize('NFD'), { cwd: tmpRoot, vaultLimit: 2 });
    assert.equal(nfdTech.vaultLessons.length > 0, true, 'NFD Vietnamese tech prompt must match');
    assert.equal(nfdTech.vaultLessons[0].source, 'https://www.youtube.com/watch?v=banvetau1');

    // Homograph word-order independence ("bản" before "bán" must not shadow "bán")
    const homographOrder = searchVault('bản vé tàu bán', { stateDir, vaultDir, strict: true });
    assert.equal(homographOrder.lessons.length > 0, true, 'Distinct accented homographs must not drop later token');
    assert.equal(homographOrder.lessons[0].source, 'https://www.youtube.com/watch?v=banvetau1');

    // 3-token keyword-less strict query must pass
    const kwLess3 = searchVault('bun elysiajs express', { stateDir, vaultDir, domain: 'be', strict: true });
    assert.equal(kwLess3.lessons.length > 0, true, '3-token keyword-less strict query must match');
    assert.equal(kwLess3.lessons[0].source, 'https://www.youtube.com/watch?v=bunelysia1');

    // Real tech prompts MUST inject exact Vault ref (including after >450-char preamble!)
    const routedClaude = routePrompt('harness:research cách thiết lập Claude Code với Skills và MCP chuẩn kỹ sư', { cwd: tmpRoot, vaultLimit: 2 });
    assert.equal(routedClaude.vaultLessons[0]?.source, 'https://www.youtube.com/watch?v=aSEhzM23-Ek');

    const longPreambleMysql = 'Xin chào mình đang mô tả bối cảnh dự án thương mại điện tử có nhiều bảng đơn hàng chạy chậm mỗi khi lượng khách tăng mạnh vào các dịp khuyến mãi cuối tuần và đội ngũ đang cần rà soát lại toàn bộ kiến trúc truy vấn trước khi nâng cấp hạ tầng máy chủ trong quý tới nên mình muốn nhờ kiểm tra kỹ phần câu lệnh sau đây và ' +
      'đặc biệt cần xem lại cách tối ưu bảng MySQL composite index theo quy tắc ESR với EXPLAIN ANALYZE';
    const routedMysql = routePrompt(longPreambleMysql, { cwd: tmpRoot, vaultLimit: 2 });
    assert.equal(routedMysql.vaultLessons[0]?.source, 'https://www.youtube.com/watch?v=mysql999');

    // Single specific technical term after command still works
    const routedSingle = routePrompt('/harness:research redis', { cwd: tmpRoot, vaultLimit: 2 });
    assert.equal(routedSingle.vaultLessons.length > 0, true, 'Single specific tech keyword after /harness:research should still match');

    // Command-only prompt with only stopwords must return []
    const routedCmdOnly = routePrompt('/harness:research giúp tôi nhé', { cwd: tmpRoot, vaultLimit: 2 });
    assert.deepEqual(routedCmdOnly.vaultLessons, []);

    // Explicit Antigravity PreInvocation bridge E2E check on screenshot prompt
    const bridgePath = path.resolve(__dirname, '../hooks/bridge.cjs');
    const agyRes = spawnSync(process.execPath, [bridgePath, 'antigravity', 'pre-invocation'], {
      input: JSON.stringify({ invocationNum: 0, lastUserInput: uscisPrompt, cwd: tmpRoot }),
      encoding: 'utf8',
      env: { ...process.env, HARNESS_STATE_DIR: stateDir, HARNESS_LESSON_VAULT: vaultDir },
    });
    assert.equal(agyRes.status, 0, agyRes.stderr);
    const agyMsg = JSON.parse(agyRes.stdout).injectSteps[0].systemMessage.systemMessage;
    assert.match(agyMsg, /\[HarnessRouter\] \/harness:research -> specialist: researcher/);
    assert.equal(agyMsg.includes('Vault ref'), false, `PreInvocation hook leaked unrelated Vault ref: ${agyMsg}`);
  } finally {
    if (prevVault === undefined) delete process.env.HARNESS_LESSON_VAULT;
    else process.env.HARNESS_LESSON_VAULT = prevVault;
    if (prevState === undefined) delete process.env.HARNESS_STATE_DIR;
    else process.env.HARNESS_STATE_DIR = prevState;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
