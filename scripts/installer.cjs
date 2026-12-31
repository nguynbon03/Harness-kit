'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { ROOT, resolveStateDir, getEnabledDomains, loadDomainsManifest } = require('./pack-manager.cjs');
const { ensureSeeded } = require('./memory-engine.cjs');
const { resolveVaultPath, loadVaultIndex } = require('./lesson-vault.cjs');
const { syncCoreMcps } = require('./mcp-sync.cjs');
const { parseFrontmatter } = require('./verify-kit.cjs');

const PRESERVED_USER_SKILLS = new Set(['agent-reach', 'humanizer-tieng-viet', 'orca-cli', '.venv']);
const SAFE_AGENT_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const CLAUDE_MANAGED_MARKER = 'managed_by: harness-kit';
const CODEX_MANAGED_MARKER = '# harness-kit-managed: true';
const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function resolveStableNodeBin() {
  for (const candidate of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  if (!process.execPath.includes('/Cellar/')) return process.execPath;
  return 'node';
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
      /(?:^|\/)scratch\/(?:MyKit|harness-kit)(?:\/|$)/.test(normTarget) ||
      /(?:^|\/)harness-kit(?:\/|$)/.test(normTarget)
    );
  } catch {
    return false;
  }
}

function movePathCrossDevice(srcPath, dest) {
  try {
    fs.renameSync(srcPath, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    const st = fs.lstatSync(srcPath);
    if (st.isSymbolicLink()) {
      fs.symlinkSync(fs.readlinkSync(srcPath), dest);
      fs.unlinkSync(srcPath);
    } else if (st.isDirectory()) {
      fs.cpSync(srcPath, dest, { recursive: true });
      fs.rmSync(srcPath, { recursive: true, force: true });
    } else {
      fs.copyFileSync(srcPath, dest);
      try { fs.chmodSync(dest, 0o600); } catch {}
      fs.unlinkSync(srcPath);
    }
  }
}

function backupToCentralDir(srcPath, stateOpts = {}, isMove = false) {
  let st;
  try {
    st = fs.lstatSync(srcPath);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  const backupsDir = path.join(resolveStateDir(stateOpts), 'backups');
  ensureDir(backupsDir);
  try { fs.chmodSync(backupsDir, 0o700); } catch {}
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeBase = path.basename(srcPath).replace(/[^a-zA-Z0-9._-]/g, '_');
  const dest = path.join(backupsDir, `${safeBase}.${ts}.${crypto.randomBytes(2).toString('hex')}`);
  if (isMove) {
    movePathCrossDevice(srcPath, dest);
  } else if (st.isSymbolicLink()) {
    fs.symlinkSync(fs.readlinkSync(srcPath), dest);
  } else {
    const content = fs.readFileSync(srcPath);
    fs.writeFileSync(dest, content, { flag: 'wx', mode: 0o600 });
    try { fs.chmodSync(dest, 0o600); } catch {}
  }
  try {
    const entries = fs.readdirSync(backupsDir)
      .map((name) => {
        try {
          return { name, mtime: fs.lstatSync(path.join(backupsDir, name)).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of entries.slice(20)) {
      fs.rmSync(path.join(backupsDir, stale.name), { recursive: true, force: true });
    }
  } catch {}
  return dest;
}

function writeTextAtomicNoFollow(filePath, content, mode = 0o644) {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) fs.unlinkSync(filePath);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const tmp = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, content, { flag: 'wx', mode });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function ensureRealDir(dir) {
  try {
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink()) fs.unlinkSync(dir);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  ensureDir(dir);
}

function safeSymlink(target, linkPath, stateOpts = {}, rootDir = ROOT) {
  ensureDir(path.dirname(linkPath));
  try {
    const st = fs.lstatSync(linkPath);
    if (st.isSymbolicLink()) {
      if (fs.readlinkSync(linkPath) === target) return;
      const tmpLink = `${linkPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
      fs.symlinkSync(target, tmpLink);
      try {
        fs.renameSync(tmpLink, linkPath);
      } catch (err) {
        try { fs.unlinkSync(tmpLink); } catch {}
        throw err;
      }
      return;
    }
    backupToCentralDir(linkPath, stateOpts, true);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const tmpLink = `${linkPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.symlinkSync(target, tmpLink);
  try {
    fs.renameSync(tmpLink, linkPath);
  } catch (err) {
    try { fs.unlinkSync(tmpLink); } catch {}
    throw err;
  }
}

function cleanManagedSymlinks(dir, rootDir = ROOT) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name === '.venv') {
      try {
        if (fs.lstatSync(full).isSymbolicLink() && !fs.existsSync(full)) {
          fs.unlinkSync(full);
        }
      } catch {}
      continue;
    }
    if (PRESERVED_USER_SKILLS.has(name)) continue;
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

function writeJsonAtomic(filePath, obj, stateOpts = {}, mode = 0o600) {
  const realTarget =
    fs.existsSync(filePath) && fs.lstatSync(filePath).isSymbolicLink()
      ? fs.realpathSync(filePath)
      : filePath;
  ensureDir(path.dirname(realTarget));
  const serialized = JSON.stringify(obj, null, 2) + '\n';
  if (fs.existsSync(realTarget)) {
    const existing = fs.readFileSync(realTarget, 'utf8');
    if (existing === serialized) return false;
    backupToCentralDir(realTarget, stateOpts, false);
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

function generateClaudeCommands(commandItems, targetDir) {
  // Native Claude Code slash command namespace: ~/.claude/commands/harness/<cmd>.md -> /harness:<cmd>
  ensureRealDir(targetDir);
  for (const f of fs.readdirSync(targetDir).filter((x) => x.endsWith('.md'))) {
    const full = path.join(targetDir, f);
    let st;
    try { st = fs.lstatSync(full); } catch { continue; }
    if (st.isSymbolicLink()) {
      if (!fs.existsSync(full) || isManagedSymlink(full)) fs.unlinkSync(full);
      continue;
    }
    if (st.isFile() && fs.readFileSync(full, 'utf8').includes(CLAUDE_MANAGED_MARKER)) {
      fs.unlinkSync(full);
    }
  }
  for (const item of commandItems) {
    const cmdSlug = item.name.replace(/^harness-/, '');
    const raw = fs.readFileSync(path.join(item.fullPath, 'SKILL.md'), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const body = raw
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')
      .trim()
      // Rewrite relative references/ and scripts/ links to absolute paths so Claude Code resolves them directly from ~/.claude/commands/harness/
      .replace(/\]\(((?:\.\.\/)*(?:references|scripts|skills)\/[^)]+)\)/g, (_m, rel) => {
        const abs = path.resolve(item.fullPath, rel);
        return `](${abs})`;
      });
    const out = [
      '---',
      `description: ${JSON.stringify(fm.description || '')}`,
      fm['argument-hint'] ? `argument-hint: ${JSON.stringify(fm['argument-hint'])}` : null,
      fm['disable-model-invocation'] === 'true' ? 'disable-model-invocation: true' : null,
      CLAUDE_MANAGED_MARKER,
      '---',
      '',
      `> Base directory for any additional scripts/references: \`${item.fullPath}\``,
      '',
      body,
      '',
    ].filter((x) => x !== null).join('\n');
    writeTextAtomicNoFollow(path.join(targetDir, `${cmdSlug}.md`), out, 0o644);
  }
}

function generateCodexSkills(commandItems, codexSkillsDir, stateOpts, rootDir) {
  // Codex Agent Skills spec requires ^[a-z0-9-]{1,64}$ (no colon) matching directory name
  ensureRealDir(codexSkillsDir);
  cleanManagedSymlinks(codexSkillsDir, rootDir);
  // Prune previously generated managed harness-* wrapper dirs
  for (const entry of fs.readdirSync(codexSkillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('harness-')) continue;
    const skFile = path.join(codexSkillsDir, entry.name, 'SKILL.md');
    let st;
    try { st = fs.lstatSync(skFile); } catch { continue; }
    if (st.isFile() && fs.readFileSync(skFile, 'utf8').includes(CLAUDE_MANAGED_MARKER)) {
      fs.rmSync(path.join(codexSkillsDir, entry.name), { recursive: true, force: true });
    }
  }
  for (const item of commandItems) {
    const destDir = path.join(codexSkillsDir, item.name);
    ensureRealDir(destDir);
    const raw = fs.readFileSync(path.join(item.fullPath, 'SKILL.md'), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const body = raw
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')
      .trim()
      .replace(/\]\((\.\.\/[^)\s]+)\)/g, (m, rel) => {
        const abs = path.resolve(item.fullPath, rel);
        return fs.existsSync(abs) ? `](${abs})` : m;
      });
    const out = [
      '---',
      `name: ${item.name}`,
      `description: ${JSON.stringify(fm.description || '')}`,
      fm['disable-model-invocation'] === 'true' ? 'disable-model-invocation: true' : null,
      CLAUDE_MANAGED_MARKER,
      '---',
      '',
      body,
      '',
    ].filter((x) => x !== null).join('\n');
    writeTextAtomicNoFollow(path.join(destDir, 'SKILL.md'), out, 0o644);
    // Symlink sibling references/ and scripts/ if present so relative links resolve inside Codex too
    for (const sub of ['references', 'scripts']) {
      const srcSub = path.join(item.fullPath, sub);
      if (fs.existsSync(srcSub)) {
        safeSymlink(srcSub, path.join(destDir, sub), stateOpts, rootDir);
      }
    }
  }
}

function sweepLegacyBackupFiles(dir, stateOpts, rootDir = ROOT) {
  if (!fs.existsSync(dir)) return;
  const legacyArchiveDir = path.join(resolveStateDir(stateOpts), 'legacy-backups');
  for (const name of fs.readdirSync(dir)) {
    if (!name.includes('.bak-harness-')) continue;
    const full = path.join(dir, name);
    let st;
    try {
      st = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) {
      // Unlink dangling or managed legacy backup symlinks directly without evicting settings backups
      if (!fs.existsSync(full) || isManagedSymlink(full, rootDir)) {
        fs.unlinkSync(full);
        continue;
      }
    }
    ensureDir(legacyArchiveDir);
    try { fs.chmodSync(legacyArchiveDir, 0o700); } catch {}
    const safeBase = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dest = path.join(legacyArchiveDir, `${safeBase}.${crypto.randomBytes(2).toString('hex')}`);
    movePathCrossDevice(full, dest);
  }
}

function generateClaudeAgents(agentsSrcDir, targetDir, stateOpts, rootDir = ROOT) {
  try {
    const st = fs.lstatSync(targetDir);
    if (st.isSymbolicLink()) fs.unlinkSync(targetDir);
  } catch {}
  ensureDir(targetDir);
  sweepLegacyBackupFiles(targetDir, stateOpts, rootDir);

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
    let tools;
    if (isReadOnly && name === 'researcher') {
      tools = 'Read, Grep, Glob, WebSearch, WebFetch, mcp__harness__harness_vault_search, mcp__harness__harness_memory_recall, mcp__harness__harness_route, mcp__harness__harness_absorb_check, mcp__harness__harness_explain, mcp__harness__harness_inventory';
    } else if (isReadOnly) {
      tools = 'Read, Grep, Glob, mcp__harness__harness_audit_diff, mcp__harness__harness_gate, mcp__harness__harness_script_list, mcp__harness__harness_script_run, mcp__harness__harness_receipt_status, mcp__harness__harness_memory_recall, mcp__harness__harness_inventory, mcp__harness__harness_explain';
    } else {
      tools = 'Read, Edit, MultiEdit, Write, Grep, Glob, Bash, mcp__harness__harness_route, mcp__harness__harness_gate, mcp__harness__harness_vault_search, mcp__harness__harness_memory_recall, mcp__harness__harness_memory_learn, mcp__harness__harness_script_list, mcp__harness__harness_script_run, mcp__harness__harness_receipt_status, mcp__harness__harness_audit_diff, mcp__harness__harness_inventory, mcp__harness__harness_explain';
    }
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
    try {
      const st = fs.lstatSync(dest);
      if (st.isSymbolicLink()) {
        fs.unlinkSync(dest);
      } else if (st.isFile() && !fs.readFileSync(dest, 'utf8').includes(CLAUDE_MANAGED_MARKER)) {
        backupToCentralDir(dest, stateOpts, true);
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    writeTextAtomicNoFollow(dest, out, 0o644);
  }
}

function formatTomlMultiline(body) {
  if (!body.includes("'''")) {
    return `'''\n${body}\n'''`;
  }
  const escaped = body.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  return `"""\n${escaped}\n"""`;
}

function generateCodexAgents(agentsSrcDir, targetDir, stateOpts, rootDir = ROOT) {
  ensureRealDir(targetDir);
  sweepLegacyBackupFiles(targetDir, stateOpts, rootDir);

  for (const f of fs.readdirSync(targetDir).filter((x) => x.endsWith('.toml'))) {
    const full = path.join(targetDir, f);
    let st;
    try { st = fs.lstatSync(full); } catch { continue; }
    if (st.isSymbolicLink()) {
      if (!fs.existsSync(full) || isManagedSymlink(full, rootDir)) fs.unlinkSync(full);
      continue;
    }
    if (st.isFile()) {
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes(CODEX_MANAGED_MARKER)) {
        fs.unlinkSync(full);
      }
    }
  }

  for (const f of fs.readdirSync(agentsSrcDir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(agentsSrcDir, f), 'utf8');
    const fm = parseFrontmatter(raw) || {};
    const name = fm.name || f.replace(/\.md$/, '');
    if (!SAFE_AGENT_NAME_RE.test(name)) throw new Error(`Unsafe agent name "${name}" in ${f}`);
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    const isReadOnly = fm.read_only === 'true';
    const toml = [
      CODEX_MANAGED_MARKER,
      `name = ${JSON.stringify(name)}`,
      `description = ${JSON.stringify(fm.description || '')}`,
      isReadOnly ? 'sandbox_mode = "read-only"' : null,
      `developer_instructions = ${formatTomlMultiline(body)}`,
      '',
    ].filter((x) => x !== null).join('\n');
    const dest = path.join(targetDir, `${name}.toml`);
    try {
      const st = fs.lstatSync(dest);
      if (st.isSymbolicLink()) {
        fs.unlinkSync(dest);
      } else if (st.isFile() && !fs.readFileSync(dest, 'utf8').includes(CODEX_MANAGED_MARKER)) {
        backupToCentralDir(dest, stateOpts, true);
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    writeTextAtomicNoFollow(dest, toml, 0o644);
  }
}

function mergeClaudeHooks(settingsPath, bridgePath, preloadedCfg, stateOpts) {
  const cfg = preloadedCfg || readJsonObject(settingsPath);
  if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};

  const mapping = [
    ['SessionStart', 'session-start', null],
    ['UserPromptSubmit', 'user-prompt', null],
    ['PreToolUse', 'pre-tool', '*'],
    ['PostToolUse', 'post-tool', 'Bash|Write|Edit|MultiEdit|Agent|Task|Read'],
    ['PostToolUseFailure', 'post-tool', 'Bash'],
    ['PreCompact', 'pre-compact', null],
    ['Stop', 'stop', null],
  ];

  const nodeBin = shellQuote(resolveStableNodeBin());
  for (const [event, mode, matcher] of mapping) {
    const cleaned = stripManagedHooks(cfg.hooks[event], bridgePath);
    const cmd = `${nodeBin} ${shellQuote(bridgePath)} claude ${mode}`;
    const entry = matcher
      ? { matcher, hooks: [{ type: 'command', command: cmd, timeout: 5 }] }
      : { hooks: [{ type: 'command', command: cmd, timeout: 5 }] };
    cleaned.push(entry);
    cfg.hooks[event] = cleaned;
  }

  writeJsonAtomic(settingsPath, cfg, stateOpts, 0o600);
}

function mergeCodexHooks(hooksPath, bridgePath, preloadedCfg, stateOpts) {
  const cfg = preloadedCfg || readJsonObject(hooksPath);
  if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};

  const mapping = [
    ['SessionStart', 'session-start', null],
    ['UserPromptSubmit', 'user-prompt', null],
    ['PreToolUse', 'pre-tool', '*'],
    ['PostToolUse', 'post-tool', '*'],
    ['Stop', 'stop', null],
  ];

  const nodeBin = shellQuote(resolveStableNodeBin());
  for (const [event, mode, matcher] of mapping) {
    const cleaned = stripManagedHooks(cfg.hooks[event], bridgePath);
    const cmd = `${nodeBin} ${shellQuote(bridgePath)} codex ${mode}`;
    const entry = matcher
      ? { matcher, hooks: [{ type: 'command', command: cmd, timeout: 5 }] }
      : { hooks: [{ type: 'command', command: cmd, timeout: 5 }] };
    cleaned.push(entry);
    cfg.hooks[event] = cleaned;
  }

  writeJsonAtomic(hooksPath, cfg, stateOpts, 0o600);
}

function migrateLegacyHumanizerSymlink(dir, rootDir, stateOpts) {
  const linkPath = path.join(dir, 'humanizer-tieng-viet');
  const canonicalTarget = path.join(
    rootDir,
    'skills',
    'domains',
    'harness-growth',
    'references',
    'humanizer-tieng-viet'
  );
  if (!fs.existsSync(path.join(canonicalTarget, 'SKILL.md'))) return false;
  try {
    const st = fs.lstatSync(linkPath);
    if (!st.isSymbolicLink()) return false;
    const curTarget = fs.readlinkSync(linkPath).replace(/\\/g, '/');
    if (/(?:^|\/)scratch\/MyKit\//.test(curTarget) || !fs.existsSync(linkPath)) {
      safeSymlink(canonicalTarget, linkPath, stateOpts, rootDir);
      return true;
    }
  } catch {}
  return false;
}

function sweepLegacyHookBridges(hooksDir, rootDir) {
  if (!fs.existsSync(hooksDir)) return;
  for (const legacyName of ['mykit-claude-bridge.cjs', 'nguyen-claude-bridge.cjs', 'mykit-codex-bridge.cjs']) {
    const full = path.join(hooksDir, legacyName);
    if (isManagedSymlink(full, rootDir)) {
      try { fs.unlinkSync(full); } catch {}
    }
  }
}

function syncAntigravityPluginConfig(agyConfigDir, stateOpts, preloadedCfg = null) {
  const cfgPath = path.join(agyConfigDir, 'config.json');
  if (!preloadedCfg && !fs.existsSync(cfgPath)) return false;
  const cfg = preloadedCfg || readJsonObject(cfgPath);
  if (!cfg.plugins || typeof cfg.plugins !== 'object' || Array.isArray(cfg.plugins)) {
    cfg.plugins = {};
  }
  let changed = false;
  const existingHk = cfg.plugins.HarnessKit;
  const hkObj = (existingHk && typeof existingHk === 'object' && !Array.isArray(existingHk)) ? existingHk : {};
  if (hkObj.enabled !== true || existingHk !== hkObj) {
    cfg.plugins.HarnessKit = { ...hkObj, enabled: true };
    changed = true;
  }
  const myKitPluginDir = path.join(agyConfigDir, 'plugins', 'MyKit');
  if (Object.hasOwn(cfg.plugins, 'MyKit') && !fs.existsSync(myKitPluginDir)) {
    delete cfg.plugins.MyKit;
    changed = true;
  }
  if (changed) {
    writeJsonAtomic(cfgPath, cfg, stateOpts, 0o600);
  }
  return changed;
}

function installAll(opts = {}) {
  const home = opts.home || os.homedir();
  const root = opts.root || ROOT;
  // Preserve explicit caller overrides only so HARNESS_STATE_DIR env is honored when opts.home is omitted
  const stateOpts = { home: opts.home, stateDir: opts.stateDir };
  const agyConfigDir = path.join(home, '.gemini', 'config');
  const agyConfigJsonPath = path.join(agyConfigDir, 'config.json');
  const claudeSettingsPath = path.join(home, '.claude', 'settings.json');
  const codexHooksPath = path.join(home, '.codex', 'hooks.json');

  // Pre-read all mutable JSON configs BEFORE any disk mutation (strict fail-fast invariant)
  const agyCfg = fs.existsSync(agyConfigJsonPath) ? readJsonObject(agyConfigJsonPath) : null;
  const claudeCfg = readJsonObject(claudeSettingsPath);
  // Fail-fast pre-install syntax gate across all hooks/**/*.cjs so broken hooks never overwrite active runtimes
  const hooksDir = path.join(root, 'hooks');
  if (fs.existsSync(hooksDir)) {
    const checkHookTree = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) checkHookTree(full);
        else if (entry.isFile() && entry.name.endsWith('.cjs')) {
          const r = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8', timeout: 5000 });
          if (r.status !== 0) {
            throw new Error(`Refusing install: syntax error in hook ${path.relative(root, full)}: ${(r.stderr || '').trim()}`);
          }
        }
      }
    };
    checkHookTree(hooksDir);
  }

  const codexCfg = readJsonObject(codexHooksPath);

  const enabledDomains = opts.enabledDomains || opts.enabledPacks || getEnabledDomains({ ...stateOpts, root });
  const domainsManifest = loadDomainsManifest(root);

  const workflows = listDirs(path.join(root, 'workflows'));
  const coreSkills = listDirs(path.join(root, 'skills', 'core'));
  const activeDomains = [];
  for (const key of enabledDomains) {
    const def = domainsManifest.domains && domainsManifest.domains[key];
    if (!def) continue;
    if (!SAFE_AGENT_NAME_RE.test(String(def.dir || ''))) {
      throw new Error(`Unsafe domain dir "${def.dir}" in domains.json`);
    }
    const fullPath = path.join(root, 'skills', 'domains', def.dir);
    if (fs.existsSync(path.join(fullPath, 'SKILL.md'))) {
      activeDomains.push({ name: def.dir, fullPath });
    }
  }
  const allHarnessCommands = [...workflows, ...activeDomains];

  const agentsSrc = path.join(root, 'agents');
  const bridgePath = path.join(root, 'hooks', 'bridge.cjs');
  const coreRule = path.join(root, 'rules', 'CORE.md');

  // 1. CLI symlink ~/.local/bin/harness + unified vendor/gstack + Auto-Memory bootstrap
  const binDir = path.join(home, '.local', 'bin');
  ensureDir(binDir);
  safeSymlink(path.join(root, 'bin', 'harness'), path.join(binDir, 'harness'), stateOpts, root);

  const vendorGstack = path.join(root, 'vendor', 'gstack');
  const stateDir = resolveStateDir(stateOpts);
  if (!fs.existsSync(stateDir)) fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(stateDir, 0o700); } catch {}
  if (fs.existsSync(vendorGstack)) {
    safeSymlink(vendorGstack, path.join(stateDir, 'gstack'), stateOpts, root);
  }
  const vaultPath = resolveVaultPath({ ...stateOpts, home: opts.home });
  if (vaultPath) {
    safeSymlink(vaultPath, path.join(stateDir, 'lesson-vault'), stateOpts, root);
    try { loadVaultIndex({ ...stateOpts, vaultDir: vaultPath }); } catch {}
  }
  ensureSeeded(stateOpts);

  // 2. Antigravity (~/.gemini/config/plugins/HarnessKit, /harness:* commands, agents)
  const agyPluginsDir = path.join(agyConfigDir, 'plugins');
  ensureDir(agyPluginsDir);
  const oldMyKitPlugin = path.join(agyPluginsDir, 'MyKit');
  if (isManagedSymlink(oldMyKitPlugin, root)) fs.unlinkSync(oldMyKitPlugin);
  safeSymlink(root, path.join(agyPluginsDir, 'HarnessKit'), stateOpts, root);
  if (agyCfg) syncAntigravityPluginConfig(agyConfigDir, stateOpts, agyCfg);

  for (const ruleFile of ['GEMINI.md', 'CLAUDE.md']) {
    const p = path.join(agyConfigDir, ruleFile);
    let exists = false;
    try { fs.lstatSync(p); exists = true; } catch {}
    if (!exists || isManagedSymlink(p, root)) safeSymlink(coreRule, p, stateOpts, root);
  }

  const agySkillsDir = path.join(agyConfigDir, 'skills');
  ensureDir(agySkillsDir);
  cleanManagedSymlinks(agySkillsDir, root);
  migrateLegacyHumanizerSymlink(agySkillsDir, root, stateOpts);
  for (const cmdItem of allHarnessCommands) {
    safeSymlink(cmdItem.fullPath, path.join(agySkillsDir, cmdItem.name), stateOpts, root);
  }

  // Sweep legacy MyKit symlinks and broken .venv in ~/.gemini/antigravity/skills (if directory exists)
  const agyLegacySkillsDir = path.join(home, '.gemini', 'antigravity', 'skills');
  if (fs.existsSync(agyLegacySkillsDir)) {
    cleanManagedSymlinks(agyLegacySkillsDir, root);
    migrateLegacyHumanizerSymlink(agyLegacySkillsDir, root, stateOpts);
  }

  const agyAgentsDir = path.join(home, '.gemini', 'antigravity', 'agents');
  ensureDir(agyAgentsDir);
  cleanManagedSymlinks(agyAgentsDir, root);
  for (const f of fs.readdirSync(agentsSrc).filter((x) => x.endsWith('.md'))) {
    safeSymlink(path.join(agentsSrc, f), path.join(agyAgentsDir, f), stateOpts, root);
  }

  // 3. Shared ~/.agents/skills (14 core skills — strictly valid Agent Skills names without colon)
  const sharedAgentsDir = path.join(home, '.agents');
  const sharedAgentsRule = path.join(sharedAgentsDir, 'AGENTS.md');
  if (isManagedSymlink(sharedAgentsRule, root)) {
    safeSymlink(coreRule, sharedAgentsRule, stateOpts, root);
  }
  const sharedAgentsSkills = path.join(sharedAgentsDir, 'skills');
  ensureDir(sharedAgentsSkills);
  cleanManagedSymlinks(sharedAgentsSkills, root);
  migrateLegacyHumanizerSymlink(sharedAgentsSkills, root, stateOpts);
  for (const sk of coreSkills) {
    safeSymlink(sk.fullPath, path.join(sharedAgentsSkills, sk.name), stateOpts, root);
  }

  // 4. Claude Code (~/.claude) — native /harness:<cmd> via ~/.claude/commands/harness/<cmd>.md + core skills
  const claudeDir = path.join(home, '.claude');
  ensureDir(claudeDir);
  safeSymlink(coreRule, path.join(claudeDir, 'CLAUDE.md'), stateOpts, root);
  generateClaudeAgents(agentsSrc, path.join(claudeDir, 'agents'), stateOpts, root);
  generateClaudeCommands(allHarnessCommands, path.join(claudeDir, 'commands', 'harness'));
  sweepLegacyHookBridges(path.join(claudeDir, 'hooks'), root);

  const claudeSkillsDir = path.join(claudeDir, 'skills');
  ensureDir(claudeSkillsDir);
  cleanManagedSymlinks(claudeSkillsDir, root);
  migrateLegacyHumanizerSymlink(claudeSkillsDir, root, stateOpts);
  for (const sk of coreSkills) {
    safeSymlink(sk.fullPath, path.join(claudeSkillsDir, sk.name), stateOpts, root);
  }
  mergeClaudeHooks(claudeSettingsPath, bridgePath, claudeCfg, stateOpts);

  // 5. Codex CLI (~/.codex) — spec-compliant harness-<cmd> skills (no colon) + native .toml agents
  const codexDir = path.join(home, '.codex');
  ensureDir(codexDir);
  safeSymlink(coreRule, path.join(codexDir, 'AGENTS.md'), stateOpts, root);
  generateCodexAgents(agentsSrc, path.join(codexDir, 'agents'), stateOpts, root);
  generateCodexSkills(allHarnessCommands, path.join(codexDir, 'skills'), stateOpts, root);
  migrateLegacyHumanizerSymlink(path.join(codexDir, 'skills'), root, stateOpts);
  sweepLegacyHookBridges(path.join(codexDir, 'hooks'), root);
  mergeCodexHooks(codexHooksPath, bridgePath, codexCfg, stateOpts);

  // 6. Orca mirror (macOS & Linux XDG)
  const orcaBase = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Application Support', 'orca', 'antigravity-chat')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'orca', 'antigravity-chat');
  if (fs.existsSync(orcaBase)) {
    safeSymlink(coreRule, path.join(orcaBase, 'CLAUDE.md'), stateOpts, root);
    const orcaCfgDir = path.join(orcaBase, 'config');
    if (fs.existsSync(orcaCfgDir)) {
      for (const rf of ['CLAUDE.md', 'GEMINI.md']) {
        const p = path.join(orcaCfgDir, rf);
        if (isManagedSymlink(p, root)) safeSymlink(coreRule, p, stateOpts, root);
      }
    }
  }

  // 7. Auto-enable core MCP servers (graphify, serena, context-mode) across AGY, Claude Code & Codex CLI
  const mcpSync = syncCoreMcps({ home: opts.home, stateDir: opts.stateDir });

  return {
    workflows: workflows.length,
    domains: activeDomains.length,
    coreSkills: coreSkills.length,
    enabledDomains,
    enabledPacks: enabledDomains,
    agents: fs.readdirSync(agentsSrc).filter((x) => x.endsWith('.md')).length,
    mcpCore: mcpSync.availableCore,
  };
}

module.exports = { installAll, resolveStableNodeBin };
