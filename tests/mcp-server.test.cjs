'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SERVER_BIN = path.resolve(__dirname, '../scripts/mcp-server.cjs');

function sendRpcSession(frames, envExtra = {}) {
  const input = frames.map((f) => (typeof f === 'string' ? f : JSON.stringify(f))).join('\n') + '\n';
  const res = spawnSync(process.execPath, [SERVER_BIN], {
    input,
    encoding: 'utf8',
    timeout: 15_000,
    env: { ...process.env, ...envExtra },
  });
  assert.equal(res.status, 0, `MCP server exited ${res.status}: ${res.stderr}`);
  const outLines = res.stdout.split(/\r?\n/).filter(Boolean);
  return outLines.map((l) => JSON.parse(l));
}

test('harness mcp server handles initialize, tools/list (8 tools), and real tool calls cleanly over stdio JSON-RPC 2.0', () => {
  const cleanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-mcp-clean-'));
  const memState = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-mcp-state-'));
  try {
    fs.writeFileSync(path.join(cleanDir, 'index.js'), 'export const ok = 1;\n');

    const responses = sendRpcSession([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'harness_route', arguments: { prompt: 'Xây API thanh toán VietQR chống overselling và Stripe webhook', cwd: cleanDir } },
      },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'harness_gate', arguments: { domain: 'security', target_dir: cleanDir } },
      },
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'harness_script_list', arguments: { domain: 'security' } },
      },
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'harness_script_run', arguments: { script_id: 'remotion-verify', args: [] } },
      },
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'harness_memory_learn',
          arguments: { trigger: 'testing mcp server', rule: 'always verify stdio framing', scope: 'global', confidence: 4 },
        },
      },
      {
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'harness_memory_recall', arguments: { query: 'stdio framing', cwd: cleanDir } },
      },
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'harness_receipt_status', arguments: { cwd: cleanDir } },
      },
    ], { HARNESS_STATE_DIR: memState });

    assert.equal(responses.length, 9);
    assert.equal(responses[0].result.serverInfo.name, 'harness-kit');
    assert.equal(responses[0].result.protocolVersion, '2025-03-26');
    assert.equal(responses[1].result.tools.length, 8);

    const routePayload = JSON.parse(responses[2].result.content[0].text);
    assert.equal(routePayload.matched, true);
    assert.equal(routePayload.command, '/harness:be');
    assert.equal(routePayload.specialist, 'backend-architect');

    const gatePayload = JSON.parse(responses[3].result.content[0].text);
    assert.equal(gatePayload.ok, true);

    const listPayload = JSON.parse(responses[4].result.content[0].text);
    assert.ok(listPayload.scripts.some((s) => s.id === 'cf-audit-advise'));

    const runPayload = JSON.parse(responses[5].result.content[0].text);
    assert.equal(runPayload.exitCode, 0);

    const learned = JSON.parse(responses[6].result.content[0].text);
    assert.ok(learned.id);

    const recalled = JSON.parse(responses[7].result.content[0].text);
    assert.ok(recalled.lessons.some((l) => l.rule.includes('stdio framing')));

    const receipts = JSON.parse(responses[8].result.content[0].text);
    assert.equal(receipts.hasValidPass, false);
  } finally {
    fs.rmSync(cleanDir, { recursive: true, force: true });
    fs.rmSync(memState, { recursive: true, force: true });
  }
});

test('harness mcp server rejects malformed JSON, batch arrays, unknown tools, and sensitive .env paths', () => {
  const responses = sendRpcSession([
    '{not json',
    [{ jsonrpc: '2.0', id: 1, method: 'ping' }],
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nonexistent_tool', arguments: {} } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'harness_gate', arguments: { domain: 'security', target_dir: '/tmp/.env' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'harness_script_run', arguments: { script_id: 'resolve-env', args: ['.env'] } } },
  ]);

  assert.equal(responses[0].error.code, -32700);
  assert.equal(responses[1].error.code, -32600);
  assert.equal(responses[2].error.code, -32602);
  assert.equal(responses[3].error.code, -32602);
  assert.match(responses[3].error.message, /Blocked sensitive path/);
  assert.equal(responses[4].error.code, -32602);
  assert.match(responses[4].error.message, /Blocked sensitive path/);
});

test('intent-router handles Vietnamese "trình duyệt" without false-positive review match & returns unmatched on casual chat', () => {
  const { routePrompt } = require('../scripts/intent-router.cjs');
  const casual = routePrompt('chào bạn, hôm nay khỏe không?', { skipVault: true, skipMemory: true });
  assert.equal(casual.matched, false);

  const browser = routePrompt('mở trình duyệt web giúp tôi kiểm tra trang chủ', { skipVault: true, skipMemory: true });
  assert.notEqual(browser.command, '/harness:review');
});
