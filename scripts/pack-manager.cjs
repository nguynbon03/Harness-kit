'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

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
  if (!fs.existsSync(stateDir)) {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  }
  const tmp = `${cfgPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, cfgPath);
}

function getEnabledDomains(opts = {}) {
  const rootDir = opts.root || ROOT;
  const manifest = loadDomainsManifest(rootDir);
  const valid = new Set(Object.keys(manifest.domains || {}));
  const cfg = loadConfig(opts);
  if (Array.isArray(cfg.enabledDomains)) {
    return cfg.enabledDomains.filter((d) => valid.has(d));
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

module.exports = {
  ROOT,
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
};
