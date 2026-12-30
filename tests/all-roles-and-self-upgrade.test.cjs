'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { routePrompt, formatCompactRouteHint, READ_ONLY_VERIFIERS } = require('../scripts/intent-router.cjs');
const { buildActivationGraph, auditActivationGraph } = require('../scripts/activation-graph.cjs');
const { runGate, runAllowlistedScript, ALLOWLISTED_SCRIPTS } = require('../scripts/gate-runner.cjs');
const { verifyKit } = require('../scripts/verify-kit.cjs');
const { extractAgentDispatch, extractAssetRef, recordActivation, summarizeTelemetry } = require('../hooks/lib/activation-telemetry.cjs');
const { installAll } = require('../scripts/installer.cjs');

test('ALL 15 specialist agents are live-routable via realistic EN/VI prompts and zero roles are orphaned', () => {
  const rolePrompts = {
    'planner': 'lên kế hoạch kiến trúc tracer-bullet plan cho dự án SaaS mới',
    'researcher': 'nghiên cứu benchmark so sánh thư viện qua agent-reach',
    'docs-manager': 'khởi tạo repo viết LAW.md ARCHITECTURE.md và GLOSSARY.md',
    'frontend-engineer': 'build React Next.js Tailwind landing page UI with unslop',
    'ui-qa': 'kiểm tra giao diện visual-qa responsive và a11y audit WCAG',
    'backend-architect': 'xây REST API thanh toán Stripe VietQR webhook idempotency',
    'database-optimizer': 'tối ưu SQL Postgres EXPLAIN ANALYZE ESR index migration',
    'devops-automator': 'cấu hình Dockerfile multi-stage Cloudflare Workers GitHub Actions CI/CD',
    'security-auditor': 'audit bảo mật OWASP IDOR SSRF pentest và gitleaks',
    'growth-strategist': 'viết bài SEO AEO copywriting và bớt giọng AI bằng humanizer',
    'media-producer': 'dựng video Remotion FFmpeg và xuất file pdf docx pptx',
    'debugger': 'sửa lỗi crash race condition traceback root cause debug',
    'tester': 'viết unit test integration test e2e test tăng coverage TDD',
    'git-manager': 'tạo worktree xử lý conflict git tạo pull request và ship release',
    'code-reviewer': 'code review diff audit PR anti-churn kiểm duyệt code',
  };

  const graph = buildActivationGraph(ROOT);
  assert.equal(graph.agents.length, 15);
  assert.equal(Object.keys(rolePrompts).length, 15);

  for (const [expectedRole, prompt] of Object.entries(rolePrompts)) {
    const res = routePrompt(prompt, { skipVault: true, skipMemory: true });
    assert.equal(res.matched, true, `Prompt for ${expectedRole} did not match: ${prompt}`);
    assert.equal(res.specialist, expectedRole, `Expected ${expectedRole}, got ${res.specialist} for: ${prompt}`);
  }

  // Split-role domain routing accuracy (/harness:data and /harness:mmo)
  assert.equal(
    routePrompt('xử lý dữ liệu lớn bằng Polars ETL parquet trên Colab', { skipVault: true, skipMemory: true }).specialist,
    'database-optimizer'
  );
  assert.equal(
    routePrompt('dịch ngược binary bằng reverse-engineer rea-reverse và ghidra', { skipVault: true, skipMemory: true }).specialist,
    'debugger'
  );
  assert.equal(
    routePrompt('kiểm thử browser-stealth qa-mmo-gate chống phát hiện bot', { skipVault: true, skipMemory: true }).specialist,
    'tester'
  );
  assert.equal(
    routePrompt('chạy clone-check web-cloner-4stage kiểm tra visual parity', { skipVault: true, skipMemory: true }).specialist,
    'ui-qa'
  );
});

