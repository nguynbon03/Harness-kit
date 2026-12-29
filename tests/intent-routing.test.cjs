'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseFrontmatter } = require('../scripts/verify-kit.cjs');

const ROOT = path.resolve(__dirname, '..');

function loadActiveSkills() {
  const items = [];
  for (const dir of ['skills/core', 'skills/domains', 'workflows']) {
    const absDir = path.join(ROOT, dir);
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skFile = path.join(absDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skFile)) continue;
      const raw = fs.readFileSync(skFile, 'utf8');
      const fm = parseFrontmatter(raw);
      if (!fm || fm['disable-model-invocation'] === 'true') continue;
      items.push({ name: fm.name, description: fm.description.toLowerCase() });
    }
  }
  return items;
}

function tokenize(text) {
  return [...new Set(
    text.toLowerCase()
      .replace(/https?:\/\/\S+/g, ' url ')
      .split(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ-]+/i)
      .filter((t) => t.length >= 2)
  )];
}

function scorePromptAgainstSkill(prompt, skill) {
  const tokens = tokenize(prompt);
  let score = 0;
  for (const tok of tokens) {
    if (skill.description.includes(tok)) score++;
  }
  return score;
}

test('Real Vietnamese & English natural-language prompts route to the expected model-invocable /harness:* skill', () => {
  const skills = loadActiveSkills();
  const byName = new Map(skills.map((s) => [s.name, s]));
  const routingText = fs.readFileSync(path.join(ROOT, 'skills', 'core', 'using-harness', 'SKILL.md'), 'utf8').toLowerCase();

  const cases = [
    // Vietnamese prompts
    { prompt: 'Thiết kế giao diện React frontend UI đẹp chống AI slop bằng Unslop', expected: 'harness:fe' },
    { prompt: 'Xây API backend thanh toán Stripe và VietQR kèm Better-Auth', expected: 'harness:be' },
    { prompt: 'Tối ưu database SQL index EXPLAIN ANALYZE và migration', expected: 'harness:db' },
    { prompt: 'Deploy ứng dụng Cloudflare Workers với Docker CI/CD', expected: 'harness:devops' },
    { prompt: 'Audit bảo mật OWASP IDOR security và redteam API', expected: 'harness:security' },
    { prompt: 'Cào web MMO scrape bằng Scrapling và clone web dịch ngược', expected: 'harness:mmo' },
    { prompt: 'Viết bài SEO copywriting bán hàng bằng humanizer tự nhiên', expected: 'harness:growth' },
    { prompt: 'Xử lý Polars data video FFmpeg và xuất tài liệu pdf excel obsidian', expected: 'harness:data' },
    { prompt: 'Xây MCP server AI agent RAG Graphify AST và Cognee', expected: 'harness:ai' },
    { prompt: 'App bị lỗi crash hỏng không chạy khi bấm nút hai lần', expected: 'harness:fix' },
    { prompt: 'Học repo này trên GitHub và absorb vào harness kit', expected: 'harness:absorb' },
    // English prompts
    { prompt: 'Research YouTube Reddit LinkedIn markets and libraries with clickable URLs', expected: 'web-research-cited' },
    { prompt: 'Extract YouTube Bilibili podcast transcripts and save lessons into Obsidian Cognee memory', expected: 'video-and-memory' },
    { prompt: 'Run an independent multi-axis code-review diff audit with security and anti-churn checks', expected: 'harness:review' },
    // Newly model-invocable v4.5 workflows (grill, plan, build)
    { prompt: 'Consult 5-angle product framing across End-User UX Business Ops Security with live benchmark sites and glossary defaults', expected: 'harness:grill' },
    { prompt: 'Produce pressure-tested architecture plans with deep-reference Scout Case Briefs role-matched specialist slices and Verify commands', expected: 'harness:plan' },
    { prompt: 'Execute approved plan slices via role-matched specialists with mandatory bundled script execution TDD and Ponytail minimal engineering', expected: 'harness:build' },
  ];

  for (const tc of cases) {
    const target = byName.get(tc.expected);
    assert.ok(target, `Expected model-invocable skill "${tc.expected}" is missing or disabled`);

    // Score prompt tokens against every active skill; expected skill must rank #1 (or tied #1) with >= 3 real token hits
    const ranked = skills
      .map((s) => ({ name: s.name, score: scorePromptAgainstSkill(tc.prompt, s) }))
      .sort((a, b) => b.score - a.score);

    const targetRank = ranked.find((r) => r.name === tc.expected);
    const bestScore = ranked[0].score;
    assert.ok(
      targetRank.score >= 3 && targetRank.score >= bestScore - 1,
      `Prompt "${tc.prompt}" scored ${targetRank.score} for ${tc.expected} vs top ${ranked[0].name}=${bestScore}`
    );

    const routeToken = tc.expected.startsWith('harness:') ? `/${tc.expected}` : tc.expected;
    assert.equal(
      routingText.includes(routeToken),
      true,
      `using-harness routing table is missing route token "${routeToken}"`
    );
  }
});

