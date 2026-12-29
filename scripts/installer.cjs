'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { ROOT, getEnabledPacks, loadPacksManifest } = require('./pack-manager.cjs');
const { parseFrontmatter } = require('./verify-kit.cjs');

const PRESERVED_USER_SKILLS = new Set(['agent-reach', 'humanizer-tieng-viet', 'orca-cli', '.venv']);
const SAFE_AGENT_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const CLAUDE_MANAGED_MARKER = 'managed_by: harness-kit';
const CODEX_MANAGED_MARKER = '# harness-kit-managed: true';
const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function isManagedSymlink(fullPath, rootDir = ROOT) {
  try {
    const st = fs.lstatSync(fullPath);
    if (!st.isSymbolicLink()) return false;
    const target = fs.readlinkSync(fullPath);
    const normRoot = rootDir.replace(/\\/g, '/');
    const normTarget = target.replace(/\\/g, '/');
    return (
      normTarget === normRoot ||
      normTarget.startsWith(normRoot + '/') ||
      /(?:^|\/)scratch\/(?:MyKit|harness-kit)(?:\/|$)/.test(normTarget)
    );
  } catch {
    return false;
  }
}

function backupPath(targetPath) {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const bak = `${targetPath}.bak-harness-${ts}`;
  fs.renameSync(targetPath, bak);
  return bak;
}

