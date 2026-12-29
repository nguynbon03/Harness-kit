'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { resolveStateDir } = require('./pack-manager.cjs');

function resolveStableNodeBin() {
  for (const candidate of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  if (!process.execPath.includes('/Cellar/')) return process.execPath;
  return 'node';
}

function isExecutableFile(bin) {
  if (!bin || typeof bin !== 'string') return false;
  const check = (p) => {
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) return false;
      if (process.platform !== 'win32') fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (path.isAbsolute(bin)) return check(bin);
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return dirs.some((d) => check(path.join(d, bin)));
}

function findBinary(candidates) {
  const home = os.homedir();
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter((d) => d && path.isAbsolute(d));
  const dirs = [...new Set([
    path.join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...pathDirs,
  ])];
  for (const name of candidates) {
    for (const d of dirs) {
      const full = path.join(d, name);
      if (isExecutableFile(full)) return full;
    }
  }
  return null;
}

function resolveContextModeSpec(contextModeBin) {
  try {
    const realBin = fs.realpathSync(contextModeBin);
    const serverBundle = path.join(path.dirname(realBin), 'server.bundle.mjs');
    if (fs.existsSync(serverBundle) && fs.statSync(serverBundle).isFile()) {
      return { command: resolveStableNodeBin(), args: [serverBundle] };
    }
  } catch {}
  return { command: contextModeBin, args: [] };
}

function resolveGitNexusSpec(gitnexusBin) {
  try {
    const realBin = fs.realpathSync(gitnexusBin);
    if (realBin.endsWith('.js') || realBin.endsWith('.mjs') || realBin.endsWith('.cjs')) {
      return { command: resolveStableNodeBin(), args: [realBin, 'mcp'] };
    }
  } catch {}
  return { command: gitnexusBin, args: ['mcp'] };
}

function getCoreMcpSpecs(target = 'antigravity') {
  const graphifyBin = findBinary(['graphify-mcp']);
  const serenaBin = findBinary(['serena']);
  const gitnexusBin = findBinary(['gitnexus']);
  const contextModeBin = findBinary(['context-mode']);
  const specs = {};

  const harnessServer = path.resolve(__dirname, 'mcp-server.cjs');
  if (fs.existsSync(harnessServer)) {
    specs.harness = { command: resolveStableNodeBin(), args: [harnessServer] };
  }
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
  if (gitnexusBin) {
    specs.gitnexus = resolveGitNexusSpec(gitnexusBin);
  }
  if (contextModeBin) {
    specs['context-mode'] = resolveContextModeSpec(contextModeBin);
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
    try { fs.chmodSync(backupsDir, 0o700); } catch {}
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const dest = path.join(backupsDir, `${path.basename(realTarget)}.${ts}.${crypto.randomBytes(2).toString('hex')}`);
    fs.writeFileSync(dest, existing, { flag: 'wx', mode: 0o600 });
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

function isLegacyContextModeCommand(cmd) {
  return typeof cmd === 'string' && (cmd === 'context-mode' || cmd.endsWith('/context-mode'));
}

function isNodeCommand(cmd) {
  if (typeof cmd !== 'string') return false;
  const base = path.basename(cmd);
  return base === 'node' || base === 'node.exe';
}

function isBrokenNodeEntrypoint(cmd, args) {
  if (!isNodeCommand(cmd) || !Array.isArray(args) || args.length === 0) return false;
  const first = String(args[0] || '');
  if (!/\.(?:js|mjs|cjs)$/.test(first)) return false;
  return !fs.existsSync(first);
}

function needsGitNexusReconcile(cmd, args, desired) {
  if (!desired) return false;
  const isLegacyBin = typeof cmd === 'string' && (cmd === 'gitnexus' || cmd.endsWith('/gitnexus'));
  const isCellarNode = typeof cmd === 'string' && cmd.includes('/Cellar/node/');
  const missingMcp = !Array.isArray(args) || !args.includes('mcp');
  const brokenEntry = isBrokenNodeEntrypoint(cmd, args);
  return isLegacyBin || isCellarNode || missingMcp || brokenEntry;
}

function reconcileExistingServer(name, existing, desired, target) {
  if (!existing || typeof existing !== 'object') return false;
  let mutated = false;

  if (name === 'serena' && Array.isArray(existing.args)) {
    const expectedCtx = `--context=${target === 'claude' ? 'claude-code' : target === 'codex' ? 'codex' : 'antigravity'}`;
    const ctxIdx = existing.args.findIndex((a) => typeof a === 'string' && a.startsWith('--context='));
    if (ctxIdx >= 0 && existing.args[ctxIdx] !== expectedCtx) {
      existing.args[ctxIdx] = expectedCtx;
      mutated = true;
    }
  }

  if (
    name === 'context-mode' &&
    desired &&
    Array.isArray(desired.args) &&
    desired.args.length === 1 &&
    String(desired.args[0]).endsWith('server.bundle.mjs') &&
    (
      (isLegacyContextModeCommand(existing.command) && (!Array.isArray(existing.args) || existing.args.length === 0)) ||
      isBrokenNodeEntrypoint(existing.command, existing.args)
    )
  ) {
    existing.command = desired.command;
    existing.args = [...desired.args];
    mutated = true;
  }

  if (name === 'gitnexus' && needsGitNexusReconcile(existing.command, existing.args, desired)) {
    existing.command = desired.command;
    existing.args = [...desired.args];
    mutated = true;
  }

  return mutated;
}

function mergeJsonMcpFile(filePath, target, stateOpts, createIfMissing = false) {
  if (!fs.existsSync(filePath) && !createIfMissing) return { updated: false, added: [], reconciled: [] };
  let cfg = {};
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (raw) {
      cfg = JSON.parse(raw);
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return { updated: false, added: [], reconciled: [] };
    }
  }
  if (!cfg.mcpServers || typeof cfg.mcpServers !== 'object') cfg.mcpServers = {};
  const specs = getCoreMcpSpecs(target);
  const added = [];
  const reconciled = [];
  for (const [name, def] of Object.entries(specs)) {
    if (!Object.hasOwn(cfg.mcpServers, name)) {
      cfg.mcpServers[name] = def;
      added.push(name);
    } else if (reconcileExistingServer(name, cfg.mcpServers[name], def, target)) {
      reconciled.push(name);
    }
  }
  if (added.length > 0 || reconciled.length > 0 || (createIfMissing && !fs.existsSync(filePath))) {
    atomicWriteWithBackup(filePath, JSON.stringify(cfg, null, 2) + '\n', stateOpts, 0o600);
    return { updated: true, added, reconciled };
  }
  return { updated: false, added: [], reconciled: [] };
}

function parseTomlStringValue(rawVal) {
  const s = String(rawVal || '').trim();
  if (!s) return null;
  if (s.startsWith('"') && s.endsWith('"')) {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1);
  }
  return s;
}

function parseTomlArgsValue(rawVal) {
  const s = String(rawVal || '').trim();
  if (!s.startsWith('[') || !s.endsWith(']')) return null;
  try {
    const arr = JSON.parse(s);
    return Array.isArray(arr) ? arr.map(String) : null;
  } catch {
    return s
      .slice(1, -1)
      .split(',')
      .map((x) => parseTomlStringValue(x))
      .filter((x) => typeof x === 'string' && x.length > 0);
  }
}

function findTomlMcpSection(lines, name) {
  const headerRe = new RegExp(`^\\[mcp_servers\\.(?:${name.replace(/[-]/g, '[-_]')}|"${name}")\\]$`);
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].replace(/#.*$/, '').trim();
    if (!stripped) continue;
    if (start < 0) {
      if (headerRe.test(stripped)) start = i;
    } else if (/^\[[^\]]+\]$/.test(stripped)) {
      end = i;
      break;
    }
  }
  return start < 0 ? null : { start, end };
}

