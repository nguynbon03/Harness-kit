'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..');
const PACKS_MANIFEST = path.join(ROOT, 'skills', 'packs', 'packs.json');
const STATE_DIR = process.env.HARNESS_STATE_DIR || path.join(os.homedir(), '.harness-kit');
const CONFIG_PATH = path.join(STATE_DIR, 'config.json');

function loadPacksManifest() {
  return JSON.parse(fs.readFileSync(PACKS_MANIFEST, 'utf8'));
}

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch {}
  return { enabledPacks: [] };
}

function saveConfig(cfg) {
  if (!fs.existsSync(STATE_DIR)) {
    fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  }
  const tmp = CONFIG_PATH + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_PATH);
}

function getEnabledPacks() {
  const cfg = loadConfig();
  return Array.isArray(cfg.enabledPacks) ? cfg.enabledPacks : [];
}

function setPackEnabled(packName, enabled) {
  const manifest = loadPacksManifest();
  if (!manifest.packs || !manifest.packs[packName]) {
    throw new Error(`Unknown pack "${packName}". Available: ${Object.keys(manifest.packs || {}).join(', ')}`);
  }
  const cfg = loadConfig();
  const current = new Set(Array.isArray(cfg.enabledPacks) ? cfg.enabledPacks : []);
  if (enabled) current.add(packName);
  else current.delete(packName);
  cfg.enabledPacks = [...current].sort();
  saveConfig(cfg);
  return cfg.enabledPacks;
}

module.exports = {
  ROOT,
  STATE_DIR,
  CONFIG_PATH,
  loadPacksManifest,
  loadConfig,
  getEnabledPacks,
  setPackEnabled,
};
