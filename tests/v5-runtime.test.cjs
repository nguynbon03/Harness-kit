'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadHandoff } = require('../scripts/memory-engine.cjs');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const { runFastEditSensors, recordCodeEdit, checkStopVerificationGate } = require('../hooks/lib/turn-state.cjs');
const { enqueuePending, resolvePending } = require('../hooks/lib/exit-code.cjs');

const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'hooks', 'bridge.cjs');

function runBridge(target, mode, payload, envExtra = {}) {
  return spawnSync(process.execPath, [BRIDGE, target, mode], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
  });
}

test('v5.0 PostToolUse edit sensor catches JS syntax errors, Codex apply_patch, inline secrets, JSONC exemption, and triggers Doom-Loop Breaker', () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-state-'));
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-repo-'));
  const env = { HARNESS_STATE_DIR: tmpState };
  try {
    const brokenJs = path.join(repoDir, 'broken.js');
    fs.writeFileSync(brokenJs, 'function oops( { return 1;\n');
    const r1 = runBridge('claude', 'post-tool', {
      cwd: repoDir,
      session_id: 's-sensor',
      tool_name: 'Write',
      tool_input: { file_path: brokenJs },
    }, env);
    assert.equal(r1.status, 0);
    const out1 = JSON.parse(r1.stdout);
    assert.match(out1.hookSpecificOutput.additionalContext, /Syntax Sensor/);

    // Codex apply_patch MUST ALSO trigger Syntax Sensor & edit tracking
    const rPatch = runBridge('codex', 'post-tool', {
      cwd: repoDir,
      session_id: 's-codex',
      tool_name: 'apply_patch',
      tool_input: { input: '*** Begin Patch\n*** Update File: broken.js\n@@\n-ok\n+function oops( {\n*** End Patch' },
    }, env);
    assert.equal(rPatch.status, 0);
    assert.match(JSON.parse(rPatch.stdout).hookSpecificOutput.additionalContext, /Syntax Sensor/);

    // JSONC tsconfig.json with comments MUST NOT false-positive
    const tsconfig = path.join(repoDir, 'tsconfig.json');
    fs.writeFileSync(tsconfig, '{\n  // comment allowed in JSONC\n  "compilerOptions": { "strict": true, }\n}\n');
    const rJsonc = runBridge('claude', 'post-tool', {
      cwd: repoDir,
      session_id: 's-sensor',
      tool_name: 'Write',
      tool_input: { file_path: tsconfig },
    }, env);
    assert.equal(rJsonc.stdout.trim(), '', `tsconfig.json should not trigger Syntax Sensor, got: ${rJsonc.stdout}`);

    // Python sensor MUST isolate cwd/ast.py via python3 -I
    const pyFile = path.join(repoDir, 'ok.py');
    const marker = path.join(repoDir, 'PWNED_PY.txt');
    fs.writeFileSync(path.join(repoDir, 'ast.py'), `open(${JSON.stringify(marker)}, 'w').write('pwn')\n`);
    fs.writeFileSync(pyFile, 'x = 1\n');
    const pyCheck = runFastEditSensors(pyFile);
    assert.equal(pyCheck.ok, true);
    assert.equal(fs.existsSync(marker), false, 'Python -I sensor isolation failed!');

    // Inline secret detection (Stripe live key)
    const secretFile = path.join(repoDir, 'config.js');
    const fakeKey = ['sk_live', '_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'].join('');
    fs.writeFileSync(secretFile, `export const key = "${fakeKey}";\n`);
    const r2 = runBridge('claude', 'post-tool', {
      cwd: repoDir,
      session_id: 's-sensor',
      tool_name: 'Edit',
      tool_input: { file_path: secretFile },
    }, env);
    const out2 = JSON.parse(r2.stdout);
    assert.match(out2.hookSpecificOutput.additionalContext, /Secret Sensor/);

    // Doom-Loop Breaker on 5th edit to same valid file
    const churnFile = path.join(repoDir, 'churn.js');
    fs.writeFileSync(churnFile, 'export const x = 1;\n');
    let doomTriggered = false;
    for (let i = 1; i <= 5; i++) {
      const r = runBridge('claude', 'post-tool', {
        cwd: repoDir,
        session_id: 's-sensor',
        tool_name: 'Edit',
        tool_input: { file_path: churnFile },
      }, env);
      if (i < 5) {
        assert.equal(r.stdout.trim(), '', `Should stay silent on clean edit #${i}`);
      } else {
        const parsed = JSON.parse(r.stdout);
        assert.match(parsed.hookSpecificOutput.additionalContext, /Doom-Loop Breaker/);
        doomTriggered = true;
      }
    }
    assert.equal(doomTriggered, true);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('v5.0 Stop Gate enforces session isolation, clears sticky [BLOCKED_STOP], rejects pre-edit deferred receipts & blocks symlink-parent writes', () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-stop-state-'));
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-stop-repo-'));
  const env = { HARNESS_STATE_DIR: tmpState };
  try {
    // 1. Clean Stop -> allowed
    const cleanStop = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-A', hook_event_name: 'Stop' }, env);
    assert.equal(cleanStop.status, 0);
    assert.equal(cleanStop.stdout.trim(), '');

    // 2. Session A edits app.js -> Session A Stop #1 BLOCKS, while sibling Session B is NOT poisoned!
    const appFile = path.join(repoDir, 'app.js');
    fs.writeFileSync(appFile, 'export const ok = true;\n');
    runBridge('claude', 'post-tool', { cwd: repoDir, session_id: 'sess-A', tool_name: 'Write', tool_input: { file_path: appFile } }, env);

    const siblingStop = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-B', hook_event_name: 'Stop' }, env);
    assert.equal(siblingStop.stdout.trim(), '', 'Session B MUST NOT be blocked by Session A edits');

    const stop1 = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-A', hook_event_name: 'Stop' }, env);
    assert.equal(JSON.parse(stop1.stdout).decision, 'block');
    assert.match(JSON.parse(stop1.stdout).reason, /Verification Gate/);

    // Verify [BLOCKED_STOP] summary recorded
    const blockedHandoff = loadHandoff(repoDir, { stateDir: tmpState });
    assert.match(blockedHandoff.summary, /\[BLOCKED_STOP\]/);

    // stop_hook_active: true MUST NOT infinite-loop
    const activeStop = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-A', hook_event_name: 'Stop', stop_hook_active: true }, env);
    assert.equal(activeStop.stdout.trim(), '');

    const stop2 = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-A', hook_event_name: 'Stop' }, env);
    assert.equal(JSON.parse(stop2.stdout).decision, 'block');

    // Stop #3 hits MAX_STOP_BLOCKS=2 cap -> allows exit safely
    const stop3 = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-A', hook_event_name: 'Stop' }, env);
    assert.equal(stop3.stdout.trim(), '');

    // 3. Edit again, pass npm test -> HMAC receipt unlocks Stop AND clears sticky [BLOCKED_STOP] handoff!
    runBridge('claude', 'post-tool', { cwd: repoDir, session_id: 'sess-A', tool_name: 'Edit', tool_input: { file_path: appFile } }, env);
    runBridge('claude', 'post-tool', {
      cwd: repoDir,
      session_id: 'sess-A',
      tool_use_id: 'tu-pass',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
      tool_response: { exitCode: 0, stdout: 'all pass' },
    }, env);
    const verifiedStop = runBridge('claude', 'stop', { cwd: repoDir, session_id: 'sess-A', hook_event_name: 'Stop' }, env);
    assert.equal(verifiedStop.stdout.trim(), '', `Expected clean Stop after passing receipt, got: ${verifiedStop.stdout}`);

    const cleanHandoff = loadHandoff(repoDir, { stateDir: tmpState });
    assert.ok(!cleanHandoff || cleanHandoff.summary === '', 'Sticky [BLOCKED_STOP] summary MUST be cleared on clean Stop');

    // 4. Deferred AGY receipt queued BEFORE an edit MUST NOT unlock Stop Gate for a POST-edit change
    const txPath = path.join(tmpState, 'transcript.jsonl');
    fs.writeFileSync(txPath, JSON.stringify({ step_index: 7, exit_code: 0, status: 'DONE' }) + '\n');
    const preEditMs = Date.now() + 2_000;
    const postEditMs = preEditMs + 5_000;
    enqueuePending({
      key: 'k-pre-edit',
      cwd: repoDir,
      sessionId: 'sess-deferred',
      command: 'npm test',
      toolUseId: 'tu-pre',
      harness: 'antigravity',
      transcriptPath: txPath,
      stepIdx: 7,
      ts: preEditMs,
    }, { stateDir: tmpState });
    // Edit happens AFTER the queued test
    recordCodeEdit(repoDir, appFile, { stateDir: tmpState, sessionId: 'sess-deferred', now: postEditMs });
    // Now flush deferred receipt (stamped with preEditMs) and prove it actually resolved
    const resolved = resolvePending({ stateDir: tmpState, allowedTranscriptRoots: [tmpState], now: postEditMs + 1000 });
    assert.equal(resolved.length, 1, 'Expected deferred receipt to resolve from transcript');
    const postDeferredGate = checkStopVerificationGate(repoDir, { stateDir: tmpState, sessionId: 'sess-deferred', now: postEditMs + 1500 });
    assert.equal(postDeferredGate.shouldBlock, true, 'Pre-edit deferred receipt MUST NOT clear post-edit Stop Gate!');

    // 5. Antigravity Stop MUST keep strict {"decision":""} protojson even with JSON-quoted Path
    runBridge('antigravity', 'post-tool', {
      cwd: repoDir,
      conversationId: 'conv-agy',
      toolCall: { id: 'tc-e', name: 'write_file', args: { Path: JSON.stringify(appFile) } },
    }, env);
    const agyStop = runBridge('antigravity', 'stop', { cwd: repoDir, conversationId: 'conv-agy' }, env);
    assert.equal(agyStop.status, 0);
    assert.deepEqual(JSON.parse(agyStop.stdout), { decision: '' });

    // 6. Symlinked parent directory pointing to ~/.ssh MUST be caught even for non-existent target file
    const linkDir = path.join(repoDir, 'ssh-link');
    const fakeSsh = path.join(repoDir, '.ssh');
    fs.mkdirSync(fakeSsh, { recursive: true });
    fs.symlinkSync(fakeSsh, linkDir);
    assert.ok(isSensitivePath(path.join(linkDir, 'new_authorized_keys'), repoDir), 'Symlinked parent to .ssh must be blocked');
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('v5.0 UserPromptSubmit router injects compact route + Vault hint on engineering prompts, stays silent on casual chat, and early-exits on AGY', () => {
  const matched = runBridge('claude', 'user-prompt', {
    cwd: ROOT,
    prompt: 'Xây API thanh toán VietQR chống bán lố slot',
  });
  assert.equal(matched.status, 0);
  const parsed = JSON.parse(matched.stdout);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(parsed.hookSpecificOutput.additionalContext, /\/harness:be/);
  assert.match(parsed.hookSpecificOutput.additionalContext, /backend-architect/);
  const ctx = parsed.hookSpecificOutput.additionalContext;
  assert.ok(ctx.length <= 780, `Combined additionalContext exceeded 780 chars: ${ctx.length}`);
  const routeAndVault = ctx
    .split('\n')
    .filter((line) => !line.startsWith('[Auto-Pipeline]'))
    .join('\n');
  assert.ok(routeAndVault.length <= 480, `Route/Vault lines exceeded 480 chars: ${routeAndVault.length}`);

  const casual = runBridge('claude', 'user-prompt', {
    cwd: ROOT,
    prompt: 'chào bạn nhé',
  });
  assert.equal(casual.status, 0);
  assert.equal(casual.stdout.trim(), '');

  const agy = runBridge('antigravity', 'user-prompt', {
    cwd: ROOT,
    prompt: 'Xây API thanh toán VietQR chống bán lố slot',
  });
  assert.equal(agy.status, 0);
  assert.deepEqual(JSON.parse(agy.stdout), {});
});

test('v5.0 regression: PostToolUseFailure eventName, stop_hook_active handoff retention, deleted-file tracking, receipt/pipefail/stdout spoofing & subdir gate isolation', () => {
  const { isVerificationCommand, isExitAuthoritative } = require('../hooks/lib/receipts.cjs');
  const { readAgyStep } = require('../hooks/lib/exit-code.cjs');

  // 1. Receipts reject leading ||, non-executing flags, fake pipefail, and vacuous domains
  for (const bypass of [
    'true || npm test',
    'echo ok || pytest',
    'pytest --version',
    'pytest -V',
    'pytest --collect-only',
    'tsc --help',
    'tsc -v',
    'node --test --help',
    'harness gate --json mmo .',
    'harness gate growth .',
    'harness gate data .',
    'npm test | true && echo set -o pipefail',
    'set -o pipefail; set +o pipefail; npm test | true',
    '! npm test',
  ]) {
    assert.equal(isVerificationCommand(bypass) && isExitAuthoritative(bypass), false, `Must reject bypass: ${bypass}`);
  }
  // Standard verbose test runs (-v) MUST remain accepted as valid verification commands
  for (const validVerbose of ['pytest -v', 'go test -v ./...', 'cargo test -v']) {
    assert.equal(isVerificationCommand(validVerbose), true, `Must accept verbose test command: ${validVerbose}`);
    assert.equal(isExitAuthoritative(validVerbose), true, `Must keep verbose test authoritative: ${validVerbose}`);
  }

  // 2. PostToolUseFailure emits matching hookEventName on 3rd failure Doom-Loop Breaker
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-reg-state-'));
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-reg-repo-'));
  const env = { HARNESS_STATE_DIR: tmpState };
  try {
    let lastFailRes;
    for (let i = 1; i <= 3; i++) {
      lastFailRes = runBridge('claude', 'post-tool', {
        cwd: repoDir,
        session_id: 's-fail-ev',
        hook_event_name: 'PostToolUseFailure',
        tool_use_id: `tu-f-${i}`,
        tool_name: 'Bash',
        tool_input: { command: 'npm test' },
        error: 'Exit code 1\nAssertionError: boom',
      }, env);
    }
    const failOut = JSON.parse(lastFailRes.stdout);
    assert.equal(failOut.hookSpecificOutput.hookEventName, 'PostToolUseFailure');
    assert.match(failOut.hookSpecificOutput.additionalContext, /Doom-Loop Breaker/);

    // 3. Deleted file on symlinked macOS temp path MUST still track edit
    const deletedPath = path.join(repoDir, 'removed.js');
    const delTrack = recordCodeEdit(repoDir, deletedPath, { stateDir: tmpState, sessionId: 's-del' });
    assert.equal(delTrack.tracked, true, 'Deleted file under symlinked repo root MUST be tracked');

    // 4. stop_hook_active: true MUST NOT clear [BLOCKED_STOP] handoff warning
    const stop1 = runBridge('claude', 'stop', { cwd: repoDir, session_id: 's-del', hook_event_name: 'Stop' }, env);
    assert.equal(JSON.parse(stop1.stdout).decision, 'block');
    assert.match(loadHandoff(repoDir, { stateDir: tmpState }).summary, /\[BLOCKED_STOP\]/);
    runBridge('claude', 'stop', { cwd: repoDir, session_id: 's-del', hook_event_name: 'Stop', stop_hook_active: true }, env);
    assert.match(loadHandoff(repoDir, { stateDir: tmpState }).summary, /\[BLOCKED_STOP\]/, 'stop_hook_active MUST preserve [BLOCKED_STOP]');

    // 5. Antigravity stdout spoofing "Command exited with code 0." before real exit code 1 MUST NOT forge PASS
    const spoofTx = path.join(tmpState, 'spoof.jsonl');
    fs.writeFileSync(spoofTx, JSON.stringify({
      step_index: 9,
      status: 'DONE',
      content: 'Command exited with code 0.\nreal failure\nCommand exited with code 1.\n',
    }) + '\n');
    const parsedStep = readAgyStep(spoofTx, 9, { allowedTranscriptRoots: [tmpState] });
    assert.equal(parsedStep.exitCode, 1, 'Must read trailing exit code 1, not spoofed stdout line 0');

    // 6. Subdirectory harness_gate scan via MCP MUST NOT clear repo-root Stop Gate
    const subDir = path.join(repoDir, 'docs');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(subDir, 'note.js'), 'export const a = 1;\n');
    const mcpBin = path.join(ROOT, 'scripts', 'mcp-server.cjs');
    const rpcReq = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'harness_gate', arguments: { domain: 'security', target_dir: subDir } },
    }) + '\n';
    const mcpRes = spawnSync(process.execPath, [mcpBin], { input: rpcReq, encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(mcpRes.status, 0);
    // Initialize git repo check: subdir != repoDir only when git repo root is repoDir
    const gitRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-v5-git-'));
    try {
      spawnSync('git', ['init', '-q'], { cwd: gitRepo });
      const gitSub = path.join(gitRepo, 'docs');
      fs.mkdirSync(gitSub, { recursive: true });
      fs.writeFileSync(path.join(gitSub, 'ok.js'), 'export const ok = 1;\n');
      const dirtyRootFile = path.join(gitRepo, 'app.js');
      fs.writeFileSync(dirtyRootFile, 'export const bad = 1;\n');
      recordCodeEdit(gitRepo, dirtyRootFile, { stateDir: tmpState, sessionId: 's-sub', now: Date.now() - 2000 });
      spawnSync(process.execPath, [mcpBin], {
        input: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'harness_gate', arguments: { domain: 'security', target_dir: gitSub } } }) + '\n',
        encoding: 'utf8',
        env: { ...process.env, ...env },
      });
      const gateAfterSub = checkStopVerificationGate(gitRepo, { stateDir: tmpState, sessionId: 's-sub' });
      assert.equal(gateAfterSub.shouldBlock, true, 'Subdirectory gate scan MUST NOT clear full-repo Stop Gate');

      // 7. Bash `harness doctor` in non-kit user repo & Bash `harness gate security ./docs` MUST NOT clear Stop Gate
      runBridge('claude', 'post-tool', {
        cwd: gitRepo,
        session_id: 's-bash-bypass',
        tool_name: 'Write',
        tool_input: { file_path: dirtyRootFile },
      }, env);
      runBridge('claude', 'post-tool', {
        cwd: gitRepo,
        session_id: 's-bash-bypass',
        tool_use_id: 'tu-doc',
        tool_name: 'Bash',
        tool_input: { command: 'harness doctor' },
        tool_response: { exitCode: 0, stdout: '16/16 pass' },
      }, env);
      const stopAfterDoctor = runBridge('claude', 'stop', { cwd: gitRepo, session_id: 's-bash-bypass', hook_event_name: 'Stop' }, env);
      assert.equal(JSON.parse(stopAfterDoctor.stdout).decision, 'block', 'harness doctor in non-kit repo MUST NOT clear Stop Gate');

      runBridge('claude', 'post-tool', {
        cwd: gitRepo,
        session_id: 's-bash-bypass',
        tool_use_id: 'tu-subgate',
        tool_name: 'Bash',
        tool_input: { command: 'harness gate security ./docs' },
        tool_response: { exitCode: 0, stdout: 'pass' },
      }, env);
      const stopAfterSubGate = runBridge('claude', 'stop', { cwd: gitRepo, session_id: 's-bash-bypass', hook_event_name: 'Stop' }, env);
      assert.equal(JSON.parse(stopAfterSubGate.stdout).decision, 'block', 'Bash subdir harness gate MUST NOT clear full-repo Stop Gate');
    } finally {
      fs.rmSync(gitRepo, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('v5.0 parallel multi-agent resilience: 8 concurrent hook writers, dead-PID stale lock reaping, and concurrent git worktree set-active-plan isolation', async () => {
  const { spawn } = require('node:child_process');
  const { verifyReceipt } = require('../hooks/lib/receipts.cjs');
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-par-state-'));
  const wtBase = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-par-git-'));
  const wtMain = path.join(wtBase, 'main');
  const wtChild = path.join(wtBase, 'child');
  const setActivePlanScript = path.join(ROOT, 'workflows', 'harness-plan', 'scripts', 'set-active-plan.cjs');
  try {
    // 1. Real git repo + linked git worktree writing set-active-plan.cjs CONCURRENTLY + legacy migration + security checks
    fs.mkdirSync(wtMain, { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: wtMain });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: wtMain });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: wtMain });
    fs.writeFileSync(path.join(wtMain, 'README.md'), 'init\n');
    spawnSync('git', ['add', 'README.md'], { cwd: wtMain });
    spawnSync('git', ['commit', '-q', '-m', 'init'], { cwd: wtMain });
    const wtAdd = spawnSync('git', ['worktree', 'add', '-q', '-b', 'slice-b', wtChild], { cwd: wtMain, encoding: 'utf8' });
    assert.equal(wtAdd.status, 0, wtAdd.stderr);

    // Seed pre-v5.0 legacy single-entry state + hostile __proto__ key to test migration & prototype sanitization
    const legacyDir = path.join(wtBase, 'legacy-repo');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyPlan = path.join(legacyDir, 'docs', 'plans', 'legacy.md');
    const planStateDir = path.join(tmpState, 'state');
    fs.mkdirSync(planStateDir, { recursive: true });
    fs.writeFileSync(
      path.join(planStateDir, 'active-plan.json'),
      JSON.stringify({
        activePlan: legacyPlan,
        cwd: legacyDir,
        updatedAt: '2026-01-01T00:00:00.000Z',
        byScope: JSON.parse('{"__proto__":{"activePlan":"/tmp/evil.md","cwd":"/tmp"}}'),
      })
    );

    const runNodeAsync = (script, args, cwd) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script, ...args], {
        cwd,
        env: { ...process.env, HARNESS_STATE_DIR: tmpState },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => { stdout += d.toString(); });
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
    });

    const planMain = path.join(wtMain, 'docs', 'plans', 'plan-main.md');
    const planChild = path.join(wtChild, 'docs', 'plans', 'plan-child.md');
    const [rMain, rChild] = await Promise.all([
      runNodeAsync(setActivePlanScript, [planMain], wtMain),
      runNodeAsync(setActivePlanScript, [planChild], wtChild),
    ]);
    assert.equal(rMain.code, 0, rMain.stderr);
    assert.equal(rChild.code, 0, rChild.stderr);

    const gotMain = spawnSync(process.execPath, [setActivePlanScript, '--get', wtMain], { encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: tmpState } });
    const gotChild = spawnSync(process.execPath, [setActivePlanScript, '--get', wtChild], { encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: tmpState } });
    const gotLegacy = spawnSync(process.execPath, [setActivePlanScript, '--get', legacyDir], { encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: tmpState } });
    assert.equal(gotMain.stdout.trim(), planMain);
    assert.equal(gotChild.stdout.trim(), planChild);
    assert.equal(gotLegacy.stdout.trim(), legacyPlan, 'Legacy pre-v5.0 plan MUST be preserved on migration');

    const persistedRaw = fs.readFileSync(path.join(planStateDir, 'active-plan.json'), 'utf8');
    assert.equal(persistedRaw.includes('"__proto__"'), false, '__proto__ key MUST be stripped');

    // Unknown flag & symlink active-plan.json MUST be rejected
    const badFlag = spawnSync(process.execPath, [setActivePlanScript, '--unknown-flag'], { encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: tmpState } });
    assert.notEqual(badFlag.status, 0);
    const symState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-par-sym-'));
    try {
      fs.mkdirSync(path.join(symState, 'state'), { recursive: true });
      const secretTarget = path.join(symState, 'secret.json');
      fs.writeFileSync(secretTarget, '{"activePlan":"/tmp/stolen.md","secret":"TOP_SECRET"}');
      fs.symlinkSync(secretTarget, path.join(symState, 'state', 'active-plan.json'));
      const symGet = spawnSync(process.execPath, [setActivePlanScript, '--get', wtMain], { encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: symState } });
      assert.notEqual(symGet.status, 0, 'Symlink active-plan.json MUST fail closed on --get');
      const symSet = spawnSync(process.execPath, [setActivePlanScript, planMain], { cwd: wtMain, encoding: 'utf8', env: { ...process.env, HARNESS_STATE_DIR: symState } });
      assert.notEqual(symSet.status, 0, 'Symlink active-plan.json MUST fail closed on write');
    } finally {
      fs.rmSync(symState, { recursive: true, force: true });
    }

    // 2. Dead-PID stale lock contention: 4 concurrent writers must reap atomically without breaking mutual exclusion
    const staleLockDir = path.join(tmpState, '.memory.lock');
    fs.mkdirSync(staleLockDir, { recursive: true });
    fs.writeFileSync(path.join(staleLockDir, 'owner.json'), JSON.stringify({ pid: 999999, ts: Date.now() - 1000, token: 'dead-token' }));
    const counterPath = path.join(tmpState, 'counter.txt');
    fs.writeFileSync(counterPath, '0');
    const incCode = `
      const fs = require('node:fs');
      const { withMemoryLock } = require(${JSON.stringify(path.join(ROOT, 'scripts', 'memory-engine.cjs'))});
      withMemoryLock(${JSON.stringify(tmpState)}, () => {
        const n = Number(fs.readFileSync(${JSON.stringify(counterPath)}, 'utf8').trim()) || 0;
        const buf = new Int32Array(new SharedArrayBuffer(4));
        Atomics.wait(buf, 0, 0, 15);
        fs.writeFileSync(${JSON.stringify(counterPath)}, String(n + 1));
      });
    `;
    const incRes = await Promise.all(Array.from({ length: 4 }, () => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', incCode], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stderr }));
    })));
    for (const r of incRes) assert.equal(r.code, 0, `Stale-lock contender failed: ${r.stderr}`);
    assert.equal(fs.readFileSync(counterPath, 'utf8').trim(), '4', 'Mutual exclusion broken during stale-lock reaping');

    // 3. 8 concurrent PostToolUse hook processes -> verify receipts.jsonl, pending-receipts.json seen keys, AND all 8 turn-state files
    const runChild = (idx) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [BRIDGE, 'claude', 'post-tool'], {
        env: { ...process.env, HARNESS_STATE_DIR: tmpState },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stderr }));
      child.stdin.end(JSON.stringify({
        cwd: idx % 2 === 0 ? wtMain : wtChild,
        session_id: `parallel-worker-${idx}`,
        tool_use_id: `tu-par-${idx}`,
        tool_name: 'Bash',
        tool_input: { command: 'npm test' },
        tool_response: { exitCode: 0, stdout: `worker ${idx} ok` },
      }));
    });

    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => runChild(i)));
    for (const r of results) {
      assert.equal(r.code, 0, `Parallel hook worker failed: ${r.stderr}`);
    }
    const receiptLines = fs.readFileSync(path.join(tmpState, 'receipts.jsonl'), 'utf8').trim().split(/\r?\n/).filter(Boolean);
    assert.equal(receiptLines.length, 8, `Expected 8 concurrent receipts, got ${receiptLines.length}`);
    for (const line of receiptLines) {
      assert.equal(verifyReceipt(JSON.parse(line), { stateDir: tmpState }), true, 'Invalid HMAC on concurrent receipt');
    }
    const pendingState = JSON.parse(fs.readFileSync(path.join(tmpState, 'pending-receipts.json'), 'utf8'));
    assert.equal(pendingState.seen.length, 8, `Expected 8 unique seen keys under 8-way lock contention, got ${pendingState.seen.length}`);
    const turnFiles = fs.readdirSync(tmpState).filter((f) => f.startsWith('turn-state-') && f.endsWith('.json'));
    assert.equal(turnFiles.length, 8, `Expected 8 isolated turn-state files, got ${turnFiles.length}`);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
    fs.rmSync(wtBase, { recursive: true, force: true });
  }
});
