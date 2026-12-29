'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ROOT, getEnabledPacks, loadPacksManifest } = require('./pack-manager.cjs');
const { parseFrontmatter } = require('./verify-kit.cjs');

const PRESERVED_USER_SKILLS = new Set(['agent-reach', 'humanizer-tieng-viet', 'orca-cli', '.venv']);

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function safeSymlink(target, linkPath) {
  ensureDir(path.dirname(linkPath));
  try {
    const st = fs.lstatSync(linkPath);
    if (st.isSymbolicLink() || st.isFile()) {
      fs.unlinkSync(linkPath);
    } else if (st.isDirectory()) {
      fs.rmSync(linkPath, { recursive: true, force: true });
    }
  } catch {}
  fs.symlinkSync(target, linkPath);
}

function isManagedSymlink(fullPath) {
  try {
    const st = fs.lstatSync(fullPath);
    if (!st.isSymbolicLink()) return false;
    const target = fs.readlinkSync(fullPath);
    return target.includes('/scratch/MyKit/') || target.includes('/scratch/harness-kit/') || target.includes('/harness-kit/');
  } catch {
    return false;
  }
}

function cleanManagedSymlinks(dir) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (PRESERVED_USER_SKILLS.has(name)) continue;
    const full = path.join(dir, name);
    if (isManagedSymlink(full)) {
      fs.unlinkSync(full);
    }
  }
}

function listDirs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'SKILL.md')))
    .map((d) => ({ name: d.name, fullPath: path.join(dir, d.name) }));
}

function backupFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const bak = `${filePath}.bak-harness-${ts}`;
  fs.copyFileSync(filePath, bak);
  return bak;
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function writeJsonAtomic(filePath, obj, mode = 0o600) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { mode });
  fs.renameSync(tmp, filePath);
}

function stripLegacyMyKitHooks(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry) => {
    const s = JSON.stringify(entry);
    return !s.includes('mykit-claude-bridge') && !s.includes('mykit-codex-bridge') && !s.includes('harness-kit/hooks/bridge.cjs');
  });
}

