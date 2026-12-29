#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { isSensitivePath } = require('../hooks/lib/security.cjs');
const { REQUIRED_CLIS, DETERMINISTIC_SCANNERS } = require('./check-clis.cjs');
const { auditAbsorbManifest } = require('./absorb-audit.cjs');

const ROOT = path.resolve(__dirname, '..');
const MAX_WALK_DEPTH = 16;
const MAX_WALK_FILES = 30000;
const MAX_DOC_BYTES = 512 * 1024;
const ALWAYS_IGNORED_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', '.DS_Store']);
const SCRIPT_EXT_RE = /\.(?:cjs|mjs|js|py|sh|ts)$/i;

function resolveCanonicalRoot(rootDir = ROOT) {
  try {
    return fs.realpathSync(rootDir);
  } catch {
    return path.resolve(rootDir);
  }
}

function isContained(rootReal, targetPath) {
  const rel = path.relative(rootReal, targetPath);
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function safeReadText(filePath, rootReal) {
  try {
    const lst = fs.lstatSync(filePath);
    if (!lst.isFile() || lst.isSymbolicLink() || lst.size > MAX_DOC_BYTES) return null;
    const real = fs.realpathSync(filePath);
    if (real !== rootReal && !isContained(rootReal, real)) return null;
    if (isSensitivePath(real, rootReal)) return null;
    return fs.readFileSync(real, 'utf8');
  } catch {
    return null;
  }
}

function walkSubtreeStats(dirAbs, rootReal) {
  const stats = { files: 0, mdFiles: 0, scriptFiles: 0, assetFiles: 0, capped: false };
  if (!fs.existsSync(dirAbs)) return stats;
  try {
    const lst = fs.lstatSync(dirAbs);
    if (!lst.isDirectory() || lst.isSymbolicLink()) return stats;
  } catch {
    return stats;
  }

  (function walk(cur, depth) {
    if (depth > MAX_WALK_DEPTH || stats.files >= MAX_WALK_FILES) {
      stats.capped = true;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ALWAYS_IGNORED_DIRS.has(ent.name) || ent.isSymbolicLink()) continue;
      if (ent.name === '.DS_Store') continue;
      const full = path.join(cur, ent.name);
      if (isSensitivePath(full, rootReal)) continue;
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        if (stats.files >= MAX_WALK_FILES) {
          stats.capped = true;
          return;
        }
        stats.files++;
        if (ent.name.endsWith('.md')) stats.mdFiles++;
        else if (SCRIPT_EXT_RE.test(ent.name)) stats.scriptFiles++;
        else stats.assetFiles++;
      }
    }
  })(dirAbs, 0);

  return stats;
}

