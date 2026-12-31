'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ROOT, resolveStateDir, getEnabledDomains, getModes } = require('./pack-manager.cjs');
const { verifyKit } = require('./verify-kit.cjs');
const { verifySkillLinks, verifyDeepReferences } = require('./verify-refs.cjs');
const { auditAbsorbManifest } = require('./absorb-audit.cjs');
const { collectInventory, checkReadmeDrift } = require('./inventory.cjs');
const { auditActivationGraph } = require('./activation-graph.cjs');
const { auditAllAgents } = require('./agent-parity.cjs');
const { checkAllClis, checkScanners } = require('./check-clis.cjs');
const { resolveMemoryDir, recallMemory } = require('./memory-engine.cjs');
const { loadVaultIndex } = require('./lesson-vault.cjs');
const { auditCoreMcps, hasCodexFeaturesHooksEnabled } = require('./mcp-sync.cjs');

const LEGACY_UNPREFIXED_NAMES = new Set([
  'init', 'research', 'grill', 'spec', 'plan', 'build', 'fix', 'review', 'ship', 'retro', 'absorb',
]);

function checkSymlinkTarget(linkPath, expectedSubstr) {
  try {
    const st = fs.lstatSync(linkPath);
    if (!st.isSymbolicLink()) return { ok: false, detail: 'not a symlink' };
    const target = fs.readlinkSync(linkPath);
    if (!fs.existsSync(linkPath)) return { ok: false, detail: `broken symlink -> ${target}` };
    if (expectedSubstr && !target.replace(/\\/g, '/').includes(expectedSubstr.replace(/\\/g, '/'))) {
      return { ok: false, detail: `points to ${target}` };
    }
    return { ok: true, detail: target };
  } catch {
    return { ok: false, detail: 'missing' };
  }
}

function extractNodeBinFromCommand(cmd) {
  if (typeof cmd !== 'string') return null;
  const trimmed = cmd.trim();
  const single = trimmed.match(/^'((?:[^']|'\\'')*)'/);
  if (single) return single[1].replace(/'\\''/g, "'");
  const dbl = trimmed.match(/^"((?:[^"\\]|\\.)*)"/);
  if (dbl) return dbl[1].replace(/\\(.)/g, '$1');
  return trimmed.split(/\s+/)[0] || null;
}

function isExecutableBinary(bin) {
  if (!bin) return false;
  const checkFile = (p) => {
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) return false;
      if (process.platform !== 'win32') fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (path.isAbsolute(bin)) return checkFile(bin);
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return dirs.some((d) => checkFile(path.join(d, bin)));
}

function checkHooksJson(jsonPath, requiredEvents, bridgePath) {
  try {
    const cfg = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    if (!cfg || typeof cfg !== 'object' || !cfg.hooks) return { ok: false, detail: 'missing hooks object' };
    const raw = JSON.stringify(cfg.hooks);
    if (raw.includes('mykit-claude-bridge') || raw.includes('mykit-codex-bridge')) {
      return { ok: false, detail: 'legacy MyKit bridge hook still present' };
    }
    if (raw.includes('/Cellar/node/')) {
      return { ok: false, detail: 'fragile versioned Homebrew Cellar node path detected' };
    }
    const missing = [];
    for (const ev of requiredEvents) {
      const list = cfg.hooks[ev];
      if (!Array.isArray(list) || !JSON.stringify(list).includes(bridgePath)) {
        missing.push(ev);
        continue;
      }
      for (const entry of list) {
        for (const h of (entry.hooks || [])) {
          if (h && typeof h.command === 'string' && h.command.includes(bridgePath)) {
            const bin = extractNodeBinFromCommand(h.command);
            if (!isExecutableBinary(bin)) {
              return { ok: false, detail: `hook ${ev} references missing or non-executable node binary: ${bin}` };
            }
          }
        }
      }
    }
    if (missing.length > 0) {
      return { ok: false, detail: `missing hook events: ${missing.join(', ')}` };
    }
    return { ok: true, detail: `${requiredEvents.length} events wired cleanly` };
  } catch (e) {
    return { ok: false, detail: `invalid JSON (${e.message})` };
  }
}

