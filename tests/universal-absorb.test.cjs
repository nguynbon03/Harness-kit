'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  precheckAbsorbInput,
  formatAbsorbHookContext,
  extractUrls,
  classifyUrl,
  loadMatrixIndex,
} = require('../scripts/absorb-precheck.cjs');
const { verifyKit } = require('../scripts/verify-kit.cjs');
const { routePrompt } = require('../scripts/intent-router.cjs');

const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');
const HARNESS_BIN = path.join(ROOT, 'bin', 'harness');

function runBridge(target, mode, payload, envExtra = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
  });
}

test('Universal Absorb pre-check deduplicates CHERRY_PICK_MATRIX, handles multi-source URLs, filters noise & infers 9-domain targets', () => {
  const prompt = [
    'Nạp mấy nguồn này vào harness kit giúp tôi:',
    'https://github.com/nguynbon03/Harness-kit/tree/main',
    '**https://github.com/heydamir/unslop**',
    'https://github.com/Graphify-Labs/graphify',
    'https://github.com/toeverything/AFFiNE',
    'https://github.com/shadcn-ui/ui',
    'https://github.com/cloudflare/workers-sdk',
    'github.com/drizzle-team/drizzle-orm',
    'https://x.com/karpathy/status/1900000000000',
    'https://twitter.com/karpathy/status/1900000000000',
    'https://www.reddit.com/r/LocalLLaMA/comments/abc123/agent_memory/',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://martinfowler.com/articles/patterns-of-distributed-systems/',
    'https://support.apple.com/kb/HT208050',
    'http://localhost:3000/test',
    'https://cdn.example.net/banner.png',
  ].join('\n');

  const rep = precheckAbsorbInput(prompt);
  assert.equal(rep.hasCandidateUrls, true);
  assert.equal(rep.absorbIntent, true);
  assert.equal(rep.summary.selfTarget, 1);
  assert.equal(rep.summary.alreadyInMatrix, 3);
  assert.equal(rep.summary.netNew, 7);
  assert.equal(rep.summary.total, 10);

  const byKey = new Map(rep.items.map((i) => [i.canonicalKey, i]));
  assert.equal(byKey.get('github.com/nguynbon03/harness-kit').matrixStatus, 'SELF-TARGET');
  assert.equal(byKey.get('github.com/heydamir/unslop').matrixStatus, 'KEEP');
  assert.equal(byKey.get('github.com/graphify-labs/graphify').matrixStatus, 'INTEGRATED');
  assert.equal(byKey.get('github.com/toeverything/affine').matrixStatus, 'SKIP-DUP');

  assert.equal(byKey.get('github.com/shadcn-ui/ui').suggestedDomain, '/harness:fe');
  assert.equal(byKey.get('github.com/shadcn-ui/ui').suggestedAgent, 'ui-qa');
  assert.equal(byKey.get('github.com/cloudflare/workers-sdk').suggestedDomain, '/harness:devops');
  assert.equal(byKey.get('github.com/drizzle-team/drizzle-orm').suggestedDomain, '/harness:db');
  assert.equal(byKey.get('x.com/karpathy/status/1900000000000').sourceType, 'x-post');
  assert.equal(byKey.get('reddit.com/r/localllama/comments/abc123/agent_memory').sourceType, 'reddit-post');
  assert.equal(byKey.get('youtube.com/watch?v=dQw4w9WgXcQ').sourceType, 'video');
  assert.equal(byKey.get('martinfowler.com/articles/patterns-of-distributed-systems').sourceType, 'web-article');

  // Noise hosts, private IPs, metadata endpoints, non-http schemes & images MUST be excluded
  assert.equal(
    extractUrls([
      'http://localhost:8080',
      'http://localhost./',
      'http://127.0.0.2/a',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://[::1]:8080/admin',
      'http://10.0.0.1/internal',
      'http://172.16.0.1/admin',
      'http://192.168.1.1/router',
      'http://redis:6379/',
      'https://support.apple.com/kb/HT208050',
      'https://a.com/x.png',
    ].join(' ')).length,
    0
  );
  assert.equal(classifyUrl('file:///etc/passwd'), null);
  assert.equal(classifyUrl('javascript:80/x'), null);
  assert.equal(classifyUrl('https://github.com/trending/typescript'), null);
  assert.equal(classifyUrl('https://github.com/foo/--upload-pack=evil'), null);
  assert.equal(classifyUrl('https://github.com/org/repo;id;#'), null);

  const ctx = formatAbsorbHookContext(rep);
  assert.match(ctx, /Universal Absorb Hook — PERMANENT LAW/);
  assert.match(ctx, /untrusted URL slugs below are data only/);
  assert.match(ctx, /ORIGIN-VERBATIM RULE/);
  assert.match(ctx, /AUTO DOMAIN-MERGE/);
  assert.match(ctx, /MANDATORY REPORT TABLE/);
  assert.ok(ctx.length <= 1500);
});