function safeSymlink(target, linkPath, rootDir = ROOT) {
  ensureDir(path.dirname(linkPath));
  try {
    const st = fs.lstatSync(linkPath);
    if (st.isSymbolicLink()) {
      if (fs.readlinkSync(linkPath) === target) return;
      // Atomic POSIX symlink replacement via temp symlink + rename
      const tmpLink = `${linkPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
      fs.symlinkSync(target, tmpLink);
      fs.renameSync(tmpLink, linkPath);
      return;
    }
    // Preserve unmanaged regular files or directories by moving them to a timestamped backup
    backupPath(linkPath);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const tmpLink = `${linkPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.symlinkSync(target, tmpLink);
  fs.renameSync(tmpLink, linkPath);
}

function cleanManagedSymlinks(dir, rootDir = ROOT) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (PRESERVED_USER_SKILLS.has(name)) continue;
    const full = path.join(dir, name);
    if (isManagedSymlink(full, rootDir)) {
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

function backupFileCopy(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const bak = `${filePath}.bak-harness-${ts}`;
  fs.copyFileSync(filePath, bak);
  try { fs.chmodSync(bak, 0o600); } catch {}
  return bak;
}

function readJsonObject(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Expected JSON object in ${filePath}`);
  }
  return parsed;
}

function writeJsonAtomic(filePath, obj, mode = 0o600) {
  const realTarget =
    fs.existsSync(filePath) && fs.lstatSync(filePath).isSymbolicLink()
      ? fs.realpathSync(filePath)
      : filePath;
  ensureDir(path.dirname(realTarget));
  const serialized = JSON.stringify(obj, null, 2) + '\n';
  if (fs.existsSync(realTarget)) {
    const existing = fs.readFileSync(realTarget, 'utf8');
    if (existing === serialized) return false;
    backupFileCopy(realTarget);
  }
  const tmp = `${realTarget}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, serialized, { flag: 'wx', mode });
    try { fs.chmodSync(tmp, mode); } catch {}
    fs.renameSync(tmp, realTarget);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
  return true;
}

function stripManagedHooks(entries, bridgePath) {
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry) => {
    const s = JSON.stringify(entry);
    return (
      !s.includes('mykit-claude-bridge') &&
      !s.includes('mykit-codex-bridge') &&
      !s.includes('harness-kit/hooks/bridge.cjs') &&
      (!bridgePath || !s.includes(bridgePath))
    );
  });
}

function generateClaudeAgents(agentsSrcDir, targetDir, rootDir = ROOT) {
  try {
    const st = fs.lstatSync(targetDir);
    if (st.isSymbolicLink()) fs.unlinkSync(targetDir);
  } catch {}
  ensureDir(targetDir);

  for (const f of fs.readdirSync(targetDir).filter((x) => x.endsWith('.md'))) {
    const full = path.join(targetDir, f);
    if (isManagedSymlink(full, rootDir)) {
      fs.unlinkSync(full);
    } else if (fs.lstatSync(full).isFile()) {
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes(CLAUDE_MANAGED_MARKER)) fs.unlinkSync(full);
    }
  }

  for (const f of fs.readdirSync(agentsSrcDir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(agentsSrcDir, f), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const name = fm.name || f.replace(/\.md$/, '');
    if (!SAFE_AGENT_NAME_RE.test(name)) throw new Error(`Unsafe agent name "${name}" in ${f}`);
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
    const isReadOnly = fm.read_only === 'true';
    const tools = isReadOnly
      ? 'Read, Grep, Glob, Bash'
      : 'Read, Edit, MultiEdit, Write, Grep, Glob, Bash';
    const out = [
      '---',
      `name: ${name}`,
      `description: ${JSON.stringify(fm.description || '')}`,
      `tools: ${tools}`,
      CLAUDE_MANAGED_MARKER,
      '---',
      '',
      body.trim(),
      '',
    ].join('\n');
    const dest = path.join(targetDir, `${name}.md`);
    if (fs.existsSync(dest) && !fs.readFileSync(dest, 'utf8').includes(CLAUDE_MANAGED_MARKER)) {
      backupPath(dest);
    }
    fs.writeFileSync(dest, out, 'utf8');
  }
}

function formatTomlMultiline(body) {
  if (!body.includes("'''")) {
    return `'''\n${body}\n'''`;
  }
  const escaped = body.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  return `"""\n${escaped}\n"""`;
}

function generateCodexAgents(agentsSrcDir, targetDir) {
  try {
    const st = fs.lstatSync(targetDir);
    if (st.isSymbolicLink()) fs.unlinkSync(targetDir);
  } catch {}
  ensureDir(targetDir);

  // Only remove previously generated HarnessKit or MyKit agent tomls; preserve custom user agents
  for (const f of fs.readdirSync(targetDir).filter((x) => x.endsWith('.toml'))) {
    const full = path.join(targetDir, f);
    const content = fs.readFileSync(full, 'utf8');
    if (content.includes(CODEX_MANAGED_MARKER) || content.includes('MyKit')) {
      fs.unlinkSync(full);
    }
  }

  for (const f of fs.readdirSync(agentsSrcDir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(agentsSrcDir, f), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const name = fm.name || f.replace(/\.md$/, '');
    if (!SAFE_AGENT_NAME_RE.test(name)) throw new Error(`Unsafe agent name "${name}" in ${f}`);
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    const toml = [
      CODEX_MANAGED_MARKER,
      `name = ${JSON.stringify(name)}`,
      `description = ${JSON.stringify(fm.description || '')}`,
      `developer_instructions = ${formatTomlMultiline(body)}`,
      '',
    ].join('\n');
    const dest = path.join(targetDir, `${name}.toml`);
    if (fs.existsSync(dest) && !fs.readFileSync(dest, 'utf8').includes(CODEX_MANAGED_MARKER)) {
      backupPath(dest);
    }
    fs.writeFileSync(dest, toml, 'utf8');
  }
}

function mergeClaudeHooks(settingsPath, bridgePath, preloadedCfg) {
  const cfg = preloadedCfg || readJsonObject(settingsPath);
  if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};

  const mapping = [
    ['SessionStart', 'session-start', null],
    ['PreToolUse', 'pre-tool', '*'],
    ['PostToolUse', 'post-tool', '*'],
    ['PreCompact', 'pre-compact', null],
    ['Stop', 'stop', null],
  ];

  if (Array.isArray(cfg.hooks.UserPromptSubmit)) {
    cfg.hooks.UserPromptSubmit = stripManagedHooks(cfg.hooks.UserPromptSubmit, bridgePath);
  }

  const nodeBin = shellQuote(process.execPath);
  for (const [event, mode, matcher] of mapping) {
    const cleaned = stripManagedHooks(cfg.hooks[event], bridgePath);
    const cmd = `${nodeBin} ${shellQuote(bridgePath)} claude ${mode}`;
    const entry = matcher
      ? { matcher, hooks: [{ type: 'command', command: cmd, timeout: 5 }] }
      : { hooks: [{ type: 'command', command: cmd, timeout: 5 }] };
    cleaned.push(entry);
    cfg.hooks[event] = cleaned;
  }

  writeJsonAtomic(settingsPath, cfg, 0o600);
}

function mergeCodexHooks(hooksPath, bridgePath, preloadedCfg) {
  const cfg = preloadedCfg || readJsonObject(hooksPath);
  if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};

  if (Array.isArray(cfg.hooks.UserPromptSubmit)) {
    cfg.hooks.UserPromptSubmit = stripManagedHooks(cfg.hooks.UserPromptSubmit, bridgePath);
  }

  const mapping = [
    ['SessionStart', 'session-start', null],
    ['PreToolUse', 'pre-tool', '*'],
    ['PostToolUse', 'post-tool', '*'],
    ['Stop', 'stop', null],
  ];

  const nodeBin = shellQuote(process.execPath);
  for (const [event, mode, matcher] of mapping) {
    const cleaned = stripManagedHooks(cfg.hooks[event], bridgePath);
    const cmd = `${nodeBin} ${shellQuote(bridgePath)} codex ${mode}`;
    const entry = matcher
      ? { matcher, hooks: [{ type: 'command', command: cmd, timeout: 5 }] }
      : { hooks: [{ type: 'command', command: cmd, timeout: 5 }] };
    cleaned.push(entry);
    cfg.hooks[event] = cleaned;
  }

  writeJsonAtomic(hooksPath, cfg, 0o600);
}

