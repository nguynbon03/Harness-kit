'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TRACKER_BASENAMES = new Set(['WBS.md', 'TASKS.md', 'HANDOFF.md', 'plan.md']);
const CODE_PATH_RE =
  /^(?:src|app|apps|lib|packages|server|client|api|web|mobile|tests?|__tests__|e2e|prisma|drizzle|migrations|shopify-theme|shopify-extensions|hooks|scripts|workflows|skills|agents|bin)\//i;
const TRACKER_PATH_RE =
  /^(?:docs\/WBS\.md|docs\/plans\/.+\/plan\.md|docs\/specs\/.+\.md|\.scratch\/.+\/issues\/.+\.md|_ai\/(?:TASKS|HANDOFF)\.md)$/i;

function safeReadText(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function collectFilesRecursive(dir, predicate, out = [], depth = 0) {
  if (depth > 5 || !fs.existsSync(dir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(full, predicate, out, depth + 1);
    } else if (entry.isFile() && predicate(full, entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function resolveGitRoot(cwd) {
  if (!cwd || typeof cwd !== 'string') return null;
  try {
    const stat = fs.statSync(cwd);
    if (!stat.isDirectory()) return null;
  } catch {
    return null;
  }
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    }).trim() || null;
  } catch {
    return null;
  }
}

function findProgressTrackers(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) return [];
  const found = [];

  const directCandidates = [
    path.join(repoDir, 'docs', 'WBS.md'),
    path.join(repoDir, '_ai', 'TASKS.md'),
  ];
  for (const fp of directCandidates) {
    if (fs.existsSync(fp)) found.push(fp);
  }

  collectFilesRecursive(
    path.join(repoDir, 'docs', 'plans'),
    (_full, name) => name === 'plan.md',
    found
  );
  collectFilesRecursive(
    path.join(repoDir, 'docs', 'specs'),
    (_full, name) => name.endsWith('.md'),
    found
  );
  collectFilesRecursive(
    path.join(repoDir, '.scratch'),
    (full, name) => name.endsWith('.md') && full.split(path.sep).includes('issues'),
    found
  );

  return [...new Set(found)].sort();
}

function analyzeTrackerFile(repoDir, filePath) {
  const relPath = path.relative(repoDir, filePath).replace(/\\/g, '/');
  const text = safeReadText(filePath);
  const checked = (text.match(/^\s*-\s+\[[xX]\]\s+/gm) || []).length;

  // Exclude items explicitly under a non-code/business-only external checklist section
  const nonCodeMarker = text.search(/^##\s+.*(?:Ngoài phạm vi code|External \/ Non-Code|Business Go-Live)/im);
  const techScopeText = nonCodeMarker >= 0 ? text.slice(0, nonCodeMarker) : text;
  const unchecked = (techScopeText.match(/^\s*-\s+\[\s\]\s+/gm) || []).length;
  const readyForAgent = /\*\*Status:\*\*\s*ready-for-agent\b/i.test(text) ? 1 : 0;

  return { relPath, checked, unchecked, readyForAgent };
}

function summarizeTrackers(cwd) {
  const repoDir = resolveGitRoot(cwd) || cwd;
  const files = findProgressTrackers(repoDir);
  if (files.length === 0) {
    return {
      repoDir,
      hasTrackers: false,
      totalChecked: 0,
      totalUnchecked: 0,
      readyForAgentCount: 0,
      trackers: [],
      summaryLine: '',
    };
  }

  const trackers = files.map((f) => analyzeTrackerFile(repoDir, f));
  const totalChecked = trackers.reduce((s, t) => s + t.checked, 0);
  const totalUnchecked = trackers.reduce((s, t) => s + t.unchecked, 0);
  const readyForAgentCount = trackers.reduce((s, t) => s + t.readyForAgent, 0);

  const wbs = trackers.find((t) => t.relPath === 'docs/WBS.md');
  const ticketCount = trackers.filter((t) => t.relPath.includes('/issues/')).length;
  const ticketDone = trackers.filter((t) => t.relPath.includes('/issues/') && t.readyForAgent === 0 && t.unchecked === 0).length;

  const parts = [];
  if (wbs) parts.push(`WBS ${wbs.checked}[x]/${wbs.unchecked}[ ]`);
  if (ticketCount > 0) parts.push(`tickets ${ticketDone}/${ticketCount} done`);
  parts.push(`total ${totalChecked}[x]/${totalUnchecked}[ ]`);

  const summaryLine = `Progress Trackers (AUTO-ENFORCED): ${parts.join(' · ')} — update docs/WBS.md, plan.md, spec.md, tickets & _ai/TASKS.md immediately after every verified slice before committing.`;

  return {
    repoDir,
    hasTrackers: true,
    totalChecked,
    totalUnchecked,
    readyForAgentCount,
    trackers,
    summaryLine,
  };
}

function listChangedFiles(repoDir, includeWorkingTree) {
  const files = new Set();
  try {
    const staged = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    });
    for (const line of staged.split(/\r?\n/)) {
      const cleaned = line.trim();
      if (cleaned) files.add(cleaned.replace(/\\/g, '/'));
    }
  } catch {}

  if (includeWorkingTree) {
    try {
      const porcelain = execFileSync('git', ['status', '--porcelain'], {
        cwd: repoDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1500,
      });
      for (const line of porcelain.split(/\r?\n/)) {
        if (!line || line.length < 4) continue;
        let p = line.slice(3).trim();
        if (p.includes(' -> ')) p = p.split(' -> ').pop().trim();
        p = p.replace(/^"(.*)"$/, '$1').replace(/\\/g, '/');
        if (p) files.add(p);
      }
    } catch {}
  }

  return Array.from(files);
}