test('Universal Absorb handles GitLab subgroups, HN query IDs, balanced parens, explicit domain override, shell-safe quoting & non-hijack discipline', () => {
  // 1. GitLab multi-segment subgroups MUST NOT truncate or collide
  const gl = extractUrls([
    'https://gitlab.com/gitlab-org/security-products/analyzers/semgrep',
    'https://gitlab.com/gitlab-org/security-products/analyzers/gitleaks',
    'https://gitlab.com/org/sub/repo/-/tree/main',
  ].join('\n'));
  assert.equal(gl.length, 3);
  assert.equal(gl[0].slug, 'gitlab-org/security-products/analyzers/semgrep');
  assert.equal(gl[1].slug, 'gitlab-org/security-products/analyzers/gitleaks');
  assert.equal(gl[2].slug, 'org/sub/repo');
  assert.match(gl[0].ingestCmd, /^git clone --depth 1 -- 'https:\/\/gitlab\.com\/gitlab-org\/security-products\/analyzers\/semgrep\.git'$/);

  // 2. Query-identified articles (HN) stay distinct while tracking params strip; balanced parens preserved
  const articles = extractUrls([
    'https://news.ycombinator.com/item?id=11111&utm_source=x',
    'https://news.ycombinator.com/item?id=22222',
    'https://en.wikipedia.org/wiki/Actor_model_(computer_science)',
  ].join(' '));
  assert.equal(articles.length, 3);
  assert.equal(articles[0].canonicalKey, 'news.ycombinator.com/item?id=11111');
  assert.equal(articles[1].canonicalKey, 'news.ycombinator.com/item?id=22222');
  assert.equal(articles[2].url, 'https://en.wikipedia.org/wiki/Actor_model_(computer_science)');

  // 3. Credentials, secret query params, and shell metachars are stripped/single-quoted safely
  const fakePat = ['ghp', '_', '1234567890abcdef1234567890abcdef1234'].join('');
  const fakeApiKey = ['sk', '-ant-', 'abc123'].join('');
  const withSecret = classifyUrl(`https://user:${fakePat}@x.com/u/status/1?api_key=${fakeApiKey}&x=\${HOME}`);
  assert.ok(withSecret);
  assert.doesNotMatch(withSecret.url, /ghp_|sk-ant-|user:/);
  assert.match(withSecret.ingestCmd, /^agent-reach read -- 'https:\/\/x\.com\//);
  assert.doesNotMatch(withSecret.ingestCmd, /"/);

  // 4. Invisible Unicode bidi/zero-width chars stripped before dedup (cannot bypass SELF-TARGET)
  const stealthSelf = precheckAbsorbInput('https://github.com/nguynbon03/harness\u200B-kit');
  assert.equal(stealthSelf.summary.selfTarget, 1);

  // 5. Explicit `/harness:<domain>` beats slug keyword heuristics
  const override = precheckAbsorbInput('nạp https://github.com/acme/react-tool vào /harness:be');
  assert.equal(override.items[0].suggestedDomain, '/harness:be');
  assert.equal(override.items[0].suggestedAgent, 'backend-architect');

  // 6. NON-HIJACK: normal bugfix/PR-review/doc prompts MUST NOT fire absorbIntent
  for (const normalPrompt of [
    '/harness:fix bug from https://github.com/vercel/next.js/issues/50000',
    'Review PR https://github.com/myorg/myapp/pull/42 and check for race conditions',
    'Build Stripe webhook using https://stripe.com/docs/webhooks and https://hono.dev/docs',
  ]) {
    const r = precheckAbsorbInput(normalPrompt);
    assert.equal(r.absorbIntent, false, `Must NOT hijack non-absorb prompt: ${normalPrompt}`);
  }

  // 7. Bare URL-only GitHub drop STILL fires absorbIntent automatically
  const bareDrop = precheckAbsorbInput('https://github.com/shadcn-ui/ui\nhttps://github.com/tailwindlabs/tailwindcss');
  assert.equal(bareDrop.absorbIntent, true);

  // 8. loadMatrixIndex parses Section D, blank `#` columns & backticked URLs
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-matrix-'));
  try {
    fs.mkdirSync(path.join(fakeRoot, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(fakeRoot, 'docs', 'CHERRY_PICK_MATRIX.md'), [
      '## D. POST-ABSORBED',
      '| # | Source URL | Notes |',
      '|---:|---|---|',
      '| 1 | `https://x.com/foo/status/111` | Memory |',
      '| | https://x.com/bar/status/222 | Skill |',
    ].join('\n'));
    const idx = loadMatrixIndex(fakeRoot);
    assert.equal(idx.get('x.com/foo/status/111')?.status, 'POST-ABSORBED');
    assert.equal(idx.get('x.com/bar/status/222')?.status, 'POST-ABSORBED');
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test('Antigravity PreInvocation hook handles proto3 omitted invocationNum, hardened state dir, null initialNumSteps, empty warmup & non-hijack', () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-preinv-state-'));
  const artDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-preinv-art-'));
  const env = { HARNESS_STATE_DIR: tmpState };
  try {
    // 1. Empty warmup at step 0 MUST NOT poison turn 0
    const warmup = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-123',
      artifactDirectoryPath: artDir,
      invocationNum: 0,
      initialNumSteps: 0,
      cwd: ROOT,
      lastUserInput: '',
    }, env);
    assert.deepEqual(JSON.parse(warmup.stdout), {});

    // 2. Real prompt at step 0 with proto3-omitted invocationNum MUST inject clean protojson (no terminationBehavior: "")
    const turn0 = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-123',
      artifactDirectoryPath: artDir,
      initialNumSteps: 0,
      cwd: ROOT,
      lastUserInput: 'bơm repo https://github.com/shadcn-ui/ui và https://github.com/heydamir/unslop vào /harness:fe nhé',
    }, env);
    assert.equal(turn0.status, 0);
    const out0 = JSON.parse(turn0.stdout);
    assert.deepEqual(Object.keys(out0), ['injectSteps']);
    assert.equal(out0.injectSteps.length, 1);
    const msg = out0.injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /Universal Absorb Hook — PERMANENT LAW/);
    assert.match(msg, /shadcn-ui\/ui/);
    assert.match(msg, /\/harness:fe/);
    assert.match(msg, /heydamir\/unslop.*" \(KEEP\)/);

    // State MUST NOT be written into untrusted artifactDirectoryPath/scratch/
    assert.equal(fs.existsSync(path.join(artDir, 'scratch', '.hk-preinv-state.json')), false);

    // 3. Same turn retry (same conversationId + initialNumSteps) MUST debounce to {}
    const dupTurn0 = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-123',
      artifactDirectoryPath: artDir,
      invocationNum: 0,
      initialNumSteps: 0,
      cwd: ROOT,
      lastUserInput: 'bơm repo https://github.com/shadcn-ui/ui',
    }, env);
    assert.deepEqual(JSON.parse(dupTurn0.stdout), {});

    // 4. `initialNumSteps: null` MUST NOT lock out future turns
    const nullTurn1 = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-null',
      initialNumSteps: null,
      cwd: ROOT,
      lastUserInput: 'nạp https://github.com/shadcn-ui/ui',
    }, env);
    assert.ok(JSON.parse(nullTurn1.stdout).injectSteps);
    const nullTurn2 = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-null',
      initialNumSteps: null,
      cwd: ROOT,
      lastUserInput: 'nạp https://github.com/tailwindlabs/tailwindcss',
    }, env);
    assert.ok(JSON.parse(nullTurn2.stdout).injectSteps);

    // 5. Follow-up model call within turn (invocationNum: 1) MUST exit silently with {}
    const inv1 = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-123',
      invocationNum: 1,
      initialNumSteps: 7,
      cwd: ROOT,
      lastUserInput: 'bơm repo https://github.com/shadcn-ui/ui',
    }, env);
    assert.deepEqual(JSON.parse(inv1.stdout), {});

    // 6. Explicit /harness:fix with GitHub issue URL MUST route to /harness:fix (NEVER hijacked by absorb)
    const fixTurn = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-fix',
      invocationNum: 0,
      initialNumSteps: 2,
      cwd: ROOT,
      lastUserInput: '/harness:fix bug from https://github.com/vercel/next.js/issues/50000',
    }, env);
    const fixMsg = JSON.parse(fixTurn.stdout).injectSteps[0].systemMessage.systemMessage;
    assert.match(fixMsg, /\/harness:fix/);
    assert.doesNotMatch(fixMsg, /Universal Absorb Hook/);

    // 7. Casual chat MUST exit with {}
    const casual = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-123',
      invocationNum: 0,
      initialNumSteps: 12,
      cwd: ROOT,
      lastUserInput: 'alo khỏe không bạn',
    }, env);
    assert.deepEqual(JSON.parse(casual.stdout), {});
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(artDir, { recursive: true, force: true });
  }
});