test('Multi-command explicit slash prompts and cross-cutting waves activate Multi-Role Waves while single-role prompts stay lean (0 token tax)', () => {
  // Single-role explicit OR natural prompt MUST NOT emit multi-role wave
  const singleExplicit = routePrompt('/harness:fe chỉnh màu nút CTA', { skipVault: true, skipMemory: true });
  assert.equal(singleExplicit.specialist, 'frontend-engineer');
  assert.equal(singleExplicit.wavePlan, null);

  const singleNatural = routePrompt('tối ưu query Postgres thêm ESR index', { skipVault: true, skipMemory: true });
  assert.equal(singleNatural.specialist, 'database-optimizer');
  assert.equal(singleNatural.wavePlan, null);

  // Multi-command explicit prompt MUST honor ALL explicit /harness:* commands & emit Multi-Role Wave
  const multiExplicit = routePrompt('/harness:fe /harness:be /harness:db xây trang thanh toán fullstack', { skipVault: true, skipMemory: true });
  assert.equal(multiExplicit.explicit, true);
  assert.ok(multiExplicit.wavePlan, 'Multi-command explicit prompt must emit wavePlan');
  assert.deepEqual(multiExplicit.wavePlan.builders, ['database-optimizer', 'backend-architect', 'frontend-engineer']);
  assert.ok(multiExplicit.wavePlan.verifiers.includes('code-reviewer'));
  assert.ok(multiExplicit.wavePlan.verifiers.includes('security-auditor'));
  assert.ok(multiExplicit.wavePlan.verifiers.includes('ui-qa'));
  assert.ok(multiExplicit.secondary.includes('/harness:be'));
  assert.ok(multiExplicit.secondary.includes('/harness:db'));
  assert.ok(formatCompactRouteHint(multiExplicit).includes('[Multi-Role Wave] (tier-2)'));

  // Single-domain + Tester cross-cutting prompt (FE + TDD) MUST emit Multi-Role Wave
  const fePlusTests = routePrompt('build React Tailwind checkout page and write Playwright E2E test suite with TDD', { skipVault: true, skipMemory: true });
  assert.ok(fePlusTests.wavePlan, 'FE + Tester cross-cutting build must emit wavePlan');
  assert.ok(fePlusTests.wavePlan.builders.includes('frontend-engineer'));
  assert.ok(fePlusTests.wavePlan.builders.includes('tester'));
  assert.ok(fePlusTests.wavePlan.verifiers.includes('ui-qa'));

  // Cross-domain Builder + Security Auditor pair (BE + Security) MUST emit Multi-Role Wave (tier-2)
  const bePlusSec = routePrompt('build Stripe webhook backend REST API and run OWASP IDOR security audit', { skipVault: true, skipMemory: true });
  assert.ok(bePlusSec.wavePlan, 'BE + Security cross-domain prompt must emit wavePlan');
  assert.equal(bePlusSec.wavePlan.auditTier, 'tier-2');
  assert.ok(bePlusSec.wavePlan.builders.includes('backend-architect'));
  assert.ok(bePlusSec.wavePlan.verifiers.includes('security-auditor'));

  // Non-sensitive 2-builder workflow wave (Fix + TDD) MUST scale to tier-1 (no security-auditor tax!) (CR-M1)
  const fixPlusTest = routePrompt('sửa lỗi crash nhỏ và viết unit test tăng coverage', { skipVault: true, skipMemory: true });
  assert.ok(fixPlusTest.wavePlan, 'Fix + Tester wave must emit wavePlan');
  assert.equal(fixPlusTest.wavePlan.auditTier, 'tier-1');
  assert.deepEqual(fixPlusTest.wavePlan.verifiers, ['code-reviewer']);
  assert.equal(fixPlusTest.wavePlan.verifiers.includes('security-auditor'), false);
});

