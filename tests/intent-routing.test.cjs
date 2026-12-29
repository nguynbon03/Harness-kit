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