function parseTomlMcpSection(raw, name) {
  const lines = String(raw || '').split(/\r?\n/);
  const bounds = findTomlMcpSection(lines, name);
  if (!bounds) return null;
  let command = null;
  let args = null;
  for (let i = bounds.start + 1; i < bounds.end; i++) {
    const stripped = lines[i].replace(/#.*$/, '').trim();
    const cm = stripped.match(/^command\s*=\s*(.+)$/);
    if (cm) command = parseTomlStringValue(cm[1]);
    const am = stripped.match(/^args\s*=\s*(.+)$/);
    if (am) args = parseTomlArgsValue(am[1]);
  }
  return { command, args, bounds };
}

function reconcileCodexTomlSection(raw, name, def) {
  const lines = String(raw || '').split(/\r?\n/);
  const parsed = parseTomlMcpSection(raw, name);
  if (!parsed) return { raw, changed: false };
  const { start, end } = parsed.bounds;
  let changed = false;

  const shouldRewriteCmdArgs =
    (
      name === 'context-mode' &&
      def &&
      Array.isArray(def.args) &&
      def.args.length === 1 &&
      String(def.args[0]).endsWith('server.bundle.mjs') &&
      (
        (isLegacyContextModeCommand(parsed.command) && (!Array.isArray(parsed.args) || parsed.args.length === 0)) ||
        isBrokenNodeEntrypoint(parsed.command, parsed.args)
      )
    ) ||
    (name === 'gitnexus' && needsGitNexusReconcile(parsed.command, parsed.args, def));

  if (shouldRewriteCmdArgs) {
    let sawArgs = false;
    for (let i = start + 1; i < end; i++) {
      const stripped = lines[i].replace(/#.*$/, '').trim();
      if (/^command\s*=/.test(stripped)) {
        lines[i] = `command = ${JSON.stringify(def.command)}`;
        changed = true;
      } else if (/^args\s*=/.test(stripped)) {
        lines[i] = `args = ${JSON.stringify(def.args)}`;
        sawArgs = true;
        changed = true;
      }
    }
    if (!sawArgs) {
      lines.splice(end, 0, `args = ${JSON.stringify(def.args)}`);
      changed = true;
    }
  }

  if (name === 'serena' && Array.isArray(parsed.args)) {
    const idx = parsed.args.findIndex((a) => typeof a === 'string' && a.startsWith('--context='));
    if (idx >= 0 && parsed.args[idx] !== '--context=codex') {
      const nextArgs = [...parsed.args];
      nextArgs[idx] = '--context=codex';
      for (let i = start + 1; i < end; i++) {
        const stripped = lines[i].replace(/#.*$/, '').trim();
        if (/^args\s*=/.test(stripped)) {
          lines[i] = `args = ${JSON.stringify(nextArgs)}`;
          changed = true;
          break;
        }
      }
    }
  }

  return { raw: changed ? lines.join('\n') : raw, changed };
}

function hasCodexFeaturesHooksEnabled(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  let inFeatures = false;
  for (const line of lines) {
    const stripped = line.replace(/#.*$/, '').trim();
    if (!stripped) continue;
    const sec = stripped.match(/^\[([^\]]+)\]$/);
    if (sec) {
      inFeatures = sec[1].trim() === 'features';
      continue;
    }
    if (inFeatures && /^hooks\s*=\s*true$/.test(stripped)) {
      return true;
    }
  }
  return false;
}

function ensureCodexFeaturesHooks(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  let featStart = -1;
  let featEnd = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].replace(/#.*$/, '').trim();
    const sec = stripped.match(/^\[([^\]]+)\]$/);
    if (!sec) continue;
    if (featStart < 0) {
      if (sec[1].trim() === 'features') featStart = i;
    } else {
      featEnd = i;
      break;
    }
  }

  if (featStart < 0) {
    const appended = (raw.trimEnd() ? raw.trimEnd() + '\n\n' : '') + '[features]\nhooks = true\n';
    return { raw: appended, changed: true };
  }

  for (let i = featStart + 1; i < featEnd; i++) {
    const stripped = lines[i].replace(/#.*$/, '').trim();
    if (/^hooks\s*=/.test(stripped)) {
      if (/^hooks\s*=\s*true$/.test(stripped)) {
        return { raw, changed: false };
      }
      lines[i] = 'hooks = true';
      return { raw: lines.join('\n'), changed: true };
    }
  }

  lines.splice(featStart + 1, 0, 'hooks = true');
  return { raw: lines.join('\n'), changed: true };
}

function mergeCodexTomlMcp(tomlPath, stateOpts, createIfMissing = false) {
  if (!fs.existsSync(tomlPath) && !createIfMissing) return { updated: false, added: [], reconciled: [] };
  let raw = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : '';
  const specs = getCoreMcpSpecs('codex');
  const added = [];
  const reconciled = [];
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
    } else {
      const rec = reconcileCodexTomlSection(raw, name, def);
      if (rec.changed) {
        raw = rec.raw;
        reconciled.push(name);
      }
    }
  }

  const feat = ensureCodexFeaturesHooks(raw);
  raw = feat.raw;
  const changed = added.length > 0 || reconciled.length > 0 || blocks.length > 0 || feat.changed || (createIfMissing && !fs.existsSync(tomlPath));

  if (changed) {
    const joined = blocks.length > 0
      ? (raw.trimEnd() + '\n' + blocks.join('\n') + '\n').replace(/^\n+/, '')
      : (raw.endsWith('\n') ? raw : raw + '\n');
    atomicWriteWithBackup(tomlPath, joined, stateOpts, 0o600);
    return { updated: true, added, reconciled, featuresUpdated: feat.changed };
  }
  return { updated: false, added: [], reconciled: [], featuresUpdated: false };
}