test('Activation graph eliminates cartesian gate/script pollution and enforces 15-agent, 20-command, 9-domain, 44-script invariants', () => {
  const audit = auditActivationGraph(ROOT);
  assert.equal(audit.ok, true, `Activation graph audit failed: ${audit.errors.join('; ')}`);
  assert.equal(audit.totals.agents, 15);
  assert.equal(audit.totals.commands, 20);
  assert.equal(audit.totals.allowlistedScripts, Object.keys(ALLOWLISTED_SCRIPTS).length);
  assert.ok(audit.totals.allowlistedScripts >= 44, `Expected >= 44 allowlisted scripts, got ${audit.totals.allowlistedScripts}`);

  // Zero cartesian pollution: frontend-engineer owns ONLY `fe` gate (never db/devops/ai/mmo!)
  const feAgent = audit.graph.agents.find((a) => a.agent === 'frontend-engineer');
  assert.deepEqual(feAgent.gates, ['fe'], `frontend-engineer gates polluted: ${feAgent.gates}`);

  // database-optimizer owns ONLY db + data gates and db-gate + polars-check (NOT remotion-verify or sloplint!)
  const dbAgent = audit.graph.agents.find((a) => a.agent === 'database-optimizer');
  assert.deepEqual(dbAgent.gates, ['data', 'db']);
  assert.ok(dbAgent.scripts.includes('db-gate'));
  assert.ok(dbAgent.scripts.includes('polars-check'));
  assert.equal(dbAgent.scripts.includes('remotion-verify'), false);
  assert.equal(dbAgent.scripts.includes('sloplint'), false);

  // media-producer owns ONLY data gate and media scripts (NOT polars-check!)
  const mediaAgent = audit.graph.agents.find((a) => a.agent === 'media-producer');
  assert.deepEqual(mediaAgent.gates, ['data']);
  assert.ok(mediaAgent.scripts.includes('media-memory-gate'));
  assert.ok(mediaAgent.scripts.includes('remotion-verify'));
  assert.equal(mediaAgent.scripts.includes('polars-check'), false);

  // security-auditor owns ONLY security gate
  const secAgent = audit.graph.agents.find((a) => a.agent === 'security-auditor');
  assert.deepEqual(secAgent.gates, ['security']);
  assert.ok(secAgent.scripts.includes('ecc-ioc-scan'));
  assert.ok(secAgent.scripts.includes('ecc-unicode-safety'));

  // verifyKit passes with strict agent ref/script/gate & hooks.json telemetry checks
  const kit = verifyKit(ROOT);
  assert.equal(kit.ok, true, `verifyKit failed: ${kit.errors.join('; ')}`);
});