function checkAntigravityPluginHooks(hooksJsonPath, rootDir) {
  if (!fs.existsSync(hooksJsonPath)) {
    return { ok: false, detail: `missing ${hooksJsonPath}` };
  }
  try {
    const cfg = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      return { ok: false, detail: 'hooks.json must be a JSON object' };
    }
    const required = [
      { event: 'SessionStart', grouped: false, mode: 'session-start' },
      { event: 'PreInvocation', grouped: false, mode: 'pre-invocation' },
      { event: 'PreToolUse', grouped: true, mode: 'pre-tool' },
      { event: 'PostToolUse', grouped: true, mode: 'post-tool' },
      { event: 'Stop', grouped: false, mode: 'stop' },
    ];
    const found = new Set();
    const errors = [];

    for (const [hookName, spec] of Object.entries(cfg)) {
      if (!spec || typeof spec !== 'object' || spec.enabled === false) continue;
      for (const req of required) {
        const list = spec[req.event];
        if (!Array.isArray(list) || list.length === 0) continue;
        found.add(req.event);
        if (req.grouped) {
          for (const g of list) {
            if (!g || typeof g.matcher !== 'string' || !g.matcher.trim()) {
              errors.push(`${hookName}.${req.event} missing non-empty matcher`);
            } else if (req.event === 'PreToolUse' && g.matcher.trim() !== '*') {
              errors.push(`${hookName}.PreToolUse matcher must be "*"`);
            }
          }
        }
        const handlers = req.grouped
          ? list.flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : []))
          : list;
        if (handlers.length === 0) {
          errors.push(`${hookName}.${req.event} has no handlers`);
          continue;
        }
        const expectedBridge = path.resolve(rootDir, 'hooks', 'bridge.cjs');
        for (const h of handlers) {
          if (!h || typeof h.command !== 'string') {
            errors.push(`${hookName}.${req.event} missing command`);
            continue;
          }
          if (/[;&|`]|\$\(/.test(h.command)) {
            errors.push(`${hookName}.${req.event} forbidden shell chaining`);
          }
          const bin = extractNodeBinFromCommand(h.command);
          if (!isExecutableBinary(bin)) {
            errors.push(`${hookName}.${req.event} non-executable bin "${bin}"`);
          }
          const scriptMatch = h.command.match(/(?:"([^"]+\.cjs)"|'([^']+\.cjs)'|(\.\/[^\s"']+\.cjs))/);
          if (!scriptMatch) {
            errors.push(`${hookName}.${req.event} missing .cjs target`);
          } else {
            const relScript = scriptMatch[1] || scriptMatch[2] || scriptMatch[3];
            const absScript = path.resolve(rootDir, relScript);
            if (!fs.existsSync(absScript)) {
              errors.push(`${hookName}.${req.event} missing target ${relScript}`);
            } else if (absScript !== expectedBridge) {
              errors.push(`${hookName}.${req.event} must target hooks/bridge.cjs`);
            }
          }
          if (!h.command.endsWith(`antigravity ${req.mode}`)) {
            errors.push(`${hookName}.${req.event} must route via bridge.cjs antigravity ${req.mode}`);
          }
        }
      }
    }

    const missing = required.filter((r) => !found.has(r.event)).map((r) => r.event);
    if (missing.length > 0) errors.push(`missing events: ${missing.join(', ')}`);
    return {
      ok: errors.length === 0,
      detail: errors.length === 0
        ? `${required.length} events routed via bridge.cjs antigravity`
        : errors.slice(0, 3).join('; '),
    };
  } catch (e) {
    return { ok: false, detail: `invalid hooks.json (${e.message})` };
  }
}

function countValidEntries(dir) {
  if (!fs.existsSync(dir)) return { total: 0, broken: 0, legacyStale: [] };
  let total = 0;
  let broken = 0;
  const legacyStale = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name.startsWith('.')) {
      // Ignore regular dotfiles (.DS_Store, .gitignore) but still catch dangling dot-symlinks (e.g. broken .venv)
      try {
        if (fs.lstatSync(full).isSymbolicLink() && !fs.existsSync(full)) {
          broken++;
        }
      } catch {}
      continue;
    }
    total++;
    if (!fs.existsSync(full)) broken++;
    if (LEGACY_UNPREFIXED_NAMES.has(name) || name.startsWith('pack-')) {
      try {
        if (fs.lstatSync(full).isSymbolicLink()) {
          const t = fs.readlinkSync(full);
          if (t.includes('harness-kit') || t.includes('MyKit')) legacyStale.push(name);
        }
      } catch {}
    }
  }
  return { total, broken, legacyStale };
}

function countLegacyBackups(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter((f) => f.includes('.bak-harness-')).length;
}

function runDoctor(opts = {}) {
  const home = opts.home || os.homedir();
  const root = opts.root || ROOT;
  const bridgePath = path.join(root, 'hooks', 'bridge.cjs');
  const checks = [];

  const kitCheck = verifyKit(root, { skipAbsorbAudit: true });
  checks.push({
    name: 'Kit Integrity (frontmatter, /harness:*, <=80L, <=200c, 0 stale prefix)',
    ok: kitCheck.ok,
    detail: kitCheck.ok
      ? `${kitCheck.skillCount} skills/workflows, ${kitCheck.agentCount} agents, Layer-1=${kitCheck.layer1Chars}c`
      : kitCheck.errors.join('; '),
  });

  const linkCheck = verifySkillLinks(root);
  const deepCheck = verifyDeepReferences(root);
  checks.push({
    name: 'Full-Repo Markdown Link Audit (Zero GitHub 404s)',
    ok: linkCheck.ok && deepCheck.ok,
    detail: (linkCheck.ok && deepCheck.ok)
      ? `ALL ${deepCheck.checkedTotalMd} repo .md files (${linkCheck.checkedFiles} SKILL.md): 0 broken links, 0 hardcoded ~/.claude/skills paths`
      : [...linkCheck.broken, ...deepCheck.broken].slice(0, 5).join('; '),
  });

  const absorbCheck = auditAbsorbManifest(root);
  checks.push({
    name: 'Verbatim Absorption Completeness (ABSORB_MANIFEST.json)',
    ok: absorbCheck.ok,
    detail: absorbCheck.ok
      ? `${absorbCheck.repoCount}/${absorbCheck.matrixKeepCount} KEEP repos tracked, ${absorbCheck.checkedFiles} required verbatim files verified (0 missing, 0 truncated, 0 stubs)`
      : `${absorbCheck.errors.slice(0, 4).join('; ')}${absorbCheck.errors.length > 4 ? ` (+${absorbCheck.errors.length - 4} more)` : ''}`,
  });

  // Unified ~/.harness-kit/gstack runtime & Auto-Memory Engine
  const stateOpts = { home: opts.home, stateDir: opts.stateDir };
  const stateDir = resolveStateDir(stateOpts);
  const gstackDir = path.join(stateDir, 'gstack');
  const gstackLink = checkSymlinkTarget(gstackDir, path.join(root, 'vendor', 'gstack'));
  const gstackBinDir = path.join(gstackDir, 'bin');
  const gstackBinCount = fs.existsSync(gstackBinDir) ? fs.readdirSync(gstackBinDir).filter((x) => !x.startsWith('.')).length : 0;
  const gstackSampleOk = fs.existsSync(path.join(gstackDir, 'office-hours', 'sections', 'preflight.md')) &&
    isExecutableBinary(path.join(gstackBinDir, 'gstack-learnings-search'));
  const memDir = resolveMemoryDir(stateOpts);
  const memLessonsOk = fs.existsSync(path.join(memDir, 'lessons.jsonl')) && fs.existsSync(path.join(memDir, 'MEMORY.md'));
  const memStats = memLessonsOk ? recallMemory('', { ...stateOpts, cwd: root, skipVault: true }) : null;
  checks.push({
    name: 'Auto-Memory Engine & Unified Gstack Runtime',
    ok: gstackLink.ok && gstackSampleOk && memLessonsOk,
    detail: (gstackLink.ok && gstackSampleOk && memLessonsOk)
      ? `gstack sections+${gstackBinCount} bins: ok | auto-memory: ${memStats.totalLessons ?? memStats.lessons.length} lessons, ${memStats.totalExperiences ?? memStats.experiences.length} experiences`
      : `gstack=${gstackLink.ok && gstackSampleOk} memory=${memLessonsOk}`,
  });

  // Lesson Everyday YouTube Vault (when connected on host)
  if (!opts.home) {
    const vaultIdx = loadVaultIndex(stateOpts);
    checks.push({
      name: 'Lesson Everyday Vault (YouTube Knowledge Base)',
      ok: Boolean(vaultIdx && vaultIdx.count > 0),
      detail: vaultIdx
        ? `${vaultIdx.count} canon lessons (${vaultIdx.youtubeCount} YouTube · ${vaultIdx.githubCount} GitHub) + ${vaultIdx.instincts.length} instincts + ${vaultIdx.experiencesCount} exp @ ${vaultIdx.vaultDir}`
        : 'not connected (run `harness vault connect <path>`)',
    });
  }

  // Antigravity Plugin + Plugin Hooks (`hooks.json`)
  const agyPlugin = checkSymlinkTarget(path.join(home, '.gemini', 'config', 'plugins', 'HarnessKit'), root);
  const oldMyKitExists = fs.existsSync(path.join(home, '.gemini', 'config', 'plugins', 'MyKit'));
  checks.push({
    name: 'Antigravity Plugin',
    ok: agyPlugin.ok && !oldMyKitExists,
    detail: oldMyKitExists ? 'old MyKit plugin still active (conflict)' : agyPlugin.detail,
  });

  const agyHooks = checkAntigravityPluginHooks(path.join(root, 'hooks.json'), root);
  checks.push({
    name: 'Antigravity Plugin Hooks (`hooks.json`)',
    ok: agyHooks.ok,
    detail: agyHooks.detail,
  });

  const agySkills = countValidEntries(path.join(home, '.gemini', 'config', 'skills'));
  const enabledDomains = getEnabledDomains({ home: opts.home, root, stateDir: opts.stateDir });
  const liveInv = collectInventory(root);
  const expectedWorkflows = liveInv.totals.workflows || 11;
  const expectedCoreSkills = liveInv.totals.coreSkills || 14;
  const expectedAgents = liveInv.totals.agents || 14;
  checks.push({
    name: 'Antigravity `/harness:*` Menu Hygiene',
    ok: agySkills.total >= (expectedWorkflows + enabledDomains.length) && agySkills.broken === 0 && agySkills.legacyStale.length === 0,
    detail: `${agySkills.total} entries (${agySkills.broken} broken, ${agySkills.legacyStale.length} stale, ${enabledDomains.length} active domains: ${enabledDomains.join(', ')})`,
  });

  // Shared ~/.agents/skills (Layer-1 Core Budget)
  const shared = countValidEntries(path.join(home, '.agents', 'skills'));
  checks.push({
    name: 'Shared ~/.agents/skills (Layer-1 Core Budget)',
    ok: shared.total >= expectedCoreSkills && shared.broken === 0 && shared.legacyStale.length === 0,
    detail: `${shared.total} entries (${shared.broken} broken, ${shared.legacyStale.length} stale)`,
  });

  // Claude Code (rules, native agents, /harness:* commands, hooks, clean backups)
  const claudeRule = checkSymlinkTarget(path.join(home, '.claude', 'CLAUDE.md'), 'CORE.md');
  const claudeAgentsPath = path.join(home, '.claude', 'agents');
  let claudeAgentsOk = false;
  let claudeAgentsDetail = 'missing';
  const claudeBakTrash = countLegacyBackups(claudeAgentsPath);
  try {
    const st = fs.lstatSync(claudeAgentsPath);
    if (st.isSymbolicLink()) {
      claudeAgentsDetail = `BUG: symlink -> ${fs.readlinkSync(claudeAgentsPath)}`;
    } else if (st.isDirectory()) {
      const files = fs.readdirSync(claudeAgentsPath).filter((x) => x.endsWith('.md'));
      const managed = files.filter((f) =>
        fs.readFileSync(path.join(claudeAgentsPath, f), 'utf8').includes('managed_by: harness-kit')
      ).length;
      claudeAgentsOk = managed >= expectedAgents && claudeBakTrash === 0;
      claudeAgentsDetail = `${managed}/${files.length} managed native agents${claudeBakTrash ? ` (${claudeBakTrash} legacy .bak trash!)` : ''}`;
    }
  } catch {}
  const claudeCmdDir = path.join(home, '.claude', 'commands', 'harness');
  const claudeCmdCount = fs.existsSync(claudeCmdDir)
    ? fs.readdirSync(claudeCmdDir).filter((x) => x.endsWith('.md')).length
    : 0;
  checks.push({
    name: 'Claude Code Rules, `/harness:*` Commands & Native Agents',
    ok: claudeRule.ok && claudeAgentsOk && claudeCmdCount >= (expectedWorkflows + enabledDomains.length),
    detail: `CLAUDE.md: ${claudeRule.ok ? 'ok' : claudeRule.detail} | /harness:*: ${claudeCmdCount} cmds | agents: ${claudeAgentsDetail}`,
  });

  const claudeHooks = checkHooksJson(
    path.join(home, '.claude', 'settings.json'),
    ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PreCompact', 'Stop'],
    bridgePath
  );
  checks.push({
    name: 'Claude Code Hooks',
    ok: claudeHooks.ok,
    detail: claudeHooks.detail,
  });

  // Codex CLI
  const codexRule = checkSymlinkTarget(path.join(home, '.codex', 'AGENTS.md'), 'CORE.md');
  const codexAgentsDir = path.join(home, '.codex', 'agents');
  const codexBakTrash = countLegacyBackups(codexAgentsDir);
  let codexManaged = 0;
  if (fs.existsSync(codexAgentsDir)) {
    for (const f of fs.readdirSync(codexAgentsDir).filter((x) => x.endsWith('.toml'))) {
      if (fs.readFileSync(path.join(codexAgentsDir, f), 'utf8').includes('# harness-kit-managed: true')) {
        codexManaged++;
      }
    }
  }
  const codexSkillsDir = path.join(home, '.codex', 'skills');
  const codexSkillsHealth = countValidEntries(codexSkillsDir);
  const codexHarnessSkills = fs.existsSync(codexSkillsDir)
    ? fs.readdirSync(codexSkillsDir).filter((x) => x.startsWith('harness-')).length
    : 0;
  const codexHooks = checkHooksJson(
    path.join(home, '.codex', 'hooks.json'),
    ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'],
    bridgePath
  );
  const codexTomlPath = path.join(home, '.codex', 'config.toml');
  const codexHooksEnabled = !fs.existsSync(codexTomlPath) || hasCodexFeaturesHooksEnabled(fs.readFileSync(codexTomlPath, 'utf8'));
  checks.push({
    name: 'Codex CLI Parity (`$harness-*` skills & `.toml` agents)',
    ok: codexRule.ok && codexManaged >= expectedAgents && codexBakTrash === 0 && codexSkillsHealth.broken === 0 && codexHarnessSkills >= (expectedWorkflows + enabledDomains.length) && codexHooks.ok && codexHooksEnabled,
    detail: `AGENTS.md: ${codexRule.ok ? 'ok' : 'bad'} | skills: ${codexHarnessSkills} harness-* (${codexSkillsHealth.broken} broken) | agents: ${codexManaged} .toml${codexBakTrash ? ` (${codexBakTrash} .bak trash!)` : ''} | hooks: ${codexHooks.detail} | config.toml: ${codexHooksEnabled ? 'on' : 'OFF'}`,
  });

  // Orca (root + config/ mirror)
  const orcaBase = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Application Support', 'orca', 'antigravity-chat')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'orca', 'antigravity-chat');
  if (fs.existsSync(orcaBase)) {
    const orcaRule = checkSymlinkTarget(path.join(orcaBase, 'CLAUDE.md'), 'CORE.md');
    const orcaCfgDir = path.join(orcaBase, 'config');
    let cfgOk = true;
    let cfgDetail = '';
    if (fs.existsSync(orcaCfgDir)) {
      for (const rf of ['CLAUDE.md', 'GEMINI.md']) {
        const p = path.join(orcaCfgDir, rf);
        if (fs.existsSync(p)) {
          const chk = checkSymlinkTarget(p, 'CORE.md');
          if (!chk.ok) {
            cfgOk = false;
            cfgDetail += ` config/${rf}: ${chk.detail}`;
          }
        }
      }
    }
    checks.push({
      name: 'Orca Mirror Parity',
      ok: orcaRule.ok && cfgOk,
      detail: (orcaRule.ok && cfgOk) ? 'CLAUDE.md & config/{CLAUDE,GEMINI}.md synced to CORE.md' : `${orcaRule.detail}${cfgDetail}`,
    });
  }

  const mcpAudit = auditCoreMcps({ home: opts.home });
  checks.push({
    name: `Core MCP Auto-Wiring (${(mcpAudit.required || ['harness', 'graphify', 'serena', 'gitnexus', 'context-mode']).join(', ')})`,
    ok: mcpAudit.ok,
    detail: mcpAudit.detail,
  });

  const activeModes = getModes(stateOpts);
  const cogneeCandidates = opts.home
    ? [path.join(home, '.local', 'bin', 'cognee-mac')]
    : [path.join(home, '.local', 'bin', 'cognee-mac'), '/opt/homebrew/bin/cognee-mac', '/usr/local/bin/cognee-mac'];
  const hasCogneeMac = cogneeCandidates.some((p) => isExecutableBinary(p));
  checks.push({
    name: 'Always-On Accelerators & Modes (RTK, Ponytail, Caveman, Cognee-Mac)',
    ok: true,
    detail: `rtkAuto=${activeModes.rtkAuto ? 'ON' : 'OFF'} | ponytail=${activeModes.ponytail} | caveman=${activeModes.caveman} | cognee-mac=${hasCogneeMac ? (activeModes.cogneeSync ? 'READY' : 'STANDBY') : 'optional/not-installed'}`,
  });

  // CLI binary
  const binCheck = checkSymlinkTarget(path.join(home, '.local', 'bin', 'harness'), 'bin/harness');
  checks.push({
    name: 'Global CLI (`harness`)',
    ok: binCheck.ok,
    detail: binCheck.detail,
  });

  if (!opts.home) {
    const cliCheck = checkAllClis();
    checks.push({
      name: `External Power-Tool CLIs (${cliCheck.total} binaries)`,
      ok: cliCheck.ok,
      detail: cliCheck.ok
        ? `${cliCheck.found.length}/${cliCheck.total} installed`
        : `missing: ${cliCheck.missing.join(', ')}`,
    });

    const scanCheck = checkScanners();
    const optLabel = scanCheck.optional.length ? ` (+ optional: ${scanCheck.optional.map((o) => o.bin).join(', ')})` : '';
    checks.push({
      name: 'Deterministic Static Scanners (gitleaks, ast-grep, osv-scanner)',
      ok: scanCheck.ok,
      detail: scanCheck.ok
        ? `${scanCheck.found.length}/${scanCheck.total} installed${optLabel}`
        : `missing: ${scanCheck.missing.join(', ')} (brew install ${scanCheck.missing.join(' ')})`,
    });
  }

  const actAudit = auditActivationGraph(root);
  checks.push({
    name: 'Active 7-Layer Execution Graph (Zero-Orphan KEEP Repos & Domain Gates)',
    ok: actAudit.ok,
    detail: actAudit.ok
      ? `${actAudit.totals.activeRuntime} ACTIVE_RUNTIME + ${actAudit.totals.activePlaybook} ACTIVE_PLAYBOOK = ${actAudit.totals.keepRepos}/${actAudit.totals.keepRepos} KEEP repos (0 orphans), ${actAudit.totals.domainGates} gates, ${actAudit.totals.allowlistedScripts} scripts, ${actAudit.totals.agents} agents`
      : actAudit.errors.slice(0, 4).join('; '),
  });

  const agentAudit = auditAllAgents(root, { home });
  checks.push({
    name: '15-Agent Role Readiness, Sandbox & Cross-Harness MCP Parity',
    ok: agentAudit.ok,
    detail: agentAudit.ok
      ? `${agentAudit.total}/15 agents verified (${agentAudit.executionCount} execution · ${agentAudit.readOnlyCount} read-only), 100% live-routable, Claude MCP + Codex sandbox parity ok`
      : agentAudit.errors.slice(0, 4).join('; '),
  });

  const expectedDoctorChecks = !opts.home ? checks.length + 1 : undefined;
  const invCheck = checkReadmeDrift(root, liveInv, { expectedDoctorChecks });
  checks.push({
    name: 'Live Inventory & Zero-Drift Metrics (README.md vs Disk)',
    ok: invCheck.ok,
    detail: invCheck.ok
      ? `${invCheck.summary.workflows} workflows, ${invCheck.summary.domains} domains (${invCheck.summary.domainFiles} files), ${invCheck.summary.coreSkills} core skills, ${invCheck.summary.agents} agents, ${invCheck.summary.mcpTools} MCP tools, ${invCheck.summary.keepRepos} KEEP repos: 0 drift`
      : invCheck.drifts.slice(0, 4).join('; '),
  });

  const allOk = checks.every((c) => c.ok);
  return { ok: allOk, checks };
}

module.exports = {
  runDoctor,
  extractNodeBinFromCommand,
  isExecutableBinary,
  checkAntigravityPluginHooks,
  countValidEntries,
};
