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
  assert.ok(parsed.hookSpecificOutput.additionalContext.length <= 480);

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
