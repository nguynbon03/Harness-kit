'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir } = require('./pack-manager.cjs');

function findBinary(candidates) {
  const home = os.homedir();
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const dirs = [...new Set([
    path.join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...pathDirs,
  ])];
  for (const name of candidates) {
    for (const d of dirs) {
      const full = path.join(d, name);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
      } catch {}
    }
  }
  return null;
}

function getCoreMcpSpecs(target = 'antigravity') {
  const graphifyBin = findBinary(['graphify-mcp']);
  const serenaBin = findBinary(['serena']);
  const contextModeBin = findBinary(['context-mode']);
  const specs = {};

  if (graphifyBin) {
    specs.graphify = { command: graphifyBin, args: [] };
  }
  if (serenaBin) {
    const ctx = target === 'claude' ? 'claude-code' : target === 'codex' ? 'codex' : 'antigravity';
    specs.serena = {
      command: serenaBin,
      args: [
        'start-mcp-server',
        `--context=${ctx}`,
        '--agent-interface=tools',
        '--project-from-cwd',
        '--enable-web-dashboard=false',
        '--open-web-dashboard=false',
      ],
    };
  }
  if (contextModeBin) {
    specs['context-mode'] = { command: contextModeBin, args: [] };
  }
  return specs;
}

function atomicWriteWithBackup(filePath, content, stateOpts = {}, mode = 0o600) {
  const realTarget =
    fs.existsSync(filePath) && fs.lstatSync(filePath).isSymbolicLink()
      ? fs.realpathSync(filePath)
      : filePath;
  fs.mkdirSync(path.dirname(realTarget), { recursive: true });
  if (fs.existsSync(realTarget)) {
    const existing = fs.readFileSync(realTarget, 'utf8');
    if (existing === content) return false;
    const backupsDir = path.join(resolveStateDir(stateOpts), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true, mode: 0o700 });
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const dest = path.join(backupsDir, `${path.basename(realTarget)}.${ts}.${crypto.randomBytes(2).toString('hex')}`);
    fs.copyFileSync(realTarget, dest);
    try { fs.chmodSync(dest, 0o600); } catch {}
  }
  const tmp = `${realTarget}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, content, { flag: 'wx', mode });
    try { fs.chmodSync(tmp, mode); } catch {}
    fs.renameSync(tmp, realTarget);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
  return true;
}

function mergeJsonMcpFile(filePath, target, stateOpts, createIfMissing = false) {
  if (!fs.existsSync(filePath) && !createIfMissing) return { updated: false, added: [] };
  let cfg = {};
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (raw) {
      cfg = JSON.parse(raw);
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return { updated: false, added: [] };
    }
  }
  if (!cfg.mcpServers || typeof cfg.mcpServers !== 'object') cfg.mcpServers = {};
  const specs = getCoreMcpSpecs(target);
  const added = [];
  for (const [name, def] of Object.entries(specs)) {
    if (!Object.hasOwn(cfg.mcpServers, name)) {
      cfg.mcpServers[name] = def;
      added.push(name);
    }
  }
  if (added.length > 0 || (createIfMissing && !fs.existsSync(filePath))) {
    atomicWriteWithBackup(filePath, JSON.stringify(cfg, null, 2) + '\n', stateOpts, 0o600);
    return { updated: true, added };
  }
  return { updated: false, added: [] };
}

function mergeCodexTomlMcp(tomlPath, stateOpts, createIfMissing = false) {
  if (!fs.existsSync(tomlPath) && !createIfMissing) return { updated: false, added: [] };
  let raw = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : '';
  const specs = getCoreMcpSpecs('codex');
  const added = [];
  const blocks = [];

  for (const [name, def] of Object.entries(specs)) {
    const tomlKey = name.replace(/-/g, '_');
    const existsRe = new RegExp(`^\\[mcp_servers\\.(?:${name.replace(/[-]/g, '[-_]')}|"${name}")\\]`, 'm');
    if (!existsRe.test(raw)) {
      const argsToml = JSON.stringify(def.args);
      blocks.push([
        '',
        `# harness-kit-managed MCP: ${name}`,
        `[mcp_servers.${tomlKey}]`,
        `command = ${JSON.stringify(def.command)}`,
        `args = ${argsToml}`,
      ].join('\n'));
      added.push(name);
    }
  }

  // Also ensure [features] hooks = true exists
  if (!/hooks\s*=\s*true/.test(raw)) {
    if (/^\[features\]/m.test(raw)) {
      raw = raw.replace(/^\[features\]/m, '[features]\nhooks = true');
    } else {
      blocks.push('\n[features]\nhooks = true');
    }
  }

  if (added.length > 0 || blocks.length > 0) {
    const next = (raw.trimEnd() + '\n' + blocks.join('\n') + '\n').replace(/^\n+/, '');
    atomicWriteWithBackup(tomlPath, next, stateOpts, 0o600);
    return { updated: true, added };
  }
  return { updated: false, added: [] };
}