function isTrackerFile(relPath) {
  if (TRACKER_PATH_RE.test(relPath)) return true;
  const base = path.posix.basename(relPath);
  return TRACKER_BASENAMES.has(base) && (relPath.startsWith('docs/') || relPath.startsWith('_ai/'));
}

function isCodeOrTestFile(relPath) {
  if (isTrackerFile(relPath)) return false;
  return CODE_PATH_RE.test(relPath);
}

function checkCommitProgressSync(cwd, options = {}) {
  const { includeWorkingTree = false } = options;
  if (process.env.SKIP_PROGRESS_CHECK === '1') {
    return { ok: true, skipped: true };
  }

  const repoDir = resolveGitRoot(cwd);
  if (!repoDir) return { ok: true, hasTrackers: false };

  const summary = summarizeTrackers(repoDir);
  if (!summary.hasTrackers) return { ok: true, hasTrackers: false };

  // Nothing left unchecked in technical scope -> no drift possible
  if (summary.totalUnchecked === 0 && summary.readyForAgentCount === 0) {
    return { ok: true, hasTrackers: true, allComplete: true };
  }

  const changed = listChangedFiles(repoDir, includeWorkingTree);
  const changedCode = changed.filter(isCodeOrTestFile);
  if (changedCode.length === 0) {
    return { ok: true, hasTrackers: true, changedCode: [] };
  }

  const changedTrackers = changed.filter(isTrackerFile);
  if (changedTrackers.length > 0) {
    return { ok: true, hasTrackers: true, changedCode, changedTrackers };
  }

  const staleTrackers = summary.trackers
    .filter((t) => t.unchecked > 0 || t.readyForAgent > 0)
    .slice(0, 6)
    .map((t) => `${t.relPath} (${t.unchecked} [ ]${t.readyForAgent ? ', ready-for-agent' : ''})`);

  return {
    ok: false,
    hasTrackers: true,
    repoDir,
    changedCode,
    staleTrackers,
    reason:
      `Progress Sync Gate: attempting to commit ${changedCode.length} code/test file(s) while unchecked progress trackers were NOT updated (${staleTrackers.join(', ')}). ` +
      `Tick [x] in docs/WBS.md, docs/plans/*/plan.md, .scratch/*/issues/*.md, or _ai/TASKS.md first (or pass SKIP_PROGRESS_CHECK=1 for intentional non-milestone commits).`,
  };
}

