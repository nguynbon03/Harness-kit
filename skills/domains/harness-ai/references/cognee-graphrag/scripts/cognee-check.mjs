#!/usr/bin/env node
/**
 * cognee-check.mjs — Cognee GraphRAG Toolchain & Python Module Availability Gate.
 * Validates explicit target paths (fails on nonexistent targets) and probes cognee-cli / python cognee.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const selfCheck = process.argv.includes('--self-check');
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (targetArg && !selfCheck && !existsSync(resolve(targetArg))) {
  console.error(`FAIL: Target path does not exist: ${resolve(targetArg)}`);
  process.exit(1);
}

const r = spawnSync('which', ['cognee-cli'], { encoding: 'utf8' });
const py = spawnSync(
  'python3',
  ['-B', '-c', "import sys; sys.path = [p for p in sys.path if p]; import cognee"],
  { encoding: 'utf8', cwd: tmpdir() }
);
console.log(
  `cognee-check: cognee-cli=${r.status === 0 ? 'READY' : 'WARN (optional)'} | python-cognee=${py.status === 0 ? 'READY' : 'WARN (optional)'}`
);
process.exit(0);