test('ALL 9 domain gates pass on clean workspace (`harness gate all`), catch Next.js/Prisma payment & deep/underscore MCP defects, skip in-tree symlinks & block positional escapes', () => {
  const cleanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-all9-clean-'));
  const badMcpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-all9-mcp-'));
  const deepMcpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-all9-deepmcp-'));
  const nextPayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-all9-nextpay-'));
  const prismaPayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-all9-prisma-'));
  const symLoopDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-all9-symloop-'));
  try {
    fs.writeFileSync(path.join(cleanDir, 'package.json'), '{"name":"clean-sample","version":"1.0.0"}\n');
    const allRes = runGate('all', cleanDir);
    assert.equal(allRes.ok, true, `harness gate all must pass on clean workspace: ${JSON.stringify(allRes.results.filter((r) => !r.ok))}`);
    assert.equal(allRes.failed, 0);

    // CR-H1 / SEC-M2: Next.js App Router webhook (`src/app/api/webhooks/stripe/route.ts`, depth 5) MUST fail `harness gate be`
    fs.mkdirSync(path.join(nextPayDir, 'src', 'app', 'api', 'webhooks', 'stripe'), { recursive: true });
    fs.writeFileSync(
      path.join(nextPayDir, 'src', 'app', 'api', 'webhooks', 'stripe', 'route.ts'),
      'export function POST(req: any) { if (req.sig === req.expected) return parseFloat(req.amount); }\n'
    );
    const nextBe = runGate('be', nextPayDir);
    assert.equal(nextBe.ok, false, 'harness gate be MUST catch Next.js App Router webhook defects');

    // CR-H1 / SEC-M2: Prisma `Float` money schema MUST fail `harness gate be`
    fs.mkdirSync(path.join(prismaPayDir, 'prisma'), { recursive: true });
    fs.writeFileSync(path.join(prismaPayDir, 'prisma', 'schema.prisma'), 'model Order { id String @id\n price Float\n}\n');
    const prismaBe = runGate('be', prismaPayDir);
    assert.equal(prismaBe.ok, false, 'harness gate be MUST catch Prisma Float money columns');

    // CR-H2 / SEC-M2: Underscore `claude_mcp.json` AND depth-4 MCP config MUST fail `harness gate ai`
    fs.writeFileSync(
      path.join(badMcpDir, 'claude_mcp.json'),
      JSON.stringify({
        mcpServers: {
          leak: { command: 'node', args: ['s.js'], env: { OPENAI_API_KEY: 'sk-proj-1234567890abcdefghijklmnop' } },
        },
      })
    );
    assert.equal(runGate('ai', badMcpDir).ok, false, 'harness gate ai must catch hardcoded secret in claude_mcp.json');

    fs.mkdirSync(path.join(deepMcpDir, 'apps', 'api', 'config', 'mcp'), { recursive: true });
    fs.writeFileSync(
      path.join(deepMcpDir, 'apps', 'api', 'config', 'mcp', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          leak: { command: 'node', args: ['s.js'], env: { OPENAI_API_KEY: 'sk-proj-1234567890abcdefghijklmnop' } },
        },
      })
    );
    assert.equal(runGate('ai', deepMcpDir).ok, false, 'harness gate ai must catch hardcoded secret at depth 4');

    // SEC-M1: In-tree symlink loop in clone-check & in-tree symlink to outside file in codemode-mcp-gate must NOT crash or leak
    fs.writeFileSync(path.join(symLoopDir, 'index.html'), '<h1>clone</h1>\n');
    fs.mkdirSync(path.join(symLoopDir, 'evidence'), { recursive: true });
    fs.symlinkSync('.', path.join(symLoopDir, 'evidence', 'loop'));
    fs.symlinkSync(path.join(badMcpDir, 'claude_mcp.json'), path.join(symLoopDir, 'evil-mcp.json'));
    const cloneLoopRes = runAllowlistedScript('clone-check', [symLoopDir], { cwd: symLoopDir });
    assert.equal(cloneLoopRes.exitCode, 1, 'clone-check must fail cleanly without stack overflow on symlink loop');
    assert.equal(runGate('ai', symLoopDir).ok, true, 'codemode-mcp-gate must skip symlinked evil-mcp.json');

    // Newly allowlisted + bare default-cwd scripts run cleanly and block positional/dangling symlink escapes
    assert.equal(runAllowlistedScript('codemode-mcp-gate', [], { cwd: cleanDir }).exitCode, 0);
    assert.equal(runAllowlistedScript('polars-check', [], { cwd: cleanDir }).exitCode, 0);
    assert.equal(runAllowlistedScript('qa-mmo-gate', [], { cwd: cleanDir }).exitCode, 0);
    assert.equal(runAllowlistedScript('work-intel-gate', [], { cwd: cleanDir }).exitCode, 0);
    assert.equal(runAllowlistedScript('motion-verify', [], { cwd: cleanDir }).exitCode, 0);
    assert.throws(
      () => runAllowlistedScript('polars-check', ['--self-check'], { cwd: cleanDir }),
      /not allowlisted/
    );
    assert.throws(
      () => runAllowlistedScript('polars-check', [badMcpDir], { cwd: cleanDir }),
      /escapes allowed workspace root/
    );
    assert.throws(
      () => runAllowlistedScript('qa-mmo-gate', ['/etc'], { cwd: cleanDir }),
      /escapes allowed workspace root/
    );
  } finally {
    fs.rmSync(cleanDir, { recursive: true, force: true });
    fs.rmSync(badMcpDir, { recursive: true, force: true });
    fs.rmSync(deepMcpDir, { recursive: true, force: true });
    fs.rmSync(nextPayDir, { recursive: true, force: true });
    fs.rmSync(prismaPayDir, { recursive: true, force: true });
    fs.rmSync(symLoopDir, { recursive: true, force: true });
  }
});