function parseGitCommitCommand(cmd, baseCwd = '') {
  if (!cmd || typeof cmd !== 'string') return null;
  if (/\bSKIP_PROGRESS_CHECK=1\b/.test(cmd)) return null;

  // Strip commit message strings so quoted words like "git commit" don't confuse parser
  const sanitized = cmd.replace(
    /\bgit\s+commit\b[^;&|\n]*?\s(?:-m|--message)(?:=|\s+)(?:'[^']*'|"(?:[^"\\`$]|\\.)*")/gi,
    'git commit'
  );
  const segments = sanitized.split(/(?:&&|\|\||[;\n])+/);

  let activeCwd = baseCwd || '';
  let sawGitAdd = false;

  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;

    // Track `cd <dir>` earlier in chained command
    const cdMatch = seg.match(/^cd\s+(?:"([^"]+)"|'([^']+)'|(\S+))/);
    if (cdMatch) {
      const target = cdMatch[1] || cdMatch[2] || cdMatch[3];
      activeCwd = path.isAbsolute(target) ? target : (activeCwd ? path.resolve(activeCwd, target) : target);
      continue;
    }

    if (/\bgit\b(?:\s+(?:-C\s+(?:"[^"]+"|'[^']+'|\S+)|--[\w-]+(?:=\S+)?))*\s+add\b/i.test(seg)) {
      sawGitAdd = true;
      continue;
    }

    const commitMatch = seg.match(
      /^(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*)git\s+(?:(?:-C\s+(?:"([^"]+)"|'([^']+)'|(\S+))\s+)|(?:-c\s+\S+\s+)|(?:--[\w-]+(?:=\S+)?\s+))*commit\b(.*)$/i
    );
    if (commitMatch) {
      const gitC = commitMatch[1] || commitMatch[2] || commitMatch[3];
      const rest = commitMatch[4] || '';
      if (/--allow-empty\b/.test(rest)) return null;
      const repoDir = gitC
        ? (path.isAbsolute(gitC) ? gitC : (activeCwd ? path.resolve(activeCwd, gitC) : gitC))
        : activeCwd;
      const commitStagesAll = /(?:^|\s)(?:-[a-zA-Z]*a[a-zA-Z]*|--all)(?=\s|$)/.test(rest);
      return {
        repoDir,
        includeWorkingTree: sawGitAdd || commitStagesAll,
      };
    }
  }

  return null;
}

function evaluateCommitProgressGate(cmd, baseCwd = '') {
  const parsed = parseGitCommitCommand(cmd, baseCwd);
  if (!parsed || !parsed.repoDir) return null;
  const verdict = checkCommitProgressSync(parsed.repoDir, {
    includeWorkingTree: parsed.includeWorkingTree,
  });
  return verdict.ok ? null : verdict.reason;
}

function resolveStableNodeBin() {
  const candidates = ['/opt/homebrew/bin/node', '/usr/local/bin/node', process.execPath];
  for (const c of candidates) {
    if (c && fs.existsSync(c) && !c.includes('/Cellar/')) return c;
  }
  return 'node';
}

function installGitPreCommitHook(targetDir) {
  const repoDir = resolveGitRoot(targetDir);
  if (!repoDir) {
    throw new Error(`Not a git repository: ${targetDir}`);
  }
  const hooksDir = path.join(repoDir, '.githooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  const hookPath = path.join(hooksDir, 'pre-commit');
  const nodeBin = resolveStableNodeBin();
  const harnessBin = path.resolve(__dirname, '..', '..', 'bin', 'harness');

  const script = `#!/bin/sh
# Auto-installed by Harness Kit — Mandatory Live Progress Sync Gate
set -e
if [ "\${SKIP_PROGRESS_CHECK:-0}" = "1" ]; then
  exit 0
fi
NODE_BIN="${nodeBin}"
if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node || true)"
fi
if [ -n "$NODE_BIN" ] && [ -f "${harnessBin}" ]; then
  "$NODE_BIN" "${harnessBin}" progress check --staged "$PWD"
fi
`;
  fs.writeFileSync(hookPath, script, { mode: 0o755 });
  fs.chmodSync(hookPath, 0o755);
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: repoDir, stdio: 'ignore' });

  return { repoDir, hookPath };
}

module.exports = {
  resolveGitRoot,
  findProgressTrackers,
  summarizeTrackers,
  checkCommitProgressSync,
  parseGitCommitCommand,
  evaluateCommitProgressGate,
  installGitPreCommitHook,
};