function syncCoreMcps(opts = {}) {
  const home = opts.home || os.homedir();
  const stateOpts = { home: opts.home, stateDir: opts.stateDir };
  const isCustomHome = Boolean(opts.home);

  const agyConfigPath = path.join(home, '.gemini', 'config', 'mcp_config.json');
  const claudeConfigPath = path.join(home, '.claude.json');
  const codexConfigPath = path.join(home, '.codex', 'config.toml');

  const agyConfigMcp = mergeJsonMcpFile(agyConfigPath, 'antigravity', stateOpts, isCustomHome || fs.existsSync(path.dirname(agyConfigPath)));
  const agyAppMcp = mergeJsonMcpFile(path.join(home, '.gemini', 'antigravity', 'mcp_config.json'), 'antigravity', stateOpts, false);
  const claudeMcp = mergeJsonMcpFile(claudeConfigPath, 'claude', stateOpts, isCustomHome || fs.existsSync(path.join(home, '.claude')));
  const codexMcp = mergeCodexTomlMcp(codexConfigPath, stateOpts, isCustomHome || fs.existsSync(path.dirname(codexConfigPath)));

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
  const checkJson = (label, p, expectedSerenaCtx, optionalIfAbsent = false) => {
    if (!fs.existsSync(p)) {
      if (!optionalIfAbsent) missing.push(`${label}:file-missing`);
      return;
    }
    try {
      const servers = JSON.parse(fs.readFileSync(p, 'utf8')).mcpServers || {};
      for (const k of required) {
        if (!Object.hasOwn(servers, k)) {
          missing.push(`${label}:${k}`);
          continue;
        }
        const entry = servers[k];
        if (!entry || !isExecutableFile(entry.command)) {
          missing.push(`${label}:${k}(bad-command)`);
        } else if (isBrokenNodeEntrypoint(entry.command, entry.args)) {
          missing.push(`${label}:${k}(missing-entrypoint)`);
        }
        if (k === 'gitnexus' && (!Array.isArray(entry.args) || !entry.args.includes('mcp'))) {
          missing.push(`${label}:gitnexus(missing-mcp-arg)`);
        }
        if (k === 'serena' && expectedSerenaCtx && Array.isArray(entry.args)) {
          const ctxArg = entry.args.find((a) => typeof a === 'string' && a.startsWith('--context='));
          if (ctxArg && ctxArg !== `--context=${expectedSerenaCtx}`) {
            missing.push(`${label}:serena(ctx=${ctxArg})`);
          }
        }
      }
    } catch {
      missing.push(`${label}:invalid-json`);
    }
  };

  checkJson('AGY', path.join(home, '.gemini', 'config', 'mcp_config.json'), 'antigravity', false);
  checkJson('AGY-App', path.join(home, '.gemini', 'antigravity', 'mcp_config.json'), 'antigravity', true);
  checkJson('Claude', path.join(home, '.claude.json'), 'claude-code', false);

  const codexToml = path.join(home, '.codex', 'config.toml');
  if (!fs.existsSync(codexToml)) {
    missing.push('Codex:config.toml-missing');
  } else {
    const raw = fs.readFileSync(codexToml, 'utf8');
    for (const k of required) {
      const sec = parseTomlMcpSection(raw, k);
      if (!sec) {
        missing.push(`Codex:${k}`);
        continue;
      }
      if (!isExecutableFile(sec.command)) {
        missing.push(`Codex:${k}(bad-command)`);
      } else if (isBrokenNodeEntrypoint(sec.command, sec.args)) {
        missing.push(`Codex:${k}(missing-entrypoint)`);
      }
      if (k === 'gitnexus' && (!Array.isArray(sec.args) || !sec.args.includes('mcp'))) {
        missing.push('Codex:gitnexus(missing-mcp-arg)');
      }
      if (k === 'serena' && Array.isArray(sec.args)) {
        const ctxArg = sec.args.find((a) => typeof a === 'string' && a.startsWith('--context='));
        if (ctxArg && ctxArg !== '--context=codex') {
          missing.push(`Codex:serena(ctx=${ctxArg})`);
        }
      }
    }
  }

  return {
    ok: missing.length === 0,
    required,
    missing,
    detail: missing.length === 0
      ? `${required.join(', ')} auto-enabled & verified across AGY, Claude & Codex`
      : `issues: ${missing.join(', ')}`,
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
  if (npmBin) {
    for (const pkg of ['context-mode', 'gitnexus']) {
      if (!findBinary([pkg])) continue;
      try {
        const out = execFileSync(npmBin, ['update', '-g', pkg], {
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
  resolveStableNodeBin,
  getCoreMcpSpecs,
  mergeJsonMcpFile,
  mergeCodexTomlMcp,
  parseTomlMcpSection,
  hasCodexFeaturesHooksEnabled,
  syncCoreMcps,
  auditCoreMcps,
  upgradeCoreTools,
  refreshWorkspaceGraph,
};
