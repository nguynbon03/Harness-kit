#!/usr/bin/env node
/**
 * vault-exec.mjs — AK-Vault-style Secret-Blind Command Runner for Coding Agents
 * Lets agents execute commands using `${secret:KEY_NAME}` placeholders resolved at spawn time
 * from `~/.mykit/vault.env` (chmod 600) or macOS Keychain (`mykit-vault`), automatically scrubbing
 * any accidental echo of secret values from stdout/stderr (`[VAULT_REDACTED:KEY_NAME]`).
 *
 * Usage:
 *   node skills/harness-codemode-mcp/scripts/vault-exec.mjs --self-check
 *   node skills/harness-codemode-mcp/scripts/vault-exec.mjs -- <cmd> [args...]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function loadLocalVaultMap(vaultPath = join(homedir(), '.mykit', 'vault.env')) {
  const map = new Map();
  if (!existsSync(vaultPath)) return map;
  for (const line of readFileSync(vaultPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (k && v) map.set(k, v);
  }
  return map;
}

export function resolveSecretValue(name, vaultMap) {
  if (vaultMap && vaultMap.has(name)) return vaultMap.get(name);
  if (process.platform === 'darwin') {
    const kc = spawnSync('security', ['find-generic-password', '-s', 'mykit-vault', '-a', name, '-w'], { encoding: 'utf8' });
    if (kc.status === 0 && kc.stdout.trim()) return kc.stdout.trim();
  }
  return null;
}

export function runSecretBlind(argv, vaultMap = loadLocalVaultMap()) {
  if (process.env.MYKIT_IN_VAULT_EXEC === '1') {
    return { status: 6, stdout: '', stderr: 'FAIL-CLOSED (exit 6): Nested vault approval/execution inside an agent child process is forbidden.' };
  }
  const secretPairs = [];
  const missing = [];
  const resolvedArgs = argv.map((arg) =>
    String(arg).replace(/\$\{secret:([A-Za-z0-9_.-]+)\}/g, (_m, key) => {
      const val = resolveSecretValue(key, vaultMap);
      if (!val) {
        missing.push(key);
        return '';
      }
      secretPairs.push([key, val]);
      return val;
    })
  );

  if (missing.length > 0) {
    return { status: 8, stdout: '', stderr: `FAIL-CLOSED (exit 8): Missing secret(s) in vault: ${missing.join(', ')}` };
  }

  const childEnv = { ...process.env, MYKIT_IN_VAULT_EXEC: '1' };
  for (const [k, v] of secretPairs) childEnv[k] = v;

  const r = spawnSync(resolvedArgs[0], resolvedArgs.slice(1), { encoding: 'utf8', env: childEnv, timeout: 60000 });
  const scrub = (txt) => {
    let out = String(txt || '');
    for (const [k, v] of secretPairs) {
      if (v.length >= 4) out = out.split(v).join(`[VAULT_REDACTED:${k}]`);
    }
    return out;
  };
  return { status: r.status ?? 1, stdout: scrub(r.stdout), stderr: scrub(r.stderr) };
}

const args = process.argv.slice(2);
if (args.includes('--self-check')) {
  const fakeVault = new Map([['STRIPE_KEY', 'sk_test_super_secret_999999']]);
  const okRun = runSecretBlind([process.execPath, '-e', 'console.log("Auth=" + process.argv[1])', '${secret:STRIPE_KEY}'], fakeVault);
  const missingRun = runSecretBlind([process.execPath, '-e', 'console.log(process.argv[1])', '${secret:UNKNOWN_KEY}'], fakeVault);

  if (
    okRun.status !== 0 ||
    okRun.stdout.includes('sk_test_super_secret_999999') ||
    !okRun.stdout.includes('[VAULT_REDACTED:STRIPE_KEY]') ||
    missingRun.status !== 8
  ) {
    console.error('FAIL: vault-exec self-check failed', { okRun, missingRun });
    process.exit(1);
  }
  console.log('PASS: vault-exec.mjs --self-check verified Secret-Blind injection, stdout scrubbing & fail-closed exit 8.');
  process.exit(0);
}

const dashIdx = args.indexOf('--');
const cmdArgs = dashIdx !== -1 ? args.slice(dashIdx + 1) : args;
if (cmdArgs.length === 0) {
  console.error('Usage: node vault-exec.mjs --self-check | -- <command> [args with ${secret:NAME}]');
  process.exit(2);
}

const res = runSecretBlind(cmdArgs);
if (res.stdout) process.stdout.write(res.stdout);
if (res.stderr) process.stderr.write(res.stderr);
process.exit(res.status);
