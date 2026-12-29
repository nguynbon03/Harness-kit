'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ROOT, getEnabledPacks } = require('./pack-manager.cjs');
const { verifyKit } = require('./verify-kit.cjs');
const { verifySkillLinks } = require('./verify-refs.cjs');
const { checkAllClis } = require('./check-clis.cjs');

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
    const missing = requiredEvents.filter((ev) => {
      const list = cfg.hooks[ev];
      return !Array.isArray(list) || !JSON.stringify(list).includes(bridgePath);
    });
    if (missing.length > 0) {
      return { ok: false, detail: `missing hook events: ${missing.join(', ')}` };
    }
    return { ok: true, detail: `${requiredEvents.length} events wired cleanly` };
  } catch (e) {
    return { ok: false, detail: `invalid JSON (${e.message})` };
  }
}

function countValidEntries(dir) {
  if (!fs.existsSync(dir)) return { total: 0, broken: 0 };
  let total = 0;
  let broken = 0;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    total++;
    if (!fs.existsSync(path.join(dir, name))) broken++;
  }
  return { total, broken };
}

function runDoctor(opts = {}) {
  const home = opts.home || os.homedir();
  const root = opts.root || ROOT;
  const bridgePath = path.join(root, 'hooks', 'bridge.cjs');
  const checks = [];

  const kitCheck = verifyKit(root);
  checks.push({
    name: 'Kit Integrity (frontmatter, <=80L, packs, bidi)',
    ok: kitCheck.ok,
    detail: kitCheck.ok
      ? `${kitCheck.skillCount} skills/workflows, ${kitCheck.agentCount} agents`
      : kitCheck.errors.join('; '),
  });

  const linkCheck = verifySkillLinks(root);
  checks.push({
    name: 'SKILL.md Reference Links',
    ok: linkCheck.ok,
    detail: linkCheck.ok
      ? `${linkCheck.checkedFiles} SKILL.md entrypoints, 0 broken links`
      : linkCheck.broken.slice(0, 5).join('; '),
  });

  // Antigravity
  const agyPlugin = checkSymlinkTarget(path.join(home, '.gemini', 'config', 'plugins', 'HarnessKit'), root);
  const oldMyKitExists = fs.existsSync(path.join(home, '.gemini', 'config', 'plugins', 'MyKit'));
  checks.push({
    name: 'Antigravity Plugin',
    ok: agyPlugin.ok && !oldMyKitExists,
    detail: oldMyKitExists ? 'old MyKit plugin still active (conflict)' : agyPlugin.detail,
  });

  const agySkills = countValidEntries(path.join(home, '.gemini', 'config', 'skills'));
  checks.push({
    name: 'Antigravity `/` Menu Hygiene',
    ok: agySkills.total >= 10 && agySkills.broken === 0,
    detail: `${agySkills.total} entries (${agySkills.broken} broken) in ~/.gemini/config/skills`,
  });

  // Shared ~/.agents/skills
  const shared = countValidEntries(path.join(home, '.agents', 'skills'));
  const packs = getEnabledPacks({ home, stateDir: opts.stateDir });
  checks.push({
    name: 'Shared ~/.agents/skills (Layer-1 Budget)',
    ok: shared.total >= 14 && shared.broken === 0,
    detail: `${shared.total} entries (${shared.broken} broken, active packs: ${packs.join(', ') || 'none'})`,
  });

  // Claude Code
  const claudeRule = checkSymlinkTarget(path.join(home, '.claude', 'CLAUDE.md'), 'CORE.md');
  const claudeAgentsPath = path.join(home, '.claude', 'agents');
  let claudeAgentsOk = false;
  let claudeAgentsDetail = 'missing';
  try {
    const st = fs.lstatSync(claudeAgentsPath);
    if (st.isSymbolicLink()) {
      claudeAgentsDetail = `BUG: symlink -> ${fs.readlinkSync(claudeAgentsPath)}`;
    } else if (st.isDirectory()) {
      const files = fs.readdirSync(claudeAgentsPath).filter((x) => x.endsWith('.md'));
      const managed = files.filter((f) =>
        fs.readFileSync(path.join(claudeAgentsPath, f), 'utf8').includes('managed_by: harness-kit')
      ).length;
      claudeAgentsOk = managed >= 6;
      claudeAgentsDetail = `${managed}/${files.length} managed native Claude agents`;
    }
  } catch {}
  checks.push({
    name: 'Claude Code Rules & Native Agents',
    ok: claudeRule.ok && claudeAgentsOk,
    detail: `CLAUDE.md: ${claudeRule.ok ? 'ok' : claudeRule.detail} | agents: ${claudeAgentsDetail}`,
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
  let codexManaged = 0;
  if (fs.existsSync(codexAgentsDir)) {
    for (const f of fs.readdirSync(codexAgentsDir).filter((x) => x.endsWith('.toml'))) {
      if (fs.readFileSync(path.join(codexAgentsDir, f), 'utf8').includes('# harness-kit-managed: true')) {
        codexManaged++;
      }
    }
  }
  const codexHooks = checkHooksJson(
    path.join(home, '.codex', 'hooks.json'),
    ['SessionStart', 'PreToolUse', 'PostToolUse', 'Stop'],
    bridgePath
  );
  const codexTomlPath = path.join(home, '.codex', 'config.toml');
  const codexHooksEnabled = !fs.existsSync(codexTomlPath) || /hooks\s*=\s*true/.test(fs.readFileSync(codexTomlPath, 'utf8'));
  checks.push({
    name: 'Codex CLI Parity',
    ok: codexRule.ok && codexManaged >= 6 && codexHooks.ok && codexHooksEnabled,
    detail: `AGENTS.md: ${codexRule.ok ? 'ok' : 'bad'} | managed agents: ${codexManaged} .toml | hooks: ${codexHooks.detail} | config.toml hooks: ${codexHooksEnabled ? 'on' : 'OFF'}`,
  });

  // Orca (checked if present on host)
  const orcaBase = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Application Support', 'orca', 'antigravity-chat')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'orca', 'antigravity-chat');
  if (fs.existsSync(orcaBase)) {
    const orcaRule = checkSymlinkTarget(path.join(orcaBase, 'CLAUDE.md'), 'CORE.md');
    checks.push({
      name: 'Orca Mirror Parity',
      ok: orcaRule.ok,
      detail: orcaRule.ok ? 'CLAUDE.md synced to CORE.md' : orcaRule.detail,
    });
  }

  // CLI binary
  const binCheck = checkSymlinkTarget(path.join(home, '.local', 'bin', 'harness'), 'bin/harness');
  checks.push({
    name: 'Global CLI (`harness`)',
    ok: binCheck.ok,
    detail: binCheck.detail,
  });

  // External Power-Tool CLIs (only enforced when checking real host HOME)
  if (!opts.home) {
    const cliCheck = checkAllClis();
    checks.push({
      name: 'External Power-Tool CLIs (15 binaries)',
      ok: cliCheck.ok,
      detail: cliCheck.ok
        ? `${cliCheck.found.length}/${cliCheck.total} installed (graphify, context-mode, rtk, cognee, agent-reach, scrapling, browser-use...)`
        : `missing: ${cliCheck.missing.join(', ')}`,
    });
  }

  const allOk = checks.every((c) => c.ok);
  return { ok: allOk, checks };
}

module.exports = { runDoctor };
