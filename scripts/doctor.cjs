'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ROOT, getEnabledPacks } = require('./pack-manager.cjs');
const { verifyKit } = require('./verify-kit.cjs');

function checkSymlinkTarget(linkPath, expectedSubstr) {
  try {
    const st = fs.lstatSync(linkPath);
    if (!st.isSymbolicLink()) return { ok: false, detail: 'not a symlink' };
    const target = fs.readlinkSync(linkPath);
    const exists = fs.existsSync(linkPath);
    if (!exists) return { ok: false, detail: `broken symlink -> ${target}` };
    if (expectedSubstr && !target.includes(expectedSubstr)) {
      return { ok: false, detail: `points to ${target}` };
    }
    return { ok: true, detail: target };
  } catch {
    return { ok: false, detail: 'missing' };
  }
}

function countEntries(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter((x) => !x.startsWith('.')).length;
}

function runDoctor(opts = {}) {
  const home = opts.home || os.homedir();
  const root = opts.root || ROOT;
  const checks = [];

  const kitCheck = verifyKit(root);
  checks.push({
    name: 'Kit Integrity (frontmatter, <=80L, bidi)',
    ok: kitCheck.ok,
    detail: kitCheck.ok
      ? `${kitCheck.skillCount} skills/workflows, ${kitCheck.agentCount} agents`
      : kitCheck.errors.join('; '),
  });

  // Antigravity
  const agyPlugin = checkSymlinkTarget(path.join(home, '.gemini', 'config', 'plugins', 'HarnessKit'), 'harness-kit');
  const oldMyKitExists = fs.existsSync(path.join(home, '.gemini', 'config', 'plugins', 'MyKit'));
  checks.push({
    name: 'Antigravity Plugin',
    ok: agyPlugin.ok && !oldMyKitExists,
    detail: oldMyKitExists ? 'old MyKit plugin still active (conflict)' : agyPlugin.detail,
  });

  const agySkillsCount = countEntries(path.join(home, '.gemini', 'config', 'skills'));
  checks.push({
    name: 'Antigravity `/` Menu Hygiene',
    ok: agySkillsCount >= 8 && agySkillsCount <= 15,
    detail: `${agySkillsCount} entries in ~/.gemini/config/skills`,
  });

  // Shared ~/.agents/skills (Layer-1 context load)
  const sharedCount = countEntries(path.join(home, '.agents', 'skills'));
  checks.push({
    name: 'Shared ~/.agents/skills (Layer-1 Budget)',
    ok: sharedCount >= 7 && sharedCount <= 20,
    detail: `${sharedCount} entries (active packs: ${getEnabledPacks().join(', ') || 'none'})`,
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
      const n = fs.readdirSync(claudeAgentsPath).filter((x) => x.endsWith('.md')).length;
      claudeAgentsOk = n >= 6;
      claudeAgentsDetail = `${n} native Claude agent .md files`;
    }
  } catch {}
  checks.push({
    name: 'Claude Code Rules & Native Agents',
    ok: claudeRule.ok && claudeAgentsOk,
    detail: `CLAUDE.md: ${claudeRule.ok ? 'ok' : claudeRule.detail} | agents: ${claudeAgentsDetail}`,
  });

  const claudeSettingsPath = path.join(home, '.claude', 'settings.json');
  let claudeHooksOk = false;
  try {
    const raw = fs.readFileSync(claudeSettingsPath, 'utf8');
    claudeHooksOk = raw.includes('harness-kit/hooks/bridge.cjs') && !raw.includes('mykit-claude-bridge');
  } catch {}
  checks.push({
    name: 'Claude Code Hooks',
    ok: claudeHooksOk,
    detail: claudeHooksOk ? '4 HarnessKit hooks wired cleanly' : 'missing or legacy hook conflict',
  });

  // Codex CLI
  const codexRule = checkSymlinkTarget(path.join(home, '.codex', 'AGENTS.md'), 'CORE.md');
  const codexAgentsCount = fs.existsSync(path.join(home, '.codex', 'agents'))
    ? fs.readdirSync(path.join(home, '.codex', 'agents')).filter((x) => x.endsWith('.toml')).length
    : 0;
  let codexHooksOk = false;
  try {
    const raw = fs.readFileSync(path.join(home, '.codex', 'hooks.json'), 'utf8');
    codexHooksOk = raw.includes('harness-kit/hooks/bridge.cjs') && !raw.includes('mykit-codex-bridge');
  } catch {}
  checks.push({
    name: 'Codex CLI Parity',
    ok: codexRule.ok && codexAgentsCount >= 6 && codexHooksOk,
    detail: `AGENTS.md: ${codexRule.ok ? 'ok' : 'bad'} | agents: ${codexAgentsCount} .toml | hooks: ${codexHooksOk ? 'ok' : 'bad'}`,
  });

  // CLI binary
  const binCheck = checkSymlinkTarget(path.join(home, '.local', 'bin', 'harness'), 'bin/harness');
  checks.push({
    name: 'Global CLI (`harness`)',
    ok: binCheck.ok,
    detail: binCheck.detail,
  });

  const allOk = checks.every((c) => c.ok);
  return { ok: allOk, checks };
}

module.exports = { runDoctor };
