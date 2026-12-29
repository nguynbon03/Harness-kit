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

function loadPacksManifest(rootDir = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, 'skills', 'packs', 'packs.json'), 'utf8'));
}

function loadConfig(opts = {}) {
  const cfgPath = resolveConfigPath(opts);
  if (!fs.existsSync(cfgPath)) return { enabledPacks: [] };
  const raw = fs.readFileSync(cfgPath, 'utf8').trim();
  if (!raw) return { enabledPacks: [] };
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

function getEnabledPacks(opts = {}) {
  const cfg = loadConfig(opts);
  return Array.isArray(cfg.enabledPacks) ? cfg.enabledPacks : [];
}

function setPackEnabled(packName, enabled, opts = {}) {
  const rootDir = opts.root || ROOT;
  const manifest = loadPacksManifest(rootDir);
  if (!manifest.packs || !manifest.packs[packName]) {
    throw new Error(`Unknown pack "${packName}". Available: ${Object.keys(manifest.packs || {}).join(', ')}`);
  }
  const cfg = loadConfig(opts);
  const current = new Set(Array.isArray(cfg.enabledPacks) ? cfg.enabledPacks : []);
  if (enabled) current.add(packName);
  else current.delete(packName);
  cfg.enabledPacks = [...current].sort();
  saveConfig(cfg, opts);
  return cfg.enabledPacks;
}

module.exports = {
  ROOT,
  resolveStateDir,
  resolveConfigPath,
  loadPacksManifest,
  loadConfig,
  saveConfig,
  getEnabledPacks,
  setPackEnabled,
};