function installAll(opts = {}) {
  const home = opts.home || os.homedir();
  const root = opts.root || ROOT;
  const claudeSettingsPath = path.join(home, '.claude', 'settings.json');
  const codexHooksPath = path.join(home, '.codex', 'hooks.json');

  // Validate existing JSON configs upfront BEFORE mutating any directories
  const claudeCfg = readJsonObject(claudeSettingsPath);
  const codexCfg = readJsonObject(codexHooksPath);

  const enabledPacks = opts.enabledPacks || getEnabledPacks({ home, stateDir: opts.stateDir });
  const packsManifest = loadPacksManifest(root);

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
  safeSymlink(path.join(root, 'bin', 'harness'), path.join(binDir, 'harness'), root);

  // 2. Antigravity (~/.gemini/config/plugins/HarnessKit, skills, agents)
  const agyPluginsDir = path.join(home, '.gemini', 'config', 'plugins');
  ensureDir(agyPluginsDir);
  const oldMyKitPlugin = path.join(agyPluginsDir, 'MyKit');
  if (isManagedSymlink(oldMyKitPlugin, root)) {
    fs.unlinkSync(oldMyKitPlugin);
  }
  safeSymlink(root, path.join(agyPluginsDir, 'HarnessKit'), root);

  const agySkillsDir = path.join(home, '.gemini', 'config', 'skills');
  ensureDir(agySkillsDir);
  cleanManagedSymlinks(agySkillsDir, root);
  for (const wf of workflows) {
    safeSymlink(wf.fullPath, path.join(agySkillsDir, wf.name), root);
  }

  const agyAgentsDir = path.join(home, '.gemini', 'antigravity', 'agents');
  ensureDir(agyAgentsDir);
  cleanManagedSymlinks(agyAgentsDir, root);
  for (const f of fs.readdirSync(agentsSrc).filter((x) => x.endsWith('.md'))) {
    safeSymlink(path.join(agentsSrc, f), path.join(agyAgentsDir, f), root);
  }

  // 3. Shared ~/.agents/skills (12 core skills + enabled packs -> lean Layer-1 budget)
  const sharedAgentsSkills = path.join(home, '.agents', 'skills');
  ensureDir(sharedAgentsSkills);
  cleanManagedSymlinks(sharedAgentsSkills, root);
  for (const sk of [...coreSkills, ...activePackSkills]) {
    safeSymlink(sk.fullPath, path.join(sharedAgentsSkills, sk.name), root);
  }

  // 4. Claude Code (~/.claude)
  const claudeDir = path.join(home, '.claude');
  ensureDir(claudeDir);
  safeSymlink(coreRule, path.join(claudeDir, 'CLAUDE.md'), root);
  generateClaudeAgents(agentsSrc, path.join(claudeDir, 'agents'), root);

  const claudeSkillsDir = path.join(claudeDir, 'skills');
  ensureDir(claudeSkillsDir);
  cleanManagedSymlinks(claudeSkillsDir, root);
  for (const item of [...workflows, ...coreSkills, ...activePackSkills]) {
    safeSymlink(item.fullPath, path.join(claudeSkillsDir, item.name), root);
  }
  mergeClaudeHooks(claudeSettingsPath, bridgePath, claudeCfg);

  // 5. Codex CLI (~/.codex) — only workflows in ~/.codex/skills to avoid duplicating ~/.agents/skills
  const codexDir = path.join(home, '.codex');
  ensureDir(codexDir);
  safeSymlink(coreRule, path.join(codexDir, 'AGENTS.md'), root);
  generateCodexAgents(agentsSrc, path.join(codexDir, 'agents'));

  const codexSkillsDir = path.join(codexDir, 'skills');
  ensureDir(codexSkillsDir);
  cleanManagedSymlinks(codexSkillsDir, root);
  for (const wf of workflows) {
    safeSymlink(wf.fullPath, path.join(codexSkillsDir, wf.name), root);
  }
  mergeCodexHooks(codexHooksPath, bridgePath, codexCfg);

  // 6. Orca mirror (only if Orca directory exists on macOS)
  const orcaDir = path.join(home, 'Library', 'Application Support', 'orca', 'antigravity-chat');
  if (fs.existsSync(orcaDir)) {
    safeSymlink(coreRule, path.join(orcaDir, 'CLAUDE.md'), root);
  }

  return {
    workflows: workflows.length,
    coreSkills: coreSkills.length,
    enabledPacks,
    agents: fs.readdirSync(agentsSrc).filter((x) => x.endsWith('.md')).length,
  };
}

module.exports = { installAll };