test('100% reachability: EVERY ONE of 15 specialist agents and 20 /harness:* commands triggers via natural prompts & bridge hooks', () => {
  const { spawnSync } = require('node:child_process');
  const { routePrompt, formatCompactRouteHint } = require('../scripts/intent-router.cjs');
  const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');

  // Load ALL 15 agent names from disk dynamically so no new/existing agent can ever go dead
  const allAgents = fs.readdirSync(path.join(ROOT, 'agents'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.replace(/\.md$/, ''))
    .sort();
  assert.equal(allAgents.length, 15);

  // Load ALL 20 /harness:* commands (11 workflows + 9 domains) dynamically
  const allCommands = [
    ...fs.readdirSync(path.join(ROOT, 'workflows')).filter((d) => d.startsWith('harness-')).map((d) => `/harness:${d.slice(8)}`),
    ...fs.readdirSync(path.join(ROOT, 'skills', 'domains')).filter((d) => d.startsWith('harness-')).map((d) => `/harness:${d.slice(8)}`),
  ].sort();
  assert.equal(allCommands.length, 20);

  const naturalMatrix = [
    // 11 Workflows
    { prompt: 'Khởi tạo dự án mới tạo LAW.md và viết tài liệu ARCHITECTURE.md', cmd: '/harness:init', specialist: 'docs-manager' },
    { prompt: 'Nghiên cứu thị trường và đọc link youtube phân tích công nghệ mới', cmd: '/harness:research', specialist: 'researcher' },
    { prompt: 'Mình có ý tưởng mới muốn xây app SaaS, tư vấn tính năng theo 5-angle giúp', cmd: '/harness:grill', specialist: 'planner' },
    { prompt: 'Viết spec chốt đặc tả khóa yêu cầu và acceptance criteria cho tính năng đặt hàng', cmd: '/harness:spec', specialist: 'planner' },
    { prompt: 'Lên kế hoạch thiết kế kiến trúc chia phase cho hệ thống', cmd: '/harness:plan', specialist: 'planner' },
    { prompt: 'Bắt đầu code theo plan triển khai theo plan các slice đã duyệt', cmd: '/harness:build', specialist: 'backend-architect' },
    { prompt: 'App bị lỗi crash hỏng rồi hãy tìm root cause sửa lỗi giúp', cmd: '/harness:fix', specialist: 'debugger' },
    { prompt: 'Kiểm duyệt code review pr diff audit trước khi merge', cmd: '/harness:review', specialist: 'code-reviewer' },
    { prompt: 'Ship bản này tạo pr commit và push cùng git worktree giúp tôi', cmd: '/harness:ship', specialist: 'git-manager' },
    { prompt: 'Tổng kết phiên rút kinh nghiệm và cải tiến harness bằng contrastive refinement', cmd: '/harness:retro', specialist: 'planner' },
    { prompt: 'Học repo https://github.com/example/cool-agent và hấp thụ absorb vào harness kit', cmd: '/harness:absorb', specialist: 'researcher' },
    // 9 Industry Domains (both frontend-engineer build & ui-qa read-only visual audit reachable!)
    { prompt: 'Thiết kế giao diện React dashboard UI đẹp chống AI slop bằng Unslop', cmd: '/harness:fe', specialist: 'frontend-engineer' },
    { prompt: 'Kiểm tra giao diện responsive WCAG visual QA audit và chụp screenshot review', cmd: '/harness:fe', specialist: 'ui-qa' },
    { prompt: 'Xây API backend thanh toán VietQR và Stripe webhook kèm Better-Auth', cmd: '/harness:be', specialist: 'backend-architect' },
    { prompt: 'Tối ưu database PostgreSQL đánh index ESR và EXPLAIN ANALYZE chống deadlock', cmd: '/harness:db', specialist: 'database-optimizer' },
    { prompt: 'Deploy Cloudflare Workers bằng Docker và cấu hình CI/CD GitHub Actions', cmd: '/harness:devops', specialist: 'devops-automator' },
    { prompt: 'Audit bảo mật OWASP IDOR lỗ hổng và threat model API', cmd: '/harness:security', specialist: 'security-auditor' },
    { prompt: 'Cào web MMO bằng Scrapling và clone web stealth browser', cmd: '/harness:mmo', specialist: 'backend-architect' },
    { prompt: 'Viết bài SEO copywriting bán hàng và bớt giọng AI bằng humanizer', cmd: '/harness:growth', specialist: 'growth-strategist' },
    { prompt: 'Xử lý dữ liệu lớn bằng Polars ETL và dựng video FFmpeg Remotion xuất pdf', cmd: '/harness:data', specialist: 'media-producer' },
    { prompt: 'Xây MCP server với GraphRAG Cognee và Graphify AST', cmd: '/harness:ai', specialist: 'backend-architect' },
    // Dedicated TDD / QA specialist (tester)
    { prompt: 'Viết unit test và kiểm thử tích hợp E2E để tăng test coverage theo TDD', cmd: 'tdd', specialist: 'tester' },
  ];

  const seenAgents = new Set();
  const seenCommands = new Set();

  for (const tc of naturalMatrix) {
    const res = routePrompt(tc.prompt, { cwd: ROOT, skipVault: true, skipMemory: true });
    assert.equal(res.matched, true, `Natural prompt failed to match: "${tc.prompt}"`);
    assert.equal(res.command, tc.cmd, `Wrong command for "${tc.prompt}": got ${res.command}, expected ${tc.cmd}`);
    assert.equal(res.specialist, tc.specialist, `Wrong specialist for "${tc.prompt}": got ${res.specialist}, expected ${tc.specialist}`);
    seenAgents.add(res.specialist);
    if (res.command.startsWith('/harness:')) seenCommands.add(res.command);
  }

  // Verify 100% of all 15 agents & all 20 /harness:* commands were reached!
  const missingAgents = allAgents.filter((a) => !seenAgents.has(a));
  const missingCommands = allCommands.filter((c) => !seenCommands.has(c));
  assert.deepEqual(missingAgents, [], `Unreachable specialist agents: ${missingAgents.join(', ')}`);
  assert.deepEqual(missingCommands, [], `Unreachable /harness:* commands: ${missingCommands.join(', ')}`);

  // Thresholded Multi-Role Wave Blueprint: fires on >=2 domains, stays null on single-domain prompts
  const singleDom = routePrompt('Xây API backend thanh toán VietQR', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.equal(singleDom.wavePlan, null, 'Single-domain prompt must NOT emit multi-agent wave tax');

  const fullStack = routePrompt(
    'Thiết kế giao diện React Next.js dashboard, xây API backend thanh toán VietQR, tối ưu database PostgreSQL và deploy Cloudflare Workers',
    { cwd: ROOT, skipVault: true, skipMemory: true }
  );
  assert.ok(fullStack.wavePlan, 'Full-stack multi-domain prompt MUST emit wavePlan');
  assert.deepEqual(
    fullStack.wavePlan.builders,
    ['database-optimizer', 'backend-architect', 'frontend-engineer', 'devops-automator']
  );
  assert.deepEqual(fullStack.wavePlan.verifiers, ['code-reviewer', 'security-auditor', 'ui-qa']);
  assert.deepEqual(fullStack.wavePlan.gates, ['be', 'db', 'devops', 'fe']);
  const waveHint = formatCompactRouteHint(fullStack);
  assert.match(waveHint, /\[Multi-Role Wave\]/);
  assert.ok(waveHint.length <= 480, `Wave hint exceeded 480c cap: ${waveHint.length}`);

  // Workflow & FE script surfacing
  const buildRoute = routePrompt('/harness:build implement slice', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.ok(buildRoute.scripts.includes('analyze-complexity'));
  assert.ok(buildRoute.scripts.includes('ponytail-verify'));
  const feRoute = routePrompt('/harness:fe build landing page', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.equal(feRoute.specialist, 'frontend-engineer');
  assert.equal(feRoute.gateCmd, 'harness gate fe .');
  assert.ok(feRoute.scripts.includes('sloplint'));
  assert.ok(feRoute.scripts.includes('motion-verify'));

  // Single-phrase collision & disambiguation checks
  const cpCommit = routePrompt('Please cherry-pick commit abc123 onto release branch', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.equal(cpCommit.command, '/harness:ship');
  assert.equal(cpCommit.specialist, 'git-manager');

  const pwTest = routePrompt('Run playwright test suite for login flow', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.equal(pwTest.command, 'tdd');
  assert.equal(pwTest.specialist, 'tester');

  const casual = routePrompt('chào bạn, hôm nay khỏe không?', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.equal(casual.matched, false);

  const unknownSlug = routePrompt('/harness:nonexistent-injected-cmd', { cwd: ROOT, skipVault: true, skipMemory: true });
  assert.equal(unknownSlug.matched, false);

  // Verify live hook injection across ALL 3 runtimes (AGY PreInvocation, Claude UserPromptSubmit, Codex UserPromptSubmit)
  for (const [agent, samplePrompt] of [
    ['docs-manager', 'Khởi tạo dự án mới viết tài liệu ARCHITECTURE.md'],
    ['tester', 'Viết unit test và kiểm thử e2e tăng test coverage'],
    ['git-manager', 'Ship bản này tạo pr và git worktree'],
  ]) {
    const agyRes = spawnSync(process.execPath, [BRIDGE, 'antigravity', 'pre-invocation'], {
      input: JSON.stringify({ invocationNum: 0, lastUserInput: samplePrompt, cwd: ROOT }),
      encoding: 'utf8',
    });
    assert.equal(agyRes.status, 0);
    const agyJson = JSON.parse(agyRes.stdout);
    assert.match(agyJson.injectSteps[0].systemMessage.systemMessage, new RegExp(`specialist: ${agent}`));

    const claudeRes = spawnSync(process.execPath, [BRIDGE, 'claude', 'user-prompt'], {
      input: JSON.stringify({ prompt: samplePrompt, cwd: ROOT }),
      encoding: 'utf8',
    });
    assert.equal(claudeRes.status, 0);
    assert.match(JSON.parse(claudeRes.stdout).hookSpecificOutput.additionalContext, new RegExp(`specialist: ${agent}`));

    const codexRes = spawnSync(process.execPath, [BRIDGE, 'codex', 'user-prompt'], {
      input: JSON.stringify({ prompt: samplePrompt, cwd: ROOT }),
      encoding: 'utf8',
    });
    assert.equal(codexRes.status, 0);
    assert.match(JSON.parse(codexRes.stdout).hookSpecificOutput.additionalContext, new RegExp(`specialist: ${agent}`));
  }
});
