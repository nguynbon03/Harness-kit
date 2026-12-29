'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

const DEFAULT_MODES = {
  rtkAuto: true,
  ponytail: 'full',
  caveman: 'lite',
  cogneeSync: true,
};

const VALID_LEVELS = new Set(['off', 'lite', 'full', 'ultra']);

function resolveStateDir(opts = {}) {
  if (opts.stateDir) return opts.stateDir;
  if (opts.home) return path.join(opts.home, '.harness-kit');
  return process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
}

function resolveConfigPath(opts = {}) {
  return path.join(resolveStateDir(opts), 'config.json');
}

function loadDomainsManifest(rootDir = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, 'skills', 'domains', 'domains.json'), 'utf8'));
}

function loadConfig(opts = {}) {
  const cfgPath = resolveConfigPath(opts);
  if (!fs.existsSync(cfgPath)) return {};
  if (fs.lstatSync(cfgPath).isSymbolicLink()) {
    throw new Error(`Refusing symlink config path: ${cfgPath}`);
  }
  const raw = fs.readFileSync(cfgPath, 'utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid JSON object in ${cfgPath}`);
  }
  return parsed;
}

function saveConfig(cfg, opts = {}) {
  const stateDir = resolveStateDir(opts);
  const cfgPath = resolveConfigPath(opts);
  if (fs.existsSync(stateDir)) {
    if (fs.lstatSync(stateDir).isSymbolicLink()) {
      throw new Error(`Refusing symlink state directory: ${stateDir}`);
    }
    try { fs.chmodSync(stateDir, 0o700); } catch {}
  } else {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  }
  if (fs.existsSync(cfgPath) && fs.lstatSync(cfgPath).isSymbolicLink()) {
    throw new Error(`Refusing symlink config path: ${cfgPath}`);
  }
  const tmp = `${cfgPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    try { fs.chmodSync(tmp, 0o600); } catch {}
    fs.renameSync(tmp, cfgPath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function getEnabledDomains(opts = {}) {
  const rootDir = opts.root || ROOT;
  const manifest = loadDomainsManifest(rootDir);
  const valid = new Set(Object.keys(manifest.domains || {}));
  try {
    const cfg = loadConfig(opts);
    if (Array.isArray(cfg.enabledDomains)) {
      return cfg.enabledDomains.filter((d) => valid.has(d));
    }
  } catch {
    // Fall back safely to default enabled domains on malformed config.json
  }
  return (manifest.default_enabled || []).filter((d) => valid.has(d));
}

function setDomainEnabled(domainName, enabled, opts = {}) {
  const rootDir = opts.root || ROOT;
  const manifest = loadDomainsManifest(rootDir);
  if (!manifest.domains || !Object.hasOwn(manifest.domains, domainName)) {
    throw new Error(`Unknown domain "${domainName}". Available: ${Object.keys(manifest.domains || {}).join(', ')}`);
  }
  const cfg = loadConfig(opts);
  const current = new Set(getEnabledDomains(opts));
  if (enabled) current.add(domainName);
  else current.delete(domainName);
  cfg.enabledDomains = [...current].sort();
  saveConfig(cfg, opts);
  return cfg.enabledDomains;
}

function getModes(opts = {}) {
  try {
    const cfg = loadConfig(opts);
    const saved = (cfg && cfg.modes && typeof cfg.modes === 'object' && !Array.isArray(cfg.modes)) ? cfg.modes : {};
    return {
      rtkAuto: typeof saved.rtkAuto === 'boolean' ? saved.rtkAuto : DEFAULT_MODES.rtkAuto,
      ponytail: VALID_LEVELS.has(saved.ponytail) ? saved.ponytail : DEFAULT_MODES.ponytail,
      caveman: VALID_LEVELS.has(saved.caveman) ? saved.caveman : DEFAULT_MODES.caveman,
      cogneeSync: typeof saved.cogneeSync === 'boolean' ? saved.cogneeSync : DEFAULT_MODES.cogneeSync,
    };
  } catch {
    return { ...DEFAULT_MODES };
  }
}

function setMode(name, rawValue, opts = {}) {
  const key = String(name || '').toLowerCase().trim();
  const val = String(rawValue || '').toLowerCase().trim();
  const cfg = loadConfig(opts);
  const modes = getModes(opts);

  if (key === 'rtk' || key === 'rtkauto') {
    if (val !== 'on' && val !== 'off' && val !== 'true' && val !== 'false') {
      throw new Error('rtk mode must be "on" or "off"');
    }
    modes.rtkAuto = val === 'on' || val === 'true';
  } else if (key === 'cognee' || key === 'cogneesync') {
    if (val !== 'on' && val !== 'off' && val !== 'true' && val !== 'false') {
      throw new Error('cognee mode must be "on" or "off"');
    }
    modes.cogneeSync = val === 'on' || val === 'true';
  } else if (key === 'ponytail') {
    const norm = val === 'on' ? 'full' : val;
    if (!VALID_LEVELS.has(norm)) throw new Error('ponytail mode must be off|lite|full|ultra');
    modes.ponytail = norm;
  } else if (key === 'caveman') {
    const norm = val === 'on' ? 'lite' : val;
    if (!VALID_LEVELS.has(norm)) throw new Error('caveman mode must be off|lite|full|ultra');
    modes.caveman = norm;
  } else {
    throw new Error(`Unknown mode "${name}". Valid modes: rtk, ponytail, caveman, cognee`);
  }

  cfg.modes = modes;
  saveConfig(cfg, opts);
  return modes;
}

module.exports = {
  ROOT,
  DEFAULT_MODES,
  resolveStateDir,
  resolveConfigPath,
  loadDomainsManifest,
  loadPacksManifest: loadDomainsManifest,
  loadConfig,
  saveConfig,
  getEnabledDomains,
  getEnabledPacks: getEnabledDomains,
  setDomainEnabled,
  setPackEnabled: setDomainEnabled,
  getModes,
  setMode,
};
