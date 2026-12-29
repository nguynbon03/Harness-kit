#!/usr/bin/env node
/**
 * rea-reverse-gate.mjs — Deterministic Reverse-Engineering Toolchain & Artifact Gate
 * Checks native binary inspection tools (rea, objdump/otool, nm, strings, file), validates explicit
 * target files/directories when provided, and runs .mjs syntax checks.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const selfCheck = process.argv.includes('--self-check');
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));

if (targetArg && !selfCheck && !existsSync(resolve(targetArg))) {
  console.error(`FAIL: Target artifact/directory does not exist: ${resolve(targetArg)}`);
  process.exit(1);
}

const nativeTools = ['file', 'strings', 'nm', 'objdump'];
let foundNative = 0;
for (const t of nativeTools) {
  if (spawnSync('which', [t], { encoding: 'utf8' }).status === 0) foundNative += 1;
}
const hasRea = spawnSync('which', ['rea'], { encoding: 'utf8' }).status === 0;

let targetDetail = '';
let syntaxStatus = 0;
let syntaxOut = '';
if (targetArg && !selfCheck && statSync(resolve(targetArg)).isFile()) {
  const fRes = spawnSync('file', ['-b', resolve(targetArg)], { encoding: 'utf8' });
  if (fRes.status !== 0) {
    console.error(`FAIL: Unable to inspect artifact ${resolve(targetArg)}`);
    process.exit(1);
  }
  targetDetail = ` | target=${(fRes.stdout || '').trim().slice(0, 80)}`;
} else {
  const syntaxTarget = targetArg && !selfCheck ? [resolve(targetArg)] : [];
  const syntaxRes = spawnSync(process.execPath, [join(__dirname, 'vendor', 'career-ops-check-syntax.mjs'), ...syntaxTarget], { encoding: 'utf8' });
  syntaxStatus = syntaxRes.status ?? 1;
  syntaxOut = (syntaxRes.stdout || '').trim();
}

if (foundNative === 0 || syntaxStatus !== 0) {
  console.error(`FAIL: rea-reverse-gate failed (native=${foundNative}/${nativeTools.length}, syntaxExit=${syntaxStatus})`);
  process.exit(1);
}

console.log(`PASS: rea-reverse-gate verified (${foundNative}/${nativeTools.length} native binary tools ready | rea=${hasRea ? 'INSTALLED' : 'OPTIONAL'}${targetDetail}${syntaxOut ? ` | ${syntaxOut}` : ''})`);
