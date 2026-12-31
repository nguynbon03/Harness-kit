'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');
const HARNESS_BIN = path.join(ROOT, 'bin', 'harness');

const { installAll } = require('../scripts/installer.cjs');
const { auditAllAgents } = require('../scripts/agent-parity.cjs');
const { extractAgentDispatch } = require('../hooks/lib/activation-telemetry.cjs');
const {
  DOMAIN_BUILDER_MAP,
  classifyFileDomain,
  recordCodeEdit,
  recordSpecialistDispatch,
  recordVerifyOutcome,
  evaluateSpecialistCompliance,
} = require('../hooks/lib/turn-state.cjs');

function runBridge(target, mode, payload, extraEnv = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

test('All 15 specialist agents pass cross-harness role readiness, live routing, read-only sandbox & Claude MCP parity (plus tamper detection)', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-15agents-home-'));
  try {
    installAll({ home: fakeHome });
    const audit = auditAllAgents(ROOT, { home: fakeHome });
    assert.equal(audit.ok, true, `15-agent audit failed: ${audit.errors.join(' | ')}`);
    assert.equal(audit.total, 15);
    assert.equal(audit.readOnlyCount, 4);
    assert.equal(audit.executionCount, 11);

    // Verify Claude Code read-only agents have ZERO write/Bash/NotebookEdit/mutating-MCP tools AND HAVE read-only MCP access
    for (const roAgent of ['code-reviewer', 'security-auditor', 'ui-qa', 'researcher']) {
      const cRaw = fs.readFileSync(path.join(fakeHome, '.claude', 'agents', `${roAgent}.md`), 'utf8');
      const toolsLine = (cRaw.match(/^tools:\s*(.+)$/m) || [])[1] || '';
      assert.equal(/\b(?:Edit|MultiEdit|Write|NotebookEdit|Bash|mcp__harness__harness_memory_learn)\b/.test(toolsLine), false, `${roAgent} leaked mutating tool`);
      if (roAgent === 'researcher') {
        assert.match(toolsLine, /mcp__harness__harness_vault_search/);
      } else {
        assert.match(toolsLine, /mcp__harness__harness_audit_diff/);
      }
      const xRaw = fs.readFileSync(path.join(fakeHome, '.codex', 'agents', `${roAgent}.toml`), 'utf8');
      assert.match(xRaw, /sandbox_mode = "read-only"/);
    }

    // Tampering read-only agent with NotebookEdit or harness_memory_learn MUST fail auditAllAgents (M2 / M-3 regression!)
    const secAgentFile = path.join(fakeHome, '.claude', 'agents', 'security-auditor.md');
    const origSec = fs.readFileSync(secAgentFile, 'utf8');
    fs.writeFileSync(secAgentFile, origSec.replace('tools: Read,', 'tools: Read, NotebookEdit, mcp__harness__harness_memory_learn,'));
    const tamperedAudit = auditAllAgents(ROOT, { home: fakeHome });
    assert.equal(tamperedAudit.ok, false);
    assert.ok(tamperedAudit.errors.some((e) => /security-auditor.*mutating\/non-allowlisted/i.test(e)));
    fs.writeFileSync(secAgentFile, origSec);

    // DOMAIN_BUILDER_MAP.security MUST be an execution builder, NEVER read-only security-auditor (H-3 regression!)
    assert.equal(DOMAIN_BUILDER_MAP.security, 'backend-architect');

    // Extended domain classification covers directories, security hooks & data/growth .tsx/.html precedence (M-1 regression!)
    assert.equal(classifyFileDomain('src/components/Button.tsx'), 'fe');
    assert.equal(classifyFileDomain('src/routes/orders.ts'), 'be');
    assert.equal(classifyFileDomain('migrations/001_init.sql'), 'db');
    assert.equal(classifyFileDomain('Dockerfile'), 'devops');
    assert.equal(classifyFileDomain('src/auth/jwt.ts'), 'security');
    assert.equal(classifyFileDomain('src/auth/login.ts'), 'security');
    assert.equal(classifyFileDomain('src/security/policy.ts'), 'security');
    assert.equal(classifyFileDomain('hooks/pre-tool-guard.cjs'), 'security');
    assert.equal(classifyFileDomain('tests/orders.test.cjs'), 'tests');
    assert.equal(classifyFileDomain('src/etl/polars_job.py'), 'data');
    assert.equal(classifyFileDomain('remotion/HeroVideo.tsx'), 'data');
    assert.equal(classifyFileDomain('src/seo/sitemap.ts'), 'growth');
    assert.equal(classifyFileDomain('seo/MetaHead.tsx'), 'growth');
    assert.equal(classifyFileDomain('src/mcp/server.ts'), 'ai');

    // Live CLI `harness agents --days 30 --json` honors --days and rejects unknown flags (M-3 regression!)
    const cli = spawnSync(process.execPath, [HARNESS_BIN, 'agents', '--days', '30', '--json'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.total, 15);
    assert.equal(parsed.days, 30);

    const badFlag = spawnSync(process.execPath, [HARNESS_BIN, 'agents', '--unknown-flag'], { encoding: 'utf8' });
    assert.equal(badFlag.status, 2);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('Runtime Monolith Breaker & Tier-2 Builder!=Breaker Stop Gate enforce specialist dispatch across Antigravity & Claude (surviving npm test)', () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-monolith-state-'));
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-monolith-repo-'));
  const env = { HARNESS_STATE_DIR: tmpState };

  try {
    spawnSync('git', ['init', '-q'], { cwd: tmpRepo });
    fs.mkdirSync(path.join(tmpRepo, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, 'src', 'routes'), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, 'src', 'auth'), { recursive: true });

    const feFile = path.join(tmpRepo, 'src', 'components', 'PayButton.tsx');
    const beFile = path.join(tmpRepo, 'src', 'routes', 'pay.ts');
    const authFile = path.join(tmpRepo, 'src', 'auth', 'login.ts');
    const plainFile = path.join(tmpRepo, 'index.js');
    fs.writeFileSync(feFile, 'export const PayButton = () => <button>Pay</button>;\n');
    fs.writeFileSync(beFile, 'export function pay() { return true; }\n');
    fs.writeFileSync(authFile, 'export function login() { return true; }\n');
    fs.writeFileSync(plainFile, 'module.exports = 1;\n');

    // 1. Tier-0 single non-sensitive file edit -> ZERO monolith nudge & Antigravity Stop stays silent {"decision":""}
    runBridge('antigravity', 'post-tool', {
      cwd: tmpRepo,
      conversationId: 'conv-t0',
      toolCall: { id: 't0-1', name: 'write_file', args: { Path: JSON.stringify(plainFile) } },
    }, env);
    const t0Mid = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'conv-t0',
      invocationNum: 1,
      initialNumSteps: 5,
      cwd: tmpRepo,
    }, env);
    assert.deepEqual(JSON.parse(t0Mid.stdout), {});
    const t0Stop = runBridge('antigravity', 'stop', {
      conversationId: 'conv-t0',
      cwd: tmpRepo,
      terminationReason: 'NO_TOOL_CALL',
    }, env);
    assert.deepEqual(JSON.parse(t0Stop.stdout), { decision: '' });

    // 2. Antigravity scratch-cwd + workspacePaths resolves real repo across PostToolUse, PreInvocation & Stop (H2 regression!)
    const convAgy = 'conv-t2-agy';
    const scratchCwd = '/Users/demo/.gemini/antigravity/brain/conv-t2-agy/scratch';
    runBridge('antigravity', 'post-tool', {
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      conversationId: convAgy,
      toolCall: { id: 'a-1', name: 'write_file', args: { Path: JSON.stringify(feFile) } },
    }, env);
    runBridge('antigravity', 'post-tool', {
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      conversationId: convAgy,
      toolCall: { id: 'a-2', name: 'write_file', args: { Path: JSON.stringify(beFile) } },
    }, env);

    const agyMid1 = runBridge('antigravity', 'pre-invocation', {
      conversationId: convAgy,
      invocationNum: 1,
      initialNumSteps: 8,
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
    }, env);
    const agyMidMsg = JSON.parse(agyMid1.stdout).injectSteps[0].systemMessage.systemMessage;
    assert.match(agyMidMsg, /\[Specialist-Dispatch Required\] tier-2/);
    assert.match(agyMidMsg, /backend-architect/);
    assert.match(agyMidMsg, /frontend-engineer/);
    assert.match(agyMidMsg, /code-reviewer/);
    assert.match(agyMidMsg, /security-auditor/);
    assert.match(agyMidMsg, /ui-qa/);

    // Subsequent mid-turn call debounces cleanly to {} (no repeat spam)
    const agyMid2 = runBridge('antigravity', 'pre-invocation', {
      conversationId: convAgy,
      invocationNum: 2,
      initialNumSteps: 9,
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
    }, env);
    assert.deepEqual(JSON.parse(agyMid2.stdout), {});

    // Even AFTER `npm test` passes (exit 0), Tier-2 auditWave STILL requires independent Builder!=Breaker verifiers!
    recordVerifyOutcome(tmpRepo, 'npm test', 0, { stateDir: tmpState, sessionId: convAgy, clearsTurnState: true });
    const agyStopBlock = runBridge('antigravity', 'stop', {
      conversationId: convAgy,
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
    }, env);
    const agyStopJson = JSON.parse(agyStopBlock.stdout);
    assert.equal(agyStopJson.decision, 'continue');
    assert.match(agyStopJson.reason, /Builder!=Breaker Gate/);
    assert.match(agyStopJson.reason, /code-reviewer, security-auditor, ui-qa/);

    // Spoofed `echo "orca agent launch..."`, `--help`, and `PostToolUseFailure` MUST NOT bypass the Stop Gate! (H1 / H-2 regression!)
    assert.equal(extractAgentDispatch('Bash', {}, 'echo "orca agent launch --agent code-reviewer"'), null);
    assert.equal(extractAgentDispatch('Bash', {}, '# orca agent launch --agent security-auditor'), null);
    assert.equal(extractAgentDispatch('Bash', {}, 'orca agent launch --help --agent security-auditor'), null);
    assert.equal(extractAgentDispatch('Write', {}, 'orca agent launch --agent security-auditor'), null);
    assert.deepEqual(extractAgentDispatch('Bash', {}, 'orca agent launch --surface terminal --agent code-reviewer'), {
      agent: 'code-reviewer',
      via: 'orca',
      role: '',
    });

    runBridge('antigravity', 'post-tool', {
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      conversationId: convAgy,
      toolCall: { id: 'spoof-1', name: 'run_command', args: { CommandLine: 'echo "orca agent launch --agent code-reviewer"' } },
    }, env);
    runBridge('antigravity', 'post-tool', {
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      conversationId: convAgy,
      error: 'tool denied',
      toolCall: { id: 'fail-1', name: 'invoke_subagent', args: { TypeName: JSON.stringify('code-reviewer') } },
    }, env);
    const stillMissing = evaluateSpecialistCompliance(tmpRepo, { stateDir: tmpState, sessionId: convAgy });
    assert.deepEqual(stillMissing.missingVerifiers, ['code-reviewer', 'security-auditor', 'ui-qa']);

    // continuationActive: true & child subagent payloads MUST NOT infinite-loop or block delegated child workers (M-2 regression!)
    const agyStopCont = runBridge('antigravity', 'stop', {
      conversationId: convAgy,
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: true,
    }, env);
    assert.deepEqual(JSON.parse(agyStopCont.stdout), { decision: '' });

    const agyChildStop = runBridge('antigravity', 'stop', {
      conversationId: convAgy,
      parentConversationId: 'parent-1',
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      terminationReason: 'NO_TOOL_CALL',
    }, env);
    assert.deepEqual(JSON.parse(agyChildStop.stdout), { decision: '' });

    // Dispatch all 3 required verifiers via real Antigravity PostToolUse invoke_subagent -> unlocks Stop cleanly!
    for (const v of ['code-reviewer', 'security-auditor', 'ui-qa']) {
      runBridge('antigravity', 'post-tool', {
        cwd: scratchCwd,
        workspacePaths: [tmpRepo],
        conversationId: convAgy,
        toolCall: { id: `sub-${v}`, name: 'invoke_subagent', args: { TypeName: JSON.stringify(v) } },
      }, env);
    }
    const agyStopPass = runBridge('antigravity', 'stop', {
      conversationId: convAgy,
      cwd: scratchCwd,
      workspacePaths: [tmpRepo],
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
    }, env);
    assert.deepEqual(JSON.parse(agyStopPass.stdout), { decision: '' });

    // 3. Round-1 audit -> post-audit fix 10s later MUST require fresh Round-2 re-audit (no 60s pre-edit grace bypass! H-1 / H3 regression!)
    const t0 = 1_750_000_000_000;
    recordCodeEdit(tmpRepo, authFile, { stateDir: tmpState, sessionId: 's-r2', now: t0 });
    recordSpecialistDispatch(tmpRepo, 'code-reviewer', { stateDir: tmpState, sessionId: 's-r2', now: t0 + 1000 });
    recordSpecialistDispatch(tmpRepo, 'security-auditor', { stateDir: tmpState, sessionId: 's-r2', now: t0 + 1000 });
    assert.deepEqual(evaluateSpecialistCompliance(tmpRepo, { stateDir: tmpState, sessionId: 's-r2', now: t0 + 2000 }).missingVerifiers, []);

    // Builder patches authFile 10s later -> prior Round-1 verifiers MUST be invalidated!
    recordCodeEdit(tmpRepo, authFile, { stateDir: tmpState, sessionId: 's-r2', now: t0 + 11_000 });
    const postFixComp = evaluateSpecialistCompliance(tmpRepo, { stateDir: tmpState, sessionId: 's-r2', now: t0 + 12_000 });
    assert.equal(postFixComp.tier, 'tier-2');
    assert.deepEqual(postFixComp.missingVerifiers, ['code-reviewer', 'security-auditor']);
    assert.equal(postFixComp.missingBuilders.includes('security-auditor'), false);
    assert.ok(postFixComp.missingBuilders.includes('backend-architect') || postFixComp.activeDomains.includes('security'));

    // 4. Claude Code: PostToolUse pins TARGET (even with toolCall field! M1 regression!), emits nudge & Stop blocks until verifiers dispatched
    const claudeSess = 'claude-t2';
    runBridge('claude', 'post-tool', {
      cwd: tmpRepo,
      session_id: claudeSess,
      tool_name: 'Write',
      tool_input: { file_path: feFile },
    }, env);
    const cEdit2 = runBridge('claude', 'post-tool', {
      cwd: tmpRepo,
      session_id: claudeSess,
      toolCall: { spoof: true },
      tool_name: 'Write',
      tool_input: { file_path: beFile },
    }, env);
    assert.match(JSON.parse(cEdit2.stdout).hookSpecificOutput.additionalContext, /\[Specialist-Dispatch Required\] tier-2/);

    // Pass npm test on Claude (clears unit-test gate, keeps Tier-2 verifier gate active!)
    runBridge('claude', 'post-tool', {
      cwd: tmpRepo,
      session_id: claudeSess,
      tool_use_id: 'tu-test-1',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
      tool_response: { exit_code: 0, stdout: 'ok' },
    }, env);

    const cStop1 = runBridge('claude', 'stop', { cwd: tmpRepo, session_id: claudeSess }, env);
    assert.equal(JSON.parse(cStop1.stdout).decision, 'block');
    assert.match(JSON.parse(cStop1.stdout).reason, /Builder!=Breaker Gate/);

    // Dispatch verifiers via Claude Agent tool -> unlocks Stop cleanly
    for (const v of ['code-reviewer', 'security-auditor', 'ui-qa']) {
      runBridge('claude', 'post-tool', {
        cwd: tmpRepo,
        session_id: claudeSess,
        tool_name: 'Agent',
        tool_input: { subagent_type: v },
      }, env);
    }
    const cStop2 = runBridge('claude', 'stop', { cwd: tmpRepo, session_id: claudeSess }, env);
    assert.equal(cStop2.stdout.trim(), '');

    // Direct unit check: prototype keys & future-dated verifier timestamps rejected (H3 regression!)
    assert.equal(recordSpecialistDispatch(tmpRepo, '__proto__', { stateDir: tmpState, sessionId: 's-proto' }).recorded, false);
    recordCodeEdit(tmpRepo, authFile, { stateDir: tmpState, sessionId: 's-future', now: t0 });
    recordSpecialistDispatch(tmpRepo, 'code-reviewer', { stateDir: tmpState, sessionId: 's-future', now: t0 + 500_000 });
    const futureComp = evaluateSpecialistCompliance(tmpRepo, { stateDir: tmpState, sessionId: 's-future', now: t0 + 1000 });
    assert.ok(futureComp.missingVerifiers.includes('code-reviewer'));
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