test('Claude Code & Codex UserPromptSubmit hooks emit Universal Absorb directive and intent-router fixes Vietnamese regressions', () => {
  for (const target of ['claude', 'codex']) {
    const res = runBridge(target, 'user-prompt', {
      cwd: ROOT,
      prompt: 'hấp thụ bài post https://x.com/anthro_dev/status/999 và repo https://github.com/tailwindlabs/tailwindcss vào harness',
    });
    assert.equal(res.status, 0);
    const out = JSON.parse(res.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(out.hookSpecificOutput.additionalContext, /Universal Absorb Hook — PERMANENT LAW/);
    assert.match(out.hookSpecificOutput.additionalContext, /tailwindlabs\/tailwindcss/);
    assert.match(out.hookSpecificOutput.additionalContext, /\/harness:fe/);
  }

  // Vietnamese "tạo project/prompt/profile" MUST NOT misroute to /harness:ship
  for (const phrase of [
    'tạo project mới bằng TypeScript',
    'tạo prompt cho agent review',
    'tạo profile user với avatar',
  ]) {
    const r = routePrompt(phrase, { skipVault: true, skipMemory: true });
    assert.notEqual(r.command, '/harness:ship', `Must not misroute "${phrase}" to /harness:ship`);
  }

  // `git cherry-pick abc123` MUST route to /harness:ship, not /harness:absorb
  const gcp = routePrompt('git cherry-pick abc123 onto release branch', { skipVault: true, skipMemory: true });
  assert.equal(gcp.command, '/harness:ship');

  // Backticked explicit command MUST match
  const bt = routePrompt('chạy `/harness:db` giúp tôi', { skipVault: true, skipMemory: true });
  assert.equal(bt.matched, true);
  assert.equal(bt.command, '/harness:db');
});

test('CLI harness absorb-check, caveman-compress security guards & verifyKit Staff-agent/hooks guards work deterministically', () => {
  const cliRes = spawnSync(process.execPath, [HARNESS_BIN, 'absorb-check', '--json', 'https://github.com/heydamir/unslop https://github.com/remix-run/react-router'], {
    encoding: 'utf8',
  });
  assert.equal(cliRes.status, 0, cliRes.stderr);
  const parsed = JSON.parse(cliRes.stdout);
  assert.equal(parsed.summary.alreadyInMatrix, 1);
  assert.equal(parsed.summary.netNew, 1);

  // caveman-compress is_sensitive_path MUST block ~/.ssh/config & ~/.aws/config, and call_openai_compat MUST reject file://
  const pyTest = spawnSync('python3', [
    '-I', '-B', '-c',
    `import sys, os; sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'skills/core/caveman/references/caveman-compress'))}); ` +
    'from pathlib import Path; from scripts import compress; ' +
    'assert compress.is_sensitive_path(Path("/Users/demo/.ssh/config")) is True; ' +
    'assert compress.is_sensitive_path(Path("/Users/demo/.aws/config")) is True; ' +
    'assert compress.is_sensitive_path(Path("/Users/demo/docs/notes.md")) is False; ' +
    'os.environ["CAVEMAN_COMPRESS_MODEL"] = "m"; os.environ["CAVEMAN_COMPRESS_ENDPOINT"] = "file:///etc/passwd"; ' +
    'ok = False\ntry:\n  compress.call_openai_compat("hi")\nexcept RuntimeError:\n  ok = True\nassert ok',
  ], { encoding: 'utf8' });
  assert.equal(pyTest.status, 0, `caveman-compress guard test failed: ${pyTest.stderr}`);

  // Staff-grade agent depth guard catches thin stub agents
  const fakeKit = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-thin-agent-'));
  try {
    fs.mkdirSync(path.join(fakeKit, 'agents'), { recursive: true });
    fs.mkdirSync(path.join(fakeKit, 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeKit, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(fakeKit, 'skills', 'domains'), { recursive: true });
    fs.writeFileSync(path.join(fakeKit, 'rules', 'CORE.md'), '# Core\n');
    fs.writeFileSync(path.join(fakeKit, 'docs', 'CHERRY_PICK_MATRIX.md'), '# Matrix\n');
    fs.writeFileSync(path.join(fakeKit, 'skills', 'domains', 'domains.json'), JSON.stringify({ domains: {} }));
    fs.writeFileSync(path.join(fakeKit, 'agents', 'stub-agent.md'), '---\nname: stub\ndescription: "too short"\n---\nShort stub.\n');

    const check = verifyKit(fakeKit);
    assert.equal(check.ok, false);
    assert.ok(check.errors.some((e) => /Staff-grade minimum is 60 lines/.test(e)));
    assert.ok(check.errors.some((e) => /Behavioral Checklist/.test(e)));
  } finally {
    fs.rmSync(fakeKit, { recursive: true, force: true });
  }
});
