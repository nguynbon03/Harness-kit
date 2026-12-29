'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');
const HARNESS_BIN = path.join(ROOT, 'bin', 'harness');

const { auditActivationGraph, resolveExplainTarget } = require('../scripts/activation-graph.cjs');
const { handleToolCall } = require('../scripts/mcp-server.cjs');
const {
  resolveTelemetryPath,
  extractAssetRef,
  extractAgentDispatch,
  recordActivation,
  readActivationEvents,
  summarizeTelemetry,
} = require('../hooks/lib/activation-telemetry.cjs');
const { recordCodeEdit, checkStopVerificationGate, classifyFileDomain } = require('../hooks/lib/turn-state.cjs');

function runBridge(target, mode, payload, envExtra = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
    timeout: 8000,
  });
}

test('Active 7-Layer Execution Graph verifies 31/31 KEEP repos (0 orphans), all 9 domain gates, all 15 agents, and fails closed on synthetic orphan', () => {
  const audit = auditActivationGraph(ROOT);
  assert.equal(audit.ok, true, `Activation graph errors: ${audit.errors.join('; ')}`);
  assert.equal(audit.totals.keepRepos, 31);
  assert.equal(audit.totals.orphans, 0);
  assert.equal(audit.totals.agents, 15);
  assert.equal(audit.totals.allowlistedScripts, 36);
  assert.ok(audit.totals.activeRuntime >= 15, `Expected >=15 ACTIVE_RUNTIME repos, got ${audit.totals.activeRuntime}`);
  assert.equal(audit.totals.activeRuntime + audit.totals.activePlaybook, 31);

  // CLI harness explain lookups
  for (const args of [
    ['explain', '--orphans'],
    ['explain', '/harness:fe', '--json'],
    ['explain', 'obra/superpowers', '--json'],
    ['explain', 'frontend-engineer', '--json'],
    ['explain', 'ui-qa', '--json'],
  ]) {
    const r = spawnSync(process.execPath, [HARNESS_BIN, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 0, `harness ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  }
  const badExplain = spawnSync(process.execPath, [HARNESS_BIN, 'explain', 'nonexistent-repo-xyz-999'], { encoding: 'utf8' });
  assert.notEqual(badExplain.status, 0);

  // MCP Tool #12 harness_explain
  const mcpFe = handleToolCall('harness_explain', { target: '/harness:fe', kind: 'command' });
  assert.equal(mcpFe.ok, true);
  assert.equal(mcpFe.data.gateDomain, 'fe');
  assert.ok(mcpFe.data.specialists.includes('frontend-engineer'));
  assert.ok(mcpFe.data.specialists.includes('ui-qa'));

  const mcpOrphans = handleToolCall('harness_explain', { kind: 'orphans' });
  assert.equal(mcpOrphans.ok, true);
  assert.equal(mcpOrphans.orphans.length, 0);
  assert.throws(() => handleToolCall('harness_explain', { bad_key: 1 }), /Unknown argument/);
  assert.throws(() => handleToolCall('harness_explain', { kind: 'invalid' }), /Invalid kind/);

  // Fail-closed synthetic orphan fixture
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-orphan-'));
  try {
    fs.symlinkSync(path.join(ROOT, 'workflows'), path.join(tmp, 'workflows'));
    fs.symlinkSync(path.join(ROOT, 'skills'), path.join(tmp, 'skills'));
    fs.symlinkSync(path.join(ROOT, 'agents'), path.join(tmp, 'agents'));
    fs.symlinkSync(path.join(ROOT, 'scripts'), path.join(tmp, 'scripts'));
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'));
    fs.mkdirSync(path.join(tmp, 'docs'), { recursive: true });
    const origManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'ABSORB_MANIFEST.json'), 'utf8'));
    origManifest.repos.push({
      id: 99,
      repo: 'evil/orphan-repo',
      canonicalKey: 'github.com/evil/orphan-repo',
      localTargets: ['docs/definitely-missing-orphan-dir'],
      requiredFiles: [],
    });
    fs.writeFileSync(path.join(tmp, 'docs', 'ABSORB_MANIFEST.json'), JSON.stringify(origManifest, null, 2));

    const badAudit = auditActivationGraph(tmp);
    assert.equal(badAudit.ok, false);
    assert.ok(badAudit.errors.some((e) => e.includes('ORPHAN_KEEP_REPO') && e.includes('evil/orphan-repo')));
    const resolved = resolveExplainTarget('evil/orphan-repo', badAudit.graph, 'repo');
    assert.equal(resolved.ok, true);
    assert.equal(resolved.data.activationStatus, 'ORPHAN');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('activation-telemetry enforces secret-free allowlist schema, 0o600 perms, symlink refusal, bounded compaction, and 8-writer concurrency', async () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-tel-state-'));
  try {
    // 1. Secret redaction & allowlist-only schema (no raw prompt / token leaked)
    const fakeSecret = ['sk_live', '_', '1234567890abcdefghijklmnop'].join('');
    recordActivation({
      op: 'route',
      harness: 'claude',
      repo: 'demo-app',
      sessionId: 'secret-session-id',
      attrs: {
        command: '/harness:fe',
        domain: 'fe',
        specialist: 'frontend-engineer',
        rawPrompt: `my key is ${fakeSecret}`,
      },
    }, { stateDir: tmpState });
    recordActivation({
      op: 'agent_dispatch',
      harness: 'antigravity',
      repo: 'demo-app',
      sessionId: 'secret-session-id',
      attrs: { agent: 'frontend-engineer', via: 'invoke_subagent', role: `FE Builder ${fakeSecret}` },
    }, { stateDir: tmpState });
    recordActivation({
      op: 'gate_run',
      harness: 'claude',
      repo: 'demo-app',
      attrs: { domain: 'fe', exitCode: 0, fullRepo: true },
    }, { stateDir: tmpState });

    const { filePath } = resolveTelemetryPath({ stateDir: tmpState });
    const raw = fs.readFileSync(filePath, 'utf8');
    assert.equal(raw.includes(fakeSecret), false, 'Telemetry ledger MUST never store secrets');
    assert.equal(raw.includes('rawPrompt'), false, 'Unknown fields MUST be stripped by allowlist schema');
    assert.equal(raw.includes('secret-session-id'), false, 'Session ID MUST be hashed');
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(filePath).mode & 0o777, 0o600, 'Telemetry JSONL MUST be 0o600');
    }

    const summary = summarizeTelemetry({ stateDir: tmpState, days: 7, repo: 'demo-app' });
    assert.equal(summary.totalEvents, 3);
    assert.equal(summary.gateComplianceRatio, 1);
    assert.equal(summary.domains.fe.routed, 1);
    assert.equal(summary.domains.fe.gatePasses, 1);
    const feAgent = summary.specialists.find((s) => s.name === 'frontend-engineer');
    assert.equal(feAgent.dispatched, 1);
    assert.equal(feAgent.status, 'active');

    // 2. Helper extraction checks (strictly ignores user files & .env)
    assert.deepEqual(extractAssetRef(path.join(ROOT, 'skills', 'domains', 'harness-fe', 'SKILL.md')), {
      kind: 'domain',
      asset: 'skills/domains/harness-fe/SKILL.md',
    });
    assert.equal(extractAssetRef('/tmp/random-project/.env'), null);
    assert.equal(extractAssetRef('/tmp/random-project/src/index.ts'), null);
    assert.deepEqual(extractAgentDispatch('invoke_subagent', { TypeName: 'frontend-engineer', Role: 'UI Builder' }, ''), {
      agent: 'frontend-engineer',
      via: 'invoke_subagent',
      role: 'UI Builder',
    });
    assert.deepEqual(extractAgentDispatch('run_command', {}, 'orca agent launch --agent antigravity --surface terminal'), {
      agent: 'antigravity',
      via: 'orca',
      role: '',
    });

    // 3. Symlink refusal (fail-open return recorded: false without following symlink!)
    const symState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-tel-sym-'));
    try {
      const decoy = path.join(symState, 'decoy.txt');
      fs.writeFileSync(decoy, 'UNTOUCHED');
      fs.mkdirSync(path.join(symState, 'state'), { recursive: true });
      fs.symlinkSync(decoy, path.join(symState, 'state', 'activation-telemetry.jsonl'));
      const symRes = recordActivation({ op: 'gate_run', harness: 'claude', attrs: { domain: 'fe', exitCode: 0 } }, { stateDir: symState });
      assert.equal(symRes.recorded, false);
      assert.equal(fs.readFileSync(decoy, 'utf8'), 'UNTOUCHED');
    } finally {
      fs.rmSync(symState, { recursive: true, force: true });
    }

    // 4. Bounded compaction when file exceeds maxBytes
    const compState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-tel-comp-'));
    try {
      for (let i = 0; i < 20; i++) {
        recordActivation(
          { op: 'script_run', harness: 'claude', attrs: { scriptId: `script-${i}`, exitCode: 0 } },
          { stateDir: compState, maxBytes: 800, keepEvents: 5 }
        );
      }
      const remaining = readActivationEvents({ stateDir: compState, days: 7 });
      assert.ok(remaining.length <= 10, `Expected bounded compaction, got ${remaining.length} events`);
    } finally {
      fs.rmSync(compState, { recursive: true, force: true });
    }

    // 5. 8 concurrent child writers produce 8 intact JSONL lines
    const concState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-tel-conc-'));
    try {
      const writerScript = `
        const { recordActivation } = require(${JSON.stringify(path.join(ROOT, 'hooks', 'lib', 'activation-telemetry.cjs'))});
        const idx = process.argv[1];
        recordActivation({ op: 'script_run', harness: 'claude', repo: 'conc', attrs: { scriptId: 's-' + idx, exitCode: 0 } }, { stateDir: ${JSON.stringify(concState)} });
      `;
      const children = Array.from({ length: 8 }, (_, i) => new Promise((resolve, reject) => {
        const c = spawn(process.execPath, ['-e', writerScript, String(i)], { stdio: ['ignore', 'pipe', 'pipe'] });
        let stderr = '';
        c.stderr.on('data', (d) => { stderr += d.toString(); });
        c.on('error', reject);
        c.on('close', (code) => resolve({ code, stderr }));
      }));
      const resList = await Promise.all(children);
      for (const r of resList) assert.equal(r.code, 0, r.stderr);
      const events = readActivationEvents({ stateDir: concState, days: 7 });
      assert.equal(events.length, 8);
    } finally {
      fs.rmSync(concState, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('Cross-harness Shift-Left works on Claude PostToolUse (deduped) AND Antigravity PreInvocation (strict {} PostToolUse), plus vacuous FE Stop Gate guard', () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-sl-state-'));
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-sl-repo-'));
  const env = { HARNESS_STATE_DIR: tmpState };
  try {
    spawnSync('git', ['init', '-q'], { cwd: repoDir });
    fs.mkdirSync(path.join(repoDir, 'src', 'components'), { recursive: true });
    assert.equal(classifyFileDomain('src/components/Button.tsx'), 'fe');
    assert.equal(classifyFileDomain('migrations/001_init.sql'), 'db');
    assert.equal(classifyFileDomain('Dockerfile'), 'devops');
    assert.equal(classifyFileDomain('src/routes/orders.ts'), 'be');
    assert.equal(classifyFileDomain('src/auth/jwt.ts'), 'security');

    // 1. Claude PostToolUse: silent on FE files #1 & #2, single [Shift-Left] nudge on #3, deduplicated silent on #4
    for (let i = 1; i <= 4; i++) {
      const f = path.join(repoDir, 'src', 'components', `Comp${i}.tsx`);
      fs.writeFileSync(f, `export function Comp${i}() { return <button type="button">OK</button>; }\n`);
      const r = runBridge('claude', 'post-tool', {
        cwd: repoDir,
        session_id: 'claude-sl',
        tool_name: 'Write',
        tool_input: { file_path: f },
      }, env);
      assert.equal(r.status, 0);
      if (i === 3) {
        const parsed = JSON.parse(r.stdout);
        assert.match(parsed.hookSpecificOutput.additionalContext, /\[Shift-Left\] 3 fe files edited/);
        assert.match(parsed.hookSpecificOutput.additionalContext, /harness gate fe/);
      } else {
        assert.equal(r.stdout.trim(), '', `Expected silence on FE edit #${i}, got: ${r.stdout}`);
      }
    }

    // 2. Antigravity PostToolUse stays strictly {} on 3 FE edits, then AGY PreInvocation injects <=140c [Shift-Left] on same convId
    const convId = 'agy-sl-conv';
    for (let i = 1; i <= 3; i++) {
      const f = path.join(repoDir, 'src', 'components', `Agy${i}.tsx`);
      fs.writeFileSync(f, `export const Agy${i} = () => <main>Hi</main>;\n`);
      const r = runBridge('antigravity', 'post-tool', {
        cwd: repoDir,
        conversationId: convId,
        toolCall: { id: `tc-${i}`, name: 'write_file', args: { Path: JSON.stringify(f) } },
      }, env);
      assert.equal(r.status, 0);
      assert.deepEqual(JSON.parse(r.stdout), {}, 'AGY PostToolUse MUST remain strict {} protojson');
    }

    const agyPre = runBridge('antigravity', 'pre-invocation', {
      conversationId: convId,
      initialNumSteps: 5,
      lastUserInput: 'tiếp tục làm nút thanh toán nhé',
      cwd: repoDir,
    }, env);
    assert.equal(agyPre.status, 0);
    const agyPreMsg = JSON.parse(agyPre.stdout).injectSteps[0].systemMessage.systemMessage;
    assert.match(agyPreMsg, /\[Shift-Left\] Unverified fe edits \(3 files\)/);

    // Sibling conversation MUST NOT receive AGY Shift-Left nudge
    const siblingPre = runBridge('antigravity', 'pre-invocation', {
      conversationId: 'other-conv-id',
      initialNumSteps: 0,
      lastUserInput: 'chào bạn nhé',
      cwd: repoDir,
    }, env);
    assert.deepEqual(JSON.parse(siblingPre.stdout), {});

    // 3. CLI `harness telemetry --json` works cleanly
    const telCli = spawnSync(process.execPath, [HARNESS_BIN, 'telemetry', '--json'], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    assert.equal(telCli.status, 0, telCli.stderr);
    const telJson = JSON.parse(telCli.stdout);
    assert.ok(telJson.totalEvents >= 2);
    assert.ok(telJson.domains.fe.nudges >= 2);

    // 4. Vacuous FE gate via BOTH MCP AND Bash (even with DESIGN.md!) MUST NOT clear Stop Verification Gate!
    const beRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-vacuous-fe-'));
    try {
      spawnSync('git', ['init', '-q'], { cwd: beRepo });
      const pyFile = path.join(beRepo, 'service.py');
      fs.writeFileSync(pyFile, 'def run():\n    return 1\n');
      fs.writeFileSync(path.join(beRepo, 'DESIGN.md'), '# Design System\n\nBackend repo with a DESIGN.md doc present.\n');
      recordCodeEdit(beRepo, pyFile, { stateDir: tmpState, sessionId: 'vac-sess', now: Date.now() - 2000 });
      const mcpBin = path.join(ROOT, 'scripts', 'mcp-server.cjs');
      spawnSync(process.execPath, [mcpBin], {
        input: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'harness_gate', arguments: { domain: 'fe', target_dir: beRepo } },
        }) + '\n',
        encoding: 'utf8',
        env: { ...process.env, ...env },
      });
      const gateVerdict = checkStopVerificationGate(beRepo, { stateDir: tmpState, sessionId: 'vac-sess' });
      assert.equal(gateVerdict.shouldBlock, true, 'MCP FE gate MUST NOT clear Stop Verification Gate!');

      // Bash `harness gate fe .` MUST ALSO NOT bypass Stop Verification Gate (SEC-01 regression)
      runBridge('claude', 'post-tool', {
        cwd: beRepo,
        session_id: 'vac-sess',
        tool_use_id: 'tu-bash-fe',
        tool_name: 'Bash',
        tool_input: { command: 'harness gate fe .' },
        tool_response: { exitCode: 0, stdout: 'PASS' },
      }, env);
      const afterBashFe = checkStopVerificationGate(beRepo, { stateDir: tmpState, sessionId: 'vac-sess' });
      assert.equal(afterBashFe.shouldBlock, true, 'Bash `harness gate fe .` MUST NOT bypass Stop Verification Gate!');
    } finally {
      fs.rmSync(beRepo, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('Round-1 audit regressions: >80c skill_read paths, prototype pollution, dangling symlink, bogus echo/help telemetry, and subdir/stale domain clears', () => {
  const {
    extractGateDomainFromCommand,
    extractScriptRunFromCommand,
    recordVerifyOutcome,
    getDirtyDomains,
  } = require('../hooks/lib/turn-state.cjs');
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-r1-state-'));
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-r1-repo-'));
  const env = { HARNESS_STATE_DIR: tmpState };
  try {
    spawnSync('git', ['init', '-q'], { cwd: repoDir });

    // 1. CR-HIGH-1: Deep >80c skill_read asset paths MUST survive sanitization & increment domain skillReads
    const deepPath = path.join(ROOT, 'skills/domains/harness-security/references/cloudflare-audit/skills/security-audit/validate-findings.cjs');
    const deepRef = extractAssetRef(deepPath);
    assert.ok(deepRef && deepRef.asset.length > 80);
    recordActivation({ op: 'skill_read', harness: 'claude', repo: 'deep-test', attrs: deepRef }, { stateDir: tmpState });
    const deepEvents = readActivationEvents({ stateDir: tmpState, repo: 'deep-test' });
    assert.equal(deepEvents[0].attrs.asset, deepRef.asset, 'Deep >80c asset path MUST NOT be wiped to ""');
    const deepSum = summarizeTelemetry({ stateDir: tmpState, repo: 'deep-test' });
    assert.equal(deepSum.domains.security.skillReads, 1);

    // 2. SEC-02: Prototype pollution via __proto__ / constructor MUST be blocked
    recordActivation({ op: 'gate_run', harness: 'claude', repo: 'proto-test', attrs: { domain: '__proto__', exitCode: 0 } }, { stateDir: tmpState });
    recordActivation({ op: 'script_run', harness: 'claude', repo: 'proto-test', attrs: { scriptId: 'constructor', exitCode: 0 } }, { stateDir: tmpState });
    recordActivation({ op: 'agent_dispatch', harness: 'claude', repo: 'proto-test', attrs: { agent: '__proto__', via: 'orca' } }, { stateDir: tmpState });
    summarizeTelemetry({ stateDir: tmpState, repo: 'proto-test' });
    assert.equal(({}).gateRuns, undefined, 'Object.prototype.gateRuns polluted!');
    assert.equal(({}).runs, undefined, 'Object.prototype.runs polluted!');
    assert.equal(({}).dispatched, undefined, 'Object.prototype.dispatched polluted!');

    // 3. SEC-03: Dangling symlink at activation-telemetry.jsonl MUST fail closed & NOT create target file
    const symState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-r1-dangling-'));
    try {
      fs.mkdirSync(path.join(symState, 'state'), { recursive: true });
      const targetFile = path.join(symState, 'should-never-exist.txt');
      fs.symlinkSync(targetFile, path.join(symState, 'state', 'activation-telemetry.jsonl'));
      const danglingRes = recordActivation({ op: 'gate_run', harness: 'claude', attrs: { domain: 'fe', exitCode: 0 } }, { stateDir: symState });
      assert.equal(danglingRes.recorded, false);
      assert.equal(fs.existsSync(targetFile), false, 'Dangling symlink MUST NOT create target file!');
    } finally {
      fs.rmSync(symState, { recursive: true, force: true });
    }

    // 4. CR-HIGH-2 & CR-MED-5: echo / git commit -m / --help / || true MUST NOT emit bogus gate_run or script_run telemetry
    for (const bogus of [
      'harness gate --help',
      'harness gate fe --help',
      'echo "harness gate fe ."',
      'git commit -m "ran harness gate security ."',
      'harness gate __proto__ .',
    ]) {
      assert.equal(extractGateDomainFromCommand(bogus), null, `Must ignore bogus gate command: ${bogus}`);
    }
    for (const bogusScript of [
      'echo "harness script run sloplint"',
      'git commit -m "harness script run sloplint"',
      'harness script run sloplint --help',
      'harness script run __proto__',
    ]) {
      assert.equal(extractScriptRunFromCommand(bogusScript), null, `Must ignore bogus script command: ${bogusScript}`);
    }
    for (const cmd of [
      'harness gate --help',
      'harness gate fe --help',
      'echo "harness gate fe ."',
      'harness gate fe . || true',
      'echo "harness script run sloplint"',
    ]) {
      runBridge('claude', 'post-tool', {
        cwd: repoDir,
        session_id: 'bogus-sess',
        tool_use_id: `tu-${Math.random()}`,
        tool_name: 'Bash',
        tool_input: { command: cmd },
        tool_response: { exitCode: 0, stdout: 'ok' },
      }, env);
    }
    const bogusEvents = readActivationEvents({ stateDir: tmpState }).filter((e) => e.op === 'gate_run' || e.op === 'script_run');
    assert.equal(
      bogusEvents.filter((e) => e.repo !== 'proto-test').length,
      0,
      `Bogus echo/help/|| true commands leaked telemetry: ${JSON.stringify(bogusEvents)}`
    );

    // 5. CR-MED-3 & CR-MED-4: Subdir / stale gate MUST NOT clear full-repo domainEdits, while full-repo gate after domain edit DOES clear only that domain
    fs.mkdirSync(path.join(repoDir, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'src', 'routes'), { recursive: true });
    const tEditFe = Date.now();
    for (let i = 1; i <= 3; i++) {
      const f = path.join(repoDir, 'src', 'components', `C${i}.tsx`);
      fs.writeFileSync(f, 'export const X = 1;\n');
      recordCodeEdit(repoDir, f, { stateDir: tmpState, sessionId: 'dom-ts', now: tEditFe });
    }
    // Partial subdir gate MUST NOT clear domainEdits.fe
    recordVerifyOutcome(repoDir, 'harness gate fe src/components', 0, { stateDir: tmpState, sessionId: 'dom-ts', eventTs: tEditFe + 1000, clearsTurnState: false });
    assert.equal(getDirtyDomains(repoDir, { stateDir: tmpState, sessionId: 'dom-ts', now: tEditFe + 1500 }).some((d) => d.domain === 'fe'), true);

    // Stale full-repo gate (eventTs < tEditFe) MUST NOT clear domainEdits.fe
    recordVerifyOutcome(repoDir, 'harness gate fe .', 0, { stateDir: tmpState, sessionId: 'dom-ts', eventTs: tEditFe - 5000, clearsTurnState: false, fullRepo: true });
    assert.equal(getDirtyDomains(repoDir, { stateDir: tmpState, sessionId: 'dom-ts', now: tEditFe + 1500 }).some((d) => d.domain === 'fe'), true);

    // Fresh full-repo FE gate clears FE without touching BE edits made afterwards
    recordVerifyOutcome(repoDir, 'harness gate fe .', 0, { stateDir: tmpState, sessionId: 'dom-ts', eventTs: tEditFe + 2000, clearsTurnState: false, fullRepo: true });
    assert.equal(getDirtyDomains(repoDir, { stateDir: tmpState, sessionId: 'dom-ts', now: tEditFe + 2500 }).some((d) => d.domain === 'fe'), false);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});