function countGitTrackedFiles(rootReal) {
  try {
    const raw = execFileSync('git', ['ls-files', '-z'], {
      cwd: rootReal,
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return raw.split('\0').filter(Boolean).length;
  } catch {
    return walkSubtreeStats(rootReal, rootReal).files;
  }
}

function countMcpToolsLive(rootReal) {
  // Parse TOOLS array lazily without creating a circular require with mcp-server.cjs
  const mcpPath = path.join(rootReal, 'scripts', 'mcp-server.cjs');
  const raw = safeReadText(mcpPath, rootReal);
  if (!raw) return 0;
  let count = 0;
  let inTools = false;
  for (const line of raw.split(/\r?\n/)) {
    if (!inTools) {
      if (/^const\s+TOOLS\s*=\s*\[/.test(line)) inTools = true;
      continue;
    }
    if (/^\];\s*$/.test(line)) break;
    if (/^\s+name:\s*['"][a-z0-9_]+['"],/.test(line)) count++;
  }
  return count;
}

function countCoreMcpsLive(rootReal) {
  const mcpSyncPath = path.join(rootReal, 'scripts', 'mcp-sync.cjs');
  const raw = safeReadText(mcpSyncPath, rootReal);
  if (!raw) return 0;
  const start = raw.indexOf('function getCoreMcpSpecs(');
  if (start < 0) return 0;
  const end = raw.indexOf('return specs;', start);
  if (end < 0) return 0;
  const body = raw.slice(start, end);
  const keys = new Set();
  for (const m of body.matchAll(/\bspecs(?:\.([a-zA-Z0-9_]+)|\[['"]([a-zA-Z0-9_-]+)['"]\])\s*=/g)) {
    keys.add(m[1] || m[2]);
  }
  return keys.size;
}

function countDirMatching(dirAbs, rootReal, filterFn) {
  if (!fs.existsSync(dirAbs)) return 0;
  let n = 0;
  try {
    for (const ent of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      if (ent.isSymbolicLink() || ent.name.startsWith('.')) continue;
      const full = path.join(dirAbs, ent.name);
      if (isSensitivePath(full, rootReal)) continue;
      if (filterFn(ent, full)) n++;
    }
  } catch {}
  return n;
}

function listSkillBucket(rootReal, relBase, prefixFilter) {
  const absBase = path.join(rootReal, relBase);
  if (!fs.existsSync(absBase)) return [];
  const rows = [];
  let entries;
  try {
    entries = fs.readdirSync(absBase, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const ent of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!ent.isDirectory() || ent.isSymbolicLink() || ent.name.startsWith('.')) continue;
    if (prefixFilter && !ent.name.startsWith(prefixFilter)) continue;
    const dirAbs = path.join(absBase, ent.name);
    const skillPath = path.join(dirAbs, 'SKILL.md');
    if (!fs.existsSync(skillPath)) continue;
    const st = walkSubtreeStats(dirAbs, rootReal);
    const skillText = safeReadText(skillPath, rootReal) || '';
    const skillLines = skillText ? skillText.split(/\r?\n/).length : 0;
    const shortName = prefixFilter ? ent.name.slice(prefixFilter.length) : ent.name;
    rows.push({
      dir: ent.name,
      name: shortName,
      command: prefixFilter ? `/harness:${shortName}` : shortName,
      skillLines,
      ...st,
    });
  }
  return rows;
}

function collectInventory(rootDir = ROOT, opts = {}) {
  const rootReal = resolveCanonicalRoot(rootDir);
  const fast = Boolean(opts && opts.fast);
  let version = '0.0.0';
  const pkgRaw = safeReadText(path.join(rootReal, 'package.json'), rootReal);
  if (pkgRaw) {
    try { version = String(JSON.parse(pkgRaw).version || '0.0.0'); } catch {}
  }

  const workflows = listSkillBucket(rootReal, 'workflows', 'harness-');
  const domains = listSkillBucket(rootReal, path.join('skills', 'domains'), 'harness-');
  const coreSkills = listSkillBucket(rootReal, path.join('skills', 'core'), '');

  const agentsDir = path.join(rootReal, 'agents');
  const agentNames = [];
  if (fs.existsSync(agentsDir)) {
    for (const ent of fs.readdirSync(agentsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isFile() && !ent.isSymbolicLink() && ent.name.endsWith('.md')) {
        agentNames.push(ent.name.replace(/\.md$/i, ''));
      }
    }
  }

  // Manifest & KEEP repos
  let keepRepos = [];
  let requiredFilesTotal = 0;
  let detachedRepos = [];
  const manifestRaw = safeReadText(path.join(rootReal, 'docs', 'ABSORB_MANIFEST.json'), rootReal);
  if (manifestRaw) {
    try {
      const m = JSON.parse(manifestRaw);
      if (Array.isArray(m.repos)) {
        keepRepos = m.repos.map((r) => {
          const reqCount = Array.isArray(r.requiredFiles) ? r.requiredFiles.length : 0;
          requiredFilesTotal += reqCount;
          if (r.archiveStatus === 'detached-harvested') {
            detachedRepos.push(r.repo || r.canonicalKey);
          }
          return {
            id: r.id,
            repo: r.repo,
            canonicalKey: r.canonicalKey,
            archiveStatus: r.archiveStatus || 'active',
            requiredFiles: reqCount,
            localTargets: Array.isArray(r.localTargets) ? r.localTargets.length : 0,
          };
        });
      }
    } catch {}
  }

  // Fine-grained sub-asset ground truth (prevents drift on notable pack counts in README & MATRIX)
  const designMdBrands = countDirMatching(
    path.join(rootReal, 'skills', 'domains', 'harness-fe', 'references', 'design-md'),
    rootReal,
    (ent, full) => ent.isDirectory() && fs.existsSync(path.join(full, 'DESIGN.md'))
  );
  const hallmarkThemes = countDirMatching(
    path.join(rootReal, 'skills', 'domains', 'harness-fe', 'references', 'hallmark-themes'),
    rootReal,
    (ent) => ent.isFile() && ent.name.endsWith('.md') && ent.name.toLowerCase() !== 'readme.md'
  );
  const harness2CoreModules = countDirMatching(
    path.join(rootReal, 'workflows', 'harness-retro', 'references', 'harness2', 'core'),
    rootReal,
    (ent) => ent.isFile() && ent.name.endsWith('.py')
  );
  const gstackSkillDirs = countDirMatching(
    path.join(rootReal, 'vendor', 'gstack'),
    rootReal,
    (ent, full) => ent.isDirectory() && ent.name !== 'bin' && fs.existsSync(path.join(full, 'SKILL.md'))
  );
  const gstackShims = countDirMatching(
    path.join(rootReal, 'vendor', 'gstack', 'bin'),
    rootReal,
    (ent) => ent.isFile() && ent.name.startsWith('gstack-') && ent.name !== 'gstack-bridge.cjs'
  );
  const gstackTotalBins = countDirMatching(
    path.join(rootReal, 'vendor', 'gstack', 'bin'),
    rootReal,
    (ent) => ent.isFile()
  );

  const repoWalk = fast ? { files: 0, mdFiles: 0, scriptFiles: 0, assetFiles: 0 } : walkSubtreeStats(rootReal, rootReal);
  const gitTrackedFiles = fast ? 0 : countGitTrackedFiles(rootReal);
  const domainFiles = domains.reduce((s, d) => s + d.files, 0);
  const workflowFiles = workflows.reduce((s, w) => s + w.files, 0);
  const coreSkillFiles = coreSkills.reduce((s, c) => s + c.files, 0);
  const mcpToolCount = countMcpToolsLive(rootReal);
  const coreMcpCount = countCoreMcpsLive(rootReal);

  return {
    version,
    generatedAt: new Date().toISOString(),
    totals: {
      gitTrackedFiles,
      diskFiles: repoWalk.files,
      totalMdFiles: repoWalk.mdFiles,
      totalScriptFiles: repoWalk.scriptFiles,
      totalAssetFiles: repoWalk.assetFiles,
      workflows: workflows.length,
      domains: domains.length,
      commands: workflows.length + domains.length,
      coreSkills: coreSkills.length,
      totalSkillsAndWorkflows: workflows.length + domains.length + coreSkills.length,
      agents: agentNames.length,
      domainFiles,
      workflowFiles,
      coreSkillFiles,
      mcpTools: mcpToolCount,
      coreMcps: coreMcpCount,
      requiredClis: REQUIRED_CLIS.length,
      staticScanners: DETERMINISTIC_SCANNERS.length,
      keepRepos: keepRepos.length,
      requiredVerbatimFiles: requiredFilesTotal,
    },
    subAssets: {
      designMdBrands,
      hallmarkThemes,
      harness2CoreModules,
      gstackSkillDirs,
      gstackShims,
      gstackTotalBins,
    },
    workflows,
    domains,
    coreSkills,
    agents: agentNames,
    absorb: {
      keepRepos,
      detachedRepos,
    },
  };
}

function parseIntComma(s) {
  return Number.parseInt(String(s || '').replace(/,/g, ''), 10);
}

/**
 * Deterministic, linear-time (zero-ReDoS) verification that README.md and docs/CHERRY_PICK_MATRIX.md
 * contain ZERO drifted/hardcoded counts relative to live disk ground truth.
 */
function checkReadmeDrift(rootDir = ROOT, existingInv = null, opts = {}) {
  const rootReal = resolveCanonicalRoot(rootDir);
  const inv = existingInv || collectInventory(rootReal, { fast: Boolean(opts && opts.fast) });
  const drifts = [];

  const readmeRaw = safeReadText(path.join(rootReal, 'README.md'), rootReal);
  if (!readmeRaw) {
    return {
      ok: false,
      drifts: ['Missing or unreadable README.md'],
      summary: inv.totals,
    };
  }

  const readmeLines = readmeRaw.split(/\r?\n/);
  const domainByName = new Map(inv.domains.map((d) => [d.name, d]));
  const seenReadmeDomains = new Set();

  let sawDomainTotal = false;
  let sawMcpHeader = false;
  let sawMcpCli = false;
  let sawCliCount = false;
  let sawSkillMdCount = false;
  let sawWorkflowHeading = false;
  let sawDomainHeading = false;
  let sawCommandHeading = false;

  for (let i = 0; i < readmeLines.length; i++) {
    const line = readmeLines[i];
    const lineNo = i + 1;

    // 1. Version header: `# Harness Kit (\`vX.Y.Z\``
    if (lineNo === 1) {
      const vm = line.match(/`v([0-9]+\.[0-9]+\.[0-9]+)`/);
      if (vm && vm[1] !== inv.version) {
        drifts.push(`README.md:${lineNo}: version v${vm[1]} != package.json v${inv.version}`);
      }
    }

    // 2. Per-domain table row: `| `/harness:<name>` | <count> | ...`
    const domRow = line.match(/^\|\s*`\/harness:([a-z0-9-]+)`\s*\|\s*([0-9,]+)\s*\|/);
    if (domRow) {
      const dName = domRow[1];
      const claimed = parseIntComma(domRow[2]);
      seenReadmeDomains.add(dName);
      const actual = domainByName.get(dName);
      if (!actual) {
        drifts.push(`README.md:${lineNo}: domain /harness:${dName} does not exist on disk`);
      } else if (claimed !== actual.files) {
        drifts.push(`README.md:${lineNo}: /harness:${dName} claims ${claimed} files, live disk has ${actual.files}`);
      }
    }

    // 3. Domain total header: `9 First-Class Industry Domains (... — 2,334 verbatim operational files)`
    const domTotal = line.match(/^###\s+(\d+)\s+First-Class Industry Domains\b[^0-9]*([0-9,]+)\s+verbatim operational files/i);
    if (domTotal) {
      sawDomainHeading = true;
      sawDomainTotal = true;
      const claimedDom = parseIntComma(domTotal[1]);
      const claimedFiles = parseIntComma(domTotal[2]);
      if (claimedDom !== inv.totals.domains) {
        drifts.push(`README.md:${lineNo}: claims ${claimedDom} domains, live disk has ${inv.totals.domains}`);
      }
      if (claimedFiles !== inv.totals.domainFiles) {
        drifts.push(`README.md:${lineNo}: claims ${claimedFiles} domain files, live disk has ${inv.totals.domainFiles}`);
      }
    }

    // 4. Workflow heading & command heading
    const cmdH = line.match(/^##\s+(\d+)\s+First-Class\s+`\/harness:\*`\s+Commands/i);
    if (cmdH) {
      sawCommandHeading = true;
      const claimed = parseIntComma(cmdH[1]);
      if (claimed !== inv.totals.commands) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} /harness:* commands, live disk has ${inv.totals.commands}`);
      }
    }
    const wfH = line.match(/^###\s+(\d+)\s+Engineering Workflows\b/i);
    if (wfH) {
      sawWorkflowHeading = true;
      const claimed = parseIntComma(wfH[1]);
      if (claimed !== inv.totals.workflows) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} workflows, live disk has ${inv.totals.workflows}`);
      }
    }

    // 5. MCP tool count (`11-tool \`harness\` MCP` and `(11 typed tools)`)
    const mcpH = line.match(/\b(\d+)-tool\s+`harness`\s+MCP\b/i);
    if (mcpH) {
      sawMcpHeader = true;
      const claimed = parseIntComma(mcpH[1]);
      if (claimed !== inv.totals.mcpTools) {
        drifts.push(`README.md:${lineNo}: claims ${claimed}-tool harness MCP, live mcp-server.cjs has ${inv.totals.mcpTools}`);
      }
    }
    const mcpC = line.match(/\((\d+)\s+typed\s+tools\)/i);
    if (mcpC) {
      sawMcpCli = true;
      const claimed = parseIntComma(mcpC[1]);
      if (claimed !== inv.totals.mcpTools) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} typed tools, live mcp-server.cjs has ${inv.totals.mcpTools}`);
      }
    }

    // 6. Core MCPs & Agents & SKILL.md & CLIs
    const coreMcpM = line.match(/\*\*(\d+)\s+Core\s+MCPs\*\*/i);
    if (coreMcpM) {
      const claimed = parseIntComma(coreMcpM[1]);
      if (claimed !== inv.totals.coreMcps) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} Core MCPs, live mcp-sync.cjs has ${inv.totals.coreMcps}`);
      }
    }
    const agentM = line.match(/\*\*(\d+)\s+Role-Matched\s+Specialists\*\*/i);
    if (agentM) {
      const claimed = parseIntComma(agentM[1]);
      if (claimed !== inv.totals.agents) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} specialists, live agents/ has ${inv.totals.agents}`);
      }
    }
    const skM = line.match(/\b(\d+)\s+SKILL\.md\b/);
    if (skM) {
      sawSkillMdCount = true;
      const claimed = parseIntComma(skM[1]);
      if (claimed !== inv.totals.totalSkillsAndWorkflows) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} SKILL.md, live disk has ${inv.totals.totalSkillsAndWorkflows}`);
      }
    }
    const cliM = line.match(/\b(\d+)-CLI\s+check\b/i);
    if (cliM) {
      sawCliCount = true;
      const claimed = parseIntComma(cliM[1]);
      if (claimed !== inv.totals.requiredClis) {
        drifts.push(`README.md:${lineNo}: claims ${claimed}-CLI check, live check-clis.cjs has ${inv.totals.requiredClis}`);
      }
    }

    // 7. Sub-asset pack claims (design-md & hallmark-themes)
    const dmM = line.match(/\b(\d+)\s+brand\s+`design-md`/i);
    if (dmM && inv.subAssets.designMdBrands > 0) {
      const claimed = parseIntComma(dmM[1]);
      if (claimed !== inv.subAssets.designMdBrands) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} brand design-md, live disk has ${inv.subAssets.designMdBrands}`);
      }
    }
    const htM = line.match(/\b(\d+)\s+`hallmark-themes`/i);
    if (htM && inv.subAssets.hallmarkThemes > 0) {
      const claimed = parseIntComma(htM[1]);
      if (claimed !== inv.subAssets.hallmarkThemes) {
        drifts.push(`README.md:${lineNo}: claims ${claimed} hallmark-themes, live disk has ${inv.subAssets.hallmarkThemes}`);
      }
    }

    // 8. Doctor check count (`19/19 full health`)
    if (typeof opts.expectedDoctorChecks === 'number' && opts.expectedDoctorChecks > 0) {
      const docM = line.match(/\b(\d+)\/(\d+)\s+full\s+health\b/i);
      if (docM) {
        const a = parseIntComma(docM[1]);
        const b = parseIntComma(docM[2]);
        if (a !== opts.expectedDoctorChecks || b !== opts.expectedDoctorChecks) {
          drifts.push(`README.md:${lineNo}: claims ${a}/${b} doctor checks, live doctor runs ${opts.expectedDoctorChecks}`);
        }
      }
    }
  }

  for (const d of inv.domains) {
    if (!seenReadmeDomains.has(d.name)) {
      drifts.push(`README.md: missing domain row for /harness:${d.name} (${d.files} files)`);
    }
  }
  if (!sawCommandHeading) drifts.push('README.md: missing "## <N> First-Class `/harness:*` Commands" heading');
  if (!sawWorkflowHeading) drifts.push('README.md: missing "### <N> Engineering Workflows" heading');
  if (!sawDomainHeading || !sawDomainTotal) drifts.push('README.md: missing "### <N> First-Class Industry Domains (... verbatim operational files)" heading');
  if (!sawMcpHeader) drifts.push('README.md: missing "<N>-tool `harness` MCP" count');
  if (!sawMcpCli) drifts.push('README.md: missing "(<N> typed tools)" CLI count');
  if (!sawSkillMdCount) drifts.push('README.md: missing "<N> SKILL.md" count');
  if (!sawCliCount) drifts.push('README.md: missing "<N>-CLI check" count');

  // Cross-check docs/CHERRY_PICK_MATRIX.md KEEP count & drifted sub-asset claims
  const matrixRaw = safeReadText(path.join(rootReal, 'docs', 'CHERRY_PICK_MATRIX.md'), rootReal);
  if (matrixRaw) {
    const mLines = matrixRaw.split(/\r?\n/);
    for (let i = 0; i < mLines.length; i++) {
      const line = mLines[i];
      const lineNo = i + 1;
      const keepH = line.match(/^##\s+A\.[^(]*\((\d+)\s+Repositories\b/i);
      if (keepH) {
        const claimed = parseIntComma(keepH[1]);
        if (claimed !== inv.totals.keepRepos) {
          drifts.push(`docs/CHERRY_PICK_MATRIX.md:${lineNo}: Section A claims ${claimed} Repositories, ABSORB_MANIFEST.json has ${inv.totals.keepRepos}`);
        }
      }
      const dmM = line.match(/\b(\d+)\s+brand\s+`design-md`/i);
      if (dmM && inv.subAssets.designMdBrands > 0) {
        const claimed = parseIntComma(dmM[1]);
        if (claimed !== inv.subAssets.designMdBrands) {
          drifts.push(`docs/CHERRY_PICK_MATRIX.md:${lineNo}: claims ${claimed} brand design-md, live disk has ${inv.subAssets.designMdBrands}`);
        }
      }
      const htM = line.match(/\b(\d+)\s+`hallmark-themes`/i);
      if (htM && inv.subAssets.hallmarkThemes > 0) {
        const claimed = parseIntComma(htM[1]);
        if (claimed !== inv.subAssets.hallmarkThemes) {
          drifts.push(`docs/CHERRY_PICK_MATRIX.md:${lineNo}: claims ${claimed} hallmark-themes, live disk has ${inv.subAssets.hallmarkThemes}`);
        }
      }
      const h2M = line.match(/`core\/\*\.py`\s*\((\d+)\s+(?:modules|files)\)/i);
      if (h2M && inv.subAssets.harness2CoreModules > 0) {
        const claimed = parseIntComma(h2M[1]);
        if (claimed !== inv.subAssets.harness2CoreModules) {
          drifts.push(`docs/CHERRY_PICK_MATRIX.md:${lineNo}: claims harness2 core/*.py (${claimed}), live disk has ${inv.subAssets.harness2CoreModules}`);
        }
      }
    }
  }

  // Verify ABSORB_MANIFEST.json description count matches repos.length
  const manifestRaw = safeReadText(path.join(rootReal, 'docs', 'ABSORB_MANIFEST.json'), rootReal);
  if (manifestRaw) {
    try {
      const m = JSON.parse(manifestRaw);
      const dm = String(m.description || '').match(/\ball\s+(\d+)\s+KEEP\s+repositories\b/i);
      if (dm && parseIntComma(dm[1]) !== inv.totals.keepRepos) {
        drifts.push(`docs/ABSORB_MANIFEST.json: description claims ${dm[1]} KEEP repositories, repos.length is ${inv.totals.keepRepos}`);
      }
    } catch {
      drifts.push('docs/ABSORB_MANIFEST.json: invalid JSON');
    }
  }

  return {
    ok: drifts.length === 0,
    drifts,
    summary: inv.totals,
  };
}

function formatInventoryMarkdown(inv) {
  const lines = [];
  lines.push(`# Harness Kit Live Inventory (v${inv.version} — Computed ${inv.generatedAt})`);
  lines.push('');
  lines.push(`- **Git-tracked files**: ${inv.totals.gitTrackedFiles} (`.concat(
    `${inv.totals.totalMdFiles} .md · ${inv.totals.totalScriptFiles} scripts · ${inv.totals.totalAssetFiles} assets)`
  ));
  lines.push(`- **Commands**: ${inv.totals.commands} \`/harness:*\` (${inv.totals.workflows} workflows + ${inv.totals.domains} domains) · **Core skills**: ${inv.totals.coreSkills} · **Total SKILL.md**: ${inv.totals.totalSkillsAndWorkflows}`);
  lines.push(`- **Specialist agents**: ${inv.totals.agents} · **MCP tools**: ${inv.totals.mcpTools} (${inv.totals.coreMcps} Core MCPs) · **CLIs**: ${inv.totals.requiredClis} · **Scanners**: ${inv.totals.staticScanners}`);
  lines.push(`- **KEEP repos**: ${inv.totals.keepRepos} (${inv.totals.requiredVerbatimFiles} required verbatim files${inv.absorb.detachedRepos.length ? `; retired local archive harvested standalone: ${inv.absorb.detachedRepos.join(', ')}` : ''})`);
  lines.push('');
  lines.push('## Engineering Workflows (`workflows/harness-*`)');
  lines.push('| Command | Files | .md | Scripts | Assets | Router Lines |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const w of inv.workflows) {
    lines.push(`| \`${w.command}\` | ${w.files} | ${w.mdFiles} | ${w.scriptFiles} | ${w.assetFiles} | ${w.skillLines} |`);
  }
  lines.push('');
  lines.push('## Industry Domains (`skills/domains/harness-*`)');
  lines.push('| Command | Files | .md | Scripts | Assets | Router Lines |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const d of inv.domains) {
    lines.push(`| \`${d.command}\` | ${d.files} | ${d.mdFiles} | ${d.scriptFiles} | ${d.assetFiles} | ${d.skillLines} |`);
  }
  lines.push('');
  lines.push('## Core Skills (`skills/core/*`)');
  lines.push('| Skill | Files | .md | Scripts | Assets | Router Lines |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const c of inv.coreSkills) {
    lines.push(`| \`${c.name}\` | ${c.files} | ${c.mdFiles} | ${c.scriptFiles} | ${c.assetFiles} | ${c.skillLines} |`);
  }
  return lines.join('\n');
}

function runInventoryCli(rawArgs = [], rootDir = ROOT) {
  const args = Array.isArray(rawArgs) ? rawArgs : [];
  const allowedFlags = new Set(['--json', '--md', '--check-drift', '-h', '--help']);
  for (const a of args) {
    if (!allowedFlags.has(a)) {
      console.error(`Unknown argument: ${a}`);
      console.error('Usage: harness inventory [--json|--md|--check-drift]');
      return 1;
    }
  }
  if (args.includes('-h') || args.includes('--help')) {
    console.log('Usage: harness inventory [--json|--md|--check-drift]');
    return 0;
  }

  const inv = collectInventory(rootDir);
  const checkDrift = args.includes('--check-drift');
  const asJson = args.includes('--json');
  const asMd = args.includes('--md');

  if (checkDrift) {
    const drift = checkReadmeDrift(rootDir, inv);
    const manifestAudit = auditAbsorbManifest(rootDir);
    const allErrors = [...drift.drifts, ...(manifestAudit.ok ? [] : manifestAudit.errors)];
    if (asJson) {
      console.log(JSON.stringify({ ok: allErrors.length === 0, drifts: drift.drifts, manifestOk: manifestAudit.ok, summary: inv.totals }, null, 2));
    } else if (allErrors.length === 0) {
      console.log(`[PASS] Zero metric drift: ${inv.totals.commands} /harness:* (${inv.totals.workflows} workflows + ${inv.totals.domains} domains, ${inv.totals.domainFiles} domain files), ${inv.totals.coreSkills} core skills, ${inv.totals.agents} agents, ${inv.totals.mcpTools} MCP tools, ${inv.totals.keepRepos} KEEP repos verified live.`);
    } else {
      console.error(`[FAIL] Metric drift detected (${allErrors.length} issues):`);
      for (const d of allErrors) console.error(`  - ${d}`);
    }
    return allErrors.length === 0 ? 0 : 1;
  }

  if (asJson) {
    console.log(JSON.stringify(inv, null, 2));
    return 0;
  }
  if (asMd) {
    console.log(formatInventoryMarkdown(inv));
    return 0;
  }

  console.log(formatInventoryMarkdown(inv));
  return 0;
}

if (require.main === module) {
  process.exit(runInventoryCli(process.argv.slice(2)));
}

module.exports = {
  collectInventory,
  checkReadmeDrift,
  formatInventoryMarkdown,
  runInventoryCli,
};