function generateClaudeAgents(agentsSrcDir, targetDir) {
  // Fix broken symlink ~/.claude/agents -> ~/.gemini/antigravity/agents
  try {
    const st = fs.lstatSync(targetDir);
    if (st.isSymbolicLink()) {
      fs.unlinkSync(targetDir);
    }
  } catch {}
  ensureDir(targetDir);

  // Clean previously generated agent files
  for (const f of fs.readdirSync(targetDir)) {
    if (f.endsWith('.md')) {
      const full = path.join(targetDir, f);
      if (isManagedSymlink(full)) fs.unlinkSync(full);
    }
  }

  for (const f of fs.readdirSync(agentsSrcDir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(agentsSrcDir, f), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
    const isReadOnly = fm.read_only === 'true';
    const tools = isReadOnly
      ? 'Read, Grep, Glob, Bash'
      : 'Read, Edit, MultiEdit, Write, Grep, Glob, Bash';
    const out = [
      '---',
      `name: ${fm.name || f.replace(/\.md$/, '')}`,
      `description: ${fm.description || ''}`,
      `tools: ${tools}`,
      '---',
      '',
      body.trim(),
      '',
    ].join('\n');
    fs.writeFileSync(path.join(targetDir, f), out, 'utf8');
  }
}

function generateCodexAgents(agentsSrcDir, targetDir) {
  ensureDir(targetDir);
  // Remove stale MyKit toml files
  for (const f of fs.readdirSync(targetDir)) {
    if (f.endsWith('.toml')) {
      fs.unlinkSync(path.join(targetDir, f));
    }
  }

  for (const f of fs.readdirSync(agentsSrcDir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(agentsSrcDir, f), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    const name = fm.name || f.replace(/\.md$/, '');
    const desc = (fm.description || '').replace(/"/g, '\\"');
    const toml = [
      `name = "${name}"`,
      `description = "${desc}"`,
      `developer_instructions = """`,
      body,
      `"""`,
      '',
    ].join('\n');
    fs.writeFileSync(path.join(targetDir, `${name}.toml`), toml, 'utf8');
  }
}

function mergeClaudeHooks(settingsPath, bridgePath) {
  backupFile(settingsPath);
  const cfg = readJsonSafe(settingsPath);
  if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};

  const mapping = [
    ['SessionStart', 'session-start', null],
    ['PreToolUse', 'pre-tool', '*'],
    ['PostToolUse', 'post-tool', '*'],
    ['PreCompact', 'pre-compact', null],
    ['Stop', 'stop', null],
  ];

  // Also strip legacy UserPromptSubmit mykit-claude-bridge entry
  if (Array.isArray(cfg.hooks.UserPromptSubmit)) {
    cfg.hooks.UserPromptSubmit = stripLegacyMyKitHooks(cfg.hooks.UserPromptSubmit);
  }

  for (const [event, mode, matcher] of mapping) {
    const cleaned = stripLegacyMyKitHooks(cfg.hooks[event]);
    const cmd = `node "${bridgePath}" claude ${mode}`;
    const entry = matcher
      ? { matcher, hooks: [{ type: 'command', command: cmd, timeout: 5 }] }
      : { hooks: [{ type: 'command', command: cmd, timeout: 5 }] };
    cleaned.push(entry);
    cfg.hooks[event] = cleaned;
  }

  writeJsonAtomic(settingsPath, cfg, 0o600);
}

function mergeCodexHooks(hooksPath, bridgePath) {
  backupFile(hooksPath);
  const cfg = readJsonSafe(hooksPath);
  if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};

  if (Array.isArray(cfg.hooks.UserPromptSubmit)) {
    cfg.hooks.UserPromptSubmit = stripLegacyMyKitHooks(cfg.hooks.UserPromptSubmit);
  }

  const mapping = [
    ['SessionStart', 'session-start', null],
    ['PreToolUse', 'pre-tool', '*'],
    ['PostToolUse', 'post-tool', '*'],
    ['Stop', 'stop', null],
  ];

  for (const [event, mode, matcher] of mapping) {
    const cleaned = stripLegacyMyKitHooks(cfg.hooks[event]);
    const cmd = `node "${bridgePath}" codex ${mode}`;
    const entry = matcher
      ? { matcher, hooks: [{ type: 'command', command: cmd, timeout: 5 }] }
      : { hooks: [{ type: 'command', command: cmd, timeout: 5 }] };
    cleaned.push(entry);
    cfg.hooks[event] = cleaned;
  }

  writeJsonAtomic(hooksPath, cfg, 0o644);
}

function installAll(opts = {}) {
  const home = opts.home || os.homedir();
  const root = opts.root || ROOT;
  const enabledPacks = getEnabledPacks();
  const packsManifest = loadPacksManifest();

  const workflows = listDirs(path.join(root, 'workflows'));
  const coreSkills = listDirs(path.join(root, 'skills', 'core'));
  const activePackSkills = [];
  for (const packName of enabledPacks) {
    const packDef = packsManifest.packs && packsManifest.packs[packName];
    if (!packDef) continue;
    for (const sk of packDef.skills || []) {
      const fullPath = path.join(root, 'skills', 'packs', sk);
      if (fs.existsSync(path.join(fullPath, 'SKILL.md'))) {
        activePackSkills.push({ name: `pack-${sk}`, fullPath });
      }
    }
  }

  const agentsSrc = path.join(root, 'agents');
  const bridgePath = path.join(root, 'hooks', 'bridge.cjs');
  const coreRule = path.join(root, 'rules', 'CORE.md');

  // 1. CLI symlink ~/.local/bin/harness
  const binDir = path.join(home, '.local', 'bin');
  ensureDir(binDir);
  safeSymlink(path.join(root, 'bin', 'harness'), path.join(binDir, 'harness'));

  // 2. Antigravity (~/.gemini/config/plugins/HarnessKit, skills, agents)
  const agyPluginsDir = path.join(home, '.gemini', 'config', 'plugins');
  ensureDir(agyPluginsDir);
  const oldMyKitPlugin = path.join(agyPluginsDir, 'MyKit');
  if (isManagedSymlink(oldMyKitPlugin)) {
    fs.unlinkSync(oldMyKitPlugin);
  }
  safeSymlink(root, path.join(agyPluginsDir, 'HarnessKit'));

  const agySkillsDir = path.join(home, '.gemini', 'config', 'skills');
  ensureDir(agySkillsDir);
  cleanManagedSymlinks(agySkillsDir);
  for (const wf of workflows) {
    safeSymlink(wf.fullPath, path.join(agySkillsDir, wf.name));
  }

  const agyAgentsDir = path.join(home, '.gemini', 'antigravity', 'agents');
  ensureDir(agyAgentsDir);
  cleanManagedSymlinks(agyAgentsDir);
  for (const f of fs.readdirSync(agentsSrc).filter((x) => x.endsWith('.md'))) {
    safeSymlink(path.join(agentsSrc, f), path.join(agyAgentsDir, f));
  }

  // 3. Shared ~/.agents/skills (ONLY 7 core skills + enabled packs -> zero bloat!)
  const sharedAgentsSkills = path.join(home, '.agents', 'skills');
  ensureDir(sharedAgentsSkills);
  cleanManagedSymlinks(sharedAgentsSkills);
  for (const sk of [...coreSkills, ...activePackSkills]) {
    safeSymlink(sk.fullPath, path.join(sharedAgentsSkills, sk.name));
  }

  // 4. Claude Code (~/.claude)
  const claudeDir = path.join(home, '.claude');
  ensureDir(claudeDir);
  safeSymlink(coreRule, path.join(claudeDir, 'CLAUDE.md'));
  generateClaudeAgents(agentsSrc, path.join(claudeDir, 'agents'));

  const claudeSkillsDir = path.join(claudeDir, 'skills');
  ensureDir(claudeSkillsDir);
  cleanManagedSymlinks(claudeSkillsDir);
  for (const item of [...workflows, ...coreSkills, ...activePackSkills]) {
    safeSymlink(item.fullPath, path.join(claudeSkillsDir, item.name));
  }
  mergeClaudeHooks(path.join(claudeDir, 'settings.json'), bridgePath);

  // 5. Codex CLI (~/.codex)
  const codexDir = path.join(home, '.codex');
  ensureDir(codexDir);
  safeSymlink(coreRule, path.join(codexDir, 'AGENTS.md'));
  generateCodexAgents(agentsSrc, path.join(codexDir, 'agents'));

  const codexSkillsDir = path.join(codexDir, 'skills');
  ensureDir(codexSkillsDir);
  cleanManagedSymlinks(codexSkillsDir);
  for (const item of [...workflows, ...coreSkills, ...activePackSkills]) {
    safeSymlink(item.fullPath, path.join(codexSkillsDir, item.name));
  }
  mergeCodexHooks(path.join(codexDir, 'hooks.json'), bridgePath);

  // 6. Orca mirror (only if Orca directory exists on macOS)
  const orcaDir = path.join(home, 'Library', 'Application Support', 'orca', 'antigravity-chat');
  if (fs.existsSync(orcaDir)) {
    safeSymlink(coreRule, path.join(orcaDir, 'CLAUDE.md'));
  }

  return {
    workflows: workflows.length,
    coreSkills: coreSkills.length,
    enabledPacks,
    agents: fs.readdirSync(agentsSrc).filter((x) => x.endsWith('.md')).length,
  };
}

module.exports = { installAll };
