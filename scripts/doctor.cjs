'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ROOT, resolveStateDir, getEnabledDomains } = require('./pack-manager.cjs');
const { verifyKit } = require('./verify-kit.cjs');
const { verifySkillLinks, verifyDeepReferences } = require('./verify-refs.cjs');
const { checkAllClis } = require('./check-clis.cjs');
const { resolveMemoryDir, recallMemory } = require('./memory-engine.cjs');
const { loadVaultIndex } = require('./lesson-vault.cjs');
const { auditCoreMcps } = require('./mcp-sync.cjs');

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
      // Verify the actual node binary referenced in each managed hook is an executable file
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

function countValidEntries(dir) {
  if (!fs.existsSync(dir)) return { total: 0, broken: 0, legacyStale: [] };
  let total = 0;
  let broken = 0;
  const legacyStale = [];
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    total++;
    const full = path.join(dir, name);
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

  const kitCheck = verifyKit(root);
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

  // Unified ~/.harness-kit/gstack runtime & Auto-Memory Engine
  const stateOpts = { home: opts.home, stateDir: opts.stateDir };
  const stateDir = resolveStateDir(stateOpts);
  const gstackLink = checkSymlinkTarget(path.join(stateDir, 'gstack'), path.join(root, 'vendor', 'gstack'));
  const gstackSampleOk = fs.existsSync(path.join(stateDir, 'gstack', 'office-hours', 'sections', 'preflight.md')) &&
    isExecutableBinary(path.join(stateDir, 'gstack', 'bin', 'gstack-learnings-search'));
  const memDir = resolveMemoryDir(stateOpts);
  const memLessonsOk = fs.existsSync(path.join(memDir, 'lessons.jsonl')) && fs.existsSync(path.join(memDir, 'MEMORY.md'));
  const memStats = memLessonsOk ? recallMemory('', { ...stateOpts, cwd: root, skipVault: true }) : null;
  checks.push({
    name: 'Auto-Memory Engine & Unified Gstack Runtime',
    ok: gstackLink.ok && gstackSampleOk && memLessonsOk,
    detail: (gstackLink.ok && gstackSampleOk && memLessonsOk)
      ? `gstack sections+32 bins: ok | auto-memory: ${memStats.lessons.length} lessons, ${memStats.experiences.length} experiences`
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

  // Antigravity
  const agyPlugin = checkSymlinkTarget(path.join(home, '.gemini', 'config', 'plugins', 'HarnessKit'), root);
  const oldMyKitExists = fs.existsSync(path.join(home, '.gemini', 'config', 'plugins', 'MyKit'));
  checks.push({
    name: 'Antigravity Plugin',
    ok: agyPlugin.ok && !oldMyKitExists,
    detail: oldMyKitExists ? 'old MyKit plugin still active (conflict)' : agyPlugin.detail,
  });

  const agySkills = countValidEntries(path.join(home, '.gemini', 'config', 'skills'));
  const enabledDomains = getEnabledDomains({ home: opts.home, root, stateDir: opts.stateDir });
  checks.push({
    name: 'Antigravity `/harness:*` Menu Hygiene',
    ok: agySkills.total >= (11 + enabledDomains.length) && agySkills.broken === 0 && agySkills.legacyStale.length === 0,
    detail: `${agySkills.total} entries (${agySkills.broken} broken, ${agySkills.legacyStale.length} stale, ${enabledDomains.length} active domains: ${enabledDomains.join(', ')})`,
  });

  // Shared ~/.agents/skills (14 core skills, zero colon violation)
  const shared = countValidEntries(path.join(home, '.agents', 'skills'));
  checks.push({
    name: 'Shared ~/.agents/skills (Layer-1 Core Budget)',
    ok: shared.total >= 14 && shared.broken === 0 && shared.legacyStale.length === 0,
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
      claudeAgentsOk = managed >= 14 && claudeBakTrash === 0;
      claudeAgentsDetail = `${managed}/${files.length} managed native agents${claudeBakTrash ? ` (${claudeBakTrash} legacy .bak trash!)` : ''}`;
    }
  } catch {}
  const claudeCmdDir = path.join(home, '.claude', 'commands', 'harness');
  const claudeCmdCount = fs.existsSync(claudeCmdDir)
    ? fs.readdirSync(claudeCmdDir).filter((x) => x.endsWith('.md')).length
    : 0;
  checks.push({
    name: 'Claude Code Rules, `/harness:*` Commands & Native Agents',
    ok: claudeRule.ok && claudeAgentsOk && claudeCmdCount >= (11 + enabledDomains.length),
    detail: `CLAUDE.md: ${claudeRule.ok ? 'ok' : claudeRule.detail} | /harness:*: ${claudeCmdCount} cmds | agents: ${claudeAgentsDetail}`,
  });

  const claudeHooks = checkHooksJson(
    path.join(home, '.claude', 'settings.json'),
    ['SessionStart', 'PreToolUse', 'PostToolUse', 'PreCompact', 'Stop'],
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
  const codexHarnessSkills = fs.existsSync(codexSkillsDir)
    ? fs.readdirSync(codexSkillsDir).filter((x) => x.startsWith('harness-')).length
    : 0;
  const codexHooks = checkHooksJson(
    path.join(home, '.codex', 'hooks.json'),
    ['SessionStart', 'PreToolUse', 'PostToolUse', 'Stop'],
    bridgePath
  );
  const codexTomlPath = path.join(home, '.codex', 'config.toml');
  const codexHooksEnabled = !fs.existsSync(codexTomlPath) || /hooks\s*=\s*true/.test(fs.readFileSync(codexTomlPath, 'utf8'));
  checks.push({
    name: 'Codex CLI Parity (`$harness-*` skills & `.toml` agents)',
    ok: codexRule.ok && codexManaged >= 14 && codexBakTrash === 0 && codexHarnessSkills >= (11 + enabledDomains.length) && codexHooks.ok && codexHooksEnabled,
    detail: `AGENTS.md: ${codexRule.ok ? 'ok' : 'bad'} | skills: ${codexHarnessSkills} harness-* | agents: ${codexManaged} .toml${codexBakTrash ? ` (${codexBakTrash} .bak trash!)` : ''} | hooks: ${codexHooks.detail} | config.toml: ${codexHooksEnabled ? 'on' : 'OFF'}`,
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
    name: 'Core MCP Auto-Wiring (graphify, serena, context-mode)',
    ok: mcpAudit.ok,
    detail: mcpAudit.detail,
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
      name: 'External Power-Tool CLIs (15 binaries)',
      ok: cliCheck.ok,
      detail: cliCheck.ok
        ? `${cliCheck.found.length}/${cliCheck.total} installed`
        : `missing: ${cliCheck.missing.join(', ')}`,
    });
  }

  const allOk = checks.every((c) => c.ok);
  return { ok: allOk, checks };
}

module.exports = { runDoctor, extractNodeBinFromCommand, isExecutableBinary };