function syncCoreMcps(opts = {}) {
  const home = opts.home || os.homedir();
  const stateOpts = { home: opts.home, stateDir: opts.stateDir };
  const isCustomHome = Boolean(opts.home);

  const agyConfigMcp = mergeJsonMcpFile(path.join(home, '.gemini', 'config', 'mcp_config.json'), 'antigravity', stateOpts, isCustomHome);
  const agyAppMcp = mergeJsonMcpFile(path.join(home, '.gemini', 'antigravity', 'mcp_config.json'), 'antigravity', stateOpts, false);
  const claudeMcp = mergeJsonMcpFile(path.join(home, '.claude.json'), 'claude', stateOpts, isCustomHome);
  const codexMcp = mergeCodexTomlMcp(path.join(home, '.codex', 'config.toml'), stateOpts, isCustomHome);

  return {
    availableCore: Object.keys(getCoreMcpSpecs('antigravity')),
    antigravity: agyConfigMcp,
    antigravityApp: agyAppMcp,
    claude: claudeMcp,
    codex: codexMcp,
  };
}

function auditCoreMcps(opts = {}) {
  const home = opts.home || os.homedir();
  const required = Object.keys(getCoreMcpSpecs('antigravity'));
  if (required.length === 0) return { ok: true, detail: 'no local core MCP binaries installed' };

  const missing = [];
  const checkJson = (label, p) => {
    if (!fs.existsSync(p)) { missing.push(`${label}:file-missing`); return; }
    try {
      const servers = JSON.parse(fs.readFileSync(p, 'utf8')).mcpServers || {};
      for (const k of required) {
        if (!Object.hasOwn(servers, k)) missing.push(`${label}:${k}`);
      }
    } catch {
      missing.push(`${label}:invalid-json`);
    }
  };

  checkJson('AGY', path.join(home, '.gemini', 'config', 'mcp_config.json'));
  checkJson('Claude', path.join(home, '.claude.json'));

  const codexToml = path.join(home, '.codex', 'config.toml');
  if (!fs.existsSync(codexToml)) {
    missing.push('Codex:config.toml-missing');
  } else {
    const raw = fs.readFileSync(codexToml, 'utf8');
    for (const k of required) {
      const re = new RegExp(`^\\[mcp_servers\\.(?:${k.replace(/[-]/g, '[-_]')}|"${k}")\\]`, 'm');
      if (!re.test(raw)) missing.push(`Codex:${k}`);
    }
  }

  return {
    ok: missing.length === 0,
    required,
    missing,
    detail: missing.length === 0
      ? `${required.join(', ')} auto-enabled across AGY, Claude & Codex`
      : `missing: ${missing.join(', ')}`,
  };
}

function upgradeCoreTools() {
  const results = [];
  const uvBin = findBinary(['uv']);
  if (uvBin) {
    for (const pkg of ['graphifyy', 'serena-agent', 'agent-reach']) {
      try {
        const out = execFileSync(uvBin, ['tool', 'upgrade', pkg], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 120_000,
        }).trim();
        results.push({ tool: pkg, ok: true, detail: out.split('\n').pop() || 'up to date' });
      } catch (err) {
        const msg = (err.stderr || err.message || 'failed').toString().trim().split('\n')[0];
        results.push({ tool: pkg, ok: false, detail: msg });
      }
    }
  }
  const npmBin = findBinary(['npm']);
  if (npmBin && findBinary(['context-mode'])) {
    try {
      const out = execFileSync(npmBin, ['update', '-g', 'context-mode'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 120_000,
      }).trim();
      results.push({ tool: 'context-mode', ok: true, detail: out.split('\n').pop() || 'up to date' });
    } catch (err) {
      const msg = (err.stderr || err.message || 'failed').toString().trim().split('\n')[0];
      results.push({ tool: 'context-mode', ok: false, detail: msg });
    }
  }
  return results;
}

function refreshWorkspaceGraph(cwd = process.cwd()) {
  const graphFile = path.join(cwd, 'graphify-out', 'graph.json');
  const graphifyBin = findBinary(['graphify']);
  if (!graphifyBin || !fs.existsSync(graphFile)) return { ran: false, detail: 'no graphify-out/graph.json in cwd' };
  try {
    const out = execFileSync(graphifyBin, ['update', cwd], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    }).trim();
    return { ran: true, ok: true, detail: out.split('\n').pop() || 'graph updated' };
  } catch (err) {
    return { ran: true, ok: false, detail: (err.stderr || err.message || 'failed').toString().trim().split('\n')[0] };
  }
}

module.exports = {
  getCoreMcpSpecs,
  syncCoreMcps,
  auditCoreMcps,
  upgradeCoreTools,
  refreshWorkspaceGraph,
};
