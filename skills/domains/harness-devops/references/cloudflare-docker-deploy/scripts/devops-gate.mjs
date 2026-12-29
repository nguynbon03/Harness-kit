#!/usr/bin/env node
/**
 * devops-gate.mjs — Real Dockerfile & CI/CD Hardening Gate.
 * Scans target directory for `FROM ...:latest`, `USER root`, and `curl`-piped-to-`bash` in Dockerfiles, plus bundled Python tools.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const targetArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (targetArg && !existsSync(resolve(targetArg))) {
  console.error(`FAIL: Target path does not exist: ${resolve(targetArg)}`);
  process.exit(1);
}
const target = resolve(targetArg || process.cwd());
let fail = 0;

for (const py of ['vendor/devops/docker_optimize.py', 'vendor/devops/cloudflare_deploy.py']) {
  const full = join(__dirname, py);
  if (existsSync(full)) {
    const r = spawnSync('python3', ['-I', '-B', '-c', "import ast, sys; ast.parse(open(sys.argv[1], 'rb').read(), sys.argv[1])", full], { encoding: 'utf8', cwd: tmpdir() });
    if (r.status !== 0) fail += 1;
  }
}

function findDevopsFiles(dir, out = { dockerfiles: [], scripts: [] }) {
  if (!existsSync(dir)) return out;
  if (!statSync(dir).isDirectory()) {
    if (/Dockerfile/i.test(dir)) out.dockerfiles.push(dir);
    else if (/\.sh$/i.test(dir)) out.scripts.push(dir);
    return out;
  }
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'vendor', '.venv'].includes(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) findDevopsFiles(full, out);
    else if (/^Dockerfile/i.test(e.name)) out.dockerfiles.push(full);
    else if (/\.sh$/i.test(e.name)) out.scripts.push(full);
  }
  return out;
}

const CURL_PIPE_SH_RE = /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i;
const { dockerfiles, scripts } = findDevopsFiles(target);
const dockerOptBin = join(__dirname, 'vendor/devops/docker_optimize.py');

for (const df of dockerfiles) {
  const rel = relative(target, df) || df;
  const src = readFileSync(df, 'utf8');
  if (/^FROM\s+\S+:latest\b/im.test(src)) {
    console.error(`  FAIL: ${rel} uses unpinned :latest tag in FROM`);
    fail += 1;
  }
  if (/^USER\s+root\s*$/im.test(src)) {
    console.error(`  FAIL: ${rel} runs final stage as USER root`);
    fail += 1;
  }
  if (CURL_PIPE_SH_RE.test(src)) {
    console.error(`  FAIL: ${rel} pipes curl/wget directly into shell (supply-chain risk)`);
    fail += 1;
  }
  if (existsSync(dockerOptBin)) {
    const r = spawnSync('python3', ['-I', '-B', dockerOptBin, df], { encoding: 'utf8', timeout: 15000, cwd: tmpdir() });
    if (r.status !== 0 && !/Errors:\s*0/.test(r.stdout || '')) {
      console.log(`  INFO [docker_optimize]: ${rel} flagged optimization issues`);
    }
  }
}

for (const sf of scripts) {
  if (sf.includes('/vendor/') || sf.endsWith('install.sh') || sf.endsWith('bootstrap.sh')) continue;
  const rel = relative(target, sf) || sf;
  const src = readFileSync(sf, 'utf8');
  if (CURL_PIPE_SH_RE.test(src)) {
    console.error(`  FAIL: ${rel} pipes curl/wget directly into shell`);
    fail += 1;
  }
}

console.log(`DEVOPS-GATE (${target}): audited ${dockerfiles.length} Dockerfile(s) + ${scripts.length} shell script(s) + bundled tools -> ${fail === 0 ? 'PASS' : `FAIL (${fail})`}`);
process.exit(fail ? 1 : 0);