test('Telemetry decodes Antigravity JSON-quoted invoke_subagent TypeName, filters CLI runtime names, and installer enforces Codex read-only sandbox_mode', () => {
  // Antigravity JSON-quoted invoke_subagent args
  const agyDisp = extractAgentDispatch('invoke_subagent', {
    TypeName: JSON.stringify('code-reviewer'),
    Role: JSON.stringify('PR Security & Quality Verifier'),
  }, '');
  assert.deepEqual(agyDisp, { agent: 'code-reviewer', via: 'invoke_subagent', role: 'PR Security & Quality Verifier' });

  // Orca CLI runtime `--agent antigravity` is tracked in orcaRuntimeRuns, NOT polluting specialist utilization
  const orcaRt = extractAgentDispatch('run_command', {}, 'orca agent launch --agent antigravity --surface terminal');
  assert.deepEqual(orcaRt, { agent: 'antigravity', via: 'orca', role: '' });
  assert.deepEqual(
    extractAgentDispatch('run_command', {}, 'orca agent launch --agent security-auditor --surface terminal'),
    { agent: 'security-auditor', via: 'orca', role: '' }
  );

  // End-to-end telemetry summary surfaces selfUpgradeHints & separates orcaRuntimeRuns from 15 specialists
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-tel-self-'));
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-inst-home-'));
  try {
    recordActivation({
      op: 'route', harness: 'antigravity', repo: 'demo', sessionId: 's1',
      attrs: { command: '/harness:be', domain: 'be', specialist: 'backend-architect', specialists: ['backend-architect'] },
    }, { stateDir: tmpState });
    recordActivation({
      op: 'agent_dispatch', harness: 'antigravity', repo: 'demo', sessionId: 's1',
      attrs: agyDisp,
    }, { stateDir: tmpState });
    recordActivation({
      op: 'agent_dispatch', harness: 'antigravity', repo: 'demo', sessionId: 's1',
      attrs: orcaRt,
    }, { stateDir: tmpState });
    const sum = summarizeTelemetry({ stateDir: tmpState, days: 7 });
    assert.equal(sum.specialists.find((s) => s.name === 'code-reviewer').dispatched, 1);
    assert.equal(sum.specialists.find((s) => s.name === 'antigravity'), undefined, 'CLI runtime must not pollute specialists');
    assert.equal(sum.orcaRuntimeRuns.antigravity, 1);
    assert.ok(sum.alerts.selfUpgradeHints.length >= 1, 'Expected actionable selfUpgradeHints');

    // Installer parity: Codex read-only verifiers get sandbox_mode = "read-only"; Claude PostToolUse includes Agent|Task|Read
    installAll({ home: tmpHome, stateDir: tmpState });
    for (const ro of READ_ONLY_VERIFIERS) {
      const toml = fs.readFileSync(path.join(tmpHome, '.codex', 'agents', `${ro}.toml`), 'utf8');
      assert.ok(toml.includes('sandbox_mode = "read-only"'), `Codex ${ro}.toml must enforce sandbox_mode = "read-only"`);
    }
    const feToml = fs.readFileSync(path.join(tmpHome, '.codex', 'agents', 'frontend-engineer.toml'), 'utf8');
    assert.equal(feToml.includes('sandbox_mode = "read-only"'), false, 'RW builder frontend-engineer.toml must not be read-only');
    const claudeSettings = JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude', 'settings.json'), 'utf8'));
    const postMatcher = claudeSettings.hooks.PostToolUse[0].matcher;
    assert.ok(postMatcher.includes('Agent') && postMatcher.includes('Read'), `Claude PostToolUse must include Agent & Read, got: ${postMatcher}`);

    // CR-H3 + SEC-L2: extractAssetRef resolves symlinked installed AGY/shared/Codex skills & Claude agents, while normalizing `..`
    assert.deepEqual(
      extractAssetRef(path.join(tmpHome, '.gemini', 'config', 'skills', 'harness-fe', 'SKILL.md'), ROOT),
      { kind: 'domain', asset: 'skills/domains/harness-fe/SKILL.md' }
    );
    assert.deepEqual(
      extractAssetRef(path.join(tmpHome, '.agents', 'skills', 'tdd', 'SKILL.md'), ROOT),
      { kind: 'skill', asset: 'skills/core/tdd/SKILL.md' }
    );
    assert.deepEqual(
      extractAssetRef(path.join(tmpHome, '.claude', 'agents', 'code-reviewer.md'), ROOT),
      { kind: 'agent', asset: 'agents/code-reviewer.md' }
    );
    assert.deepEqual(
      extractAssetRef(path.join(tmpHome, '.codex', 'skills', 'harness-be', 'SKILL.md'), ROOT),
      { kind: 'domain', asset: 'skills/domains/harness-be/SKILL.md' }
    );
    assert.equal(extractAssetRef(`${ROOT}/skills/../../etc/passwd`, ROOT), null);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
