/**
 * Environment loader with strict trust boundary: process.env > ~/.claude/.env
 * Zero dependencies - manual .env parsing (never reads untrusted repo .claude/.env)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Parse a .env file content into key-value pairs
 * Supports: comments (#), quoted values, empty lines
 * @param {string} content - File content
 * @returns {Object} Parsed environment variables
 */
function parseEnvContent(content) {
  const result = {};
  const lines = content.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Find first = sign
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();

    // Handle quoted values (single or double quotes)
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    // Handle inline comments (only if not quoted)
    if (!trimmed.slice(eqIndex + 1).trim().startsWith('"') &&
        !trimmed.slice(eqIndex + 1).trim().startsWith("'")) {
      const commentIndex = value.indexOf('#');
      if (commentIndex !== -1) {
        value = value.slice(0, commentIndex).trim();
      }
    }

    if (key) {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Load user-owned .env file if it exists (rejects symlinks and foreign ownership)
 * @param {string} filePath - Path to .env file
 * @returns {Object} Parsed env or empty object
 */
function loadEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    const lst = fs.lstatSync(filePath);
    if (!lst.isFile() || lst.isSymbolicLink()) return {};
    if (typeof process.getuid === 'function' && lst.uid !== process.getuid()) return {};
    const content = fs.readFileSync(filePath, 'utf8');
    const parsed = parseEnvContent(content);
    if (Object.keys(parsed).length > 0) {
      console.error(`[env-loader] Loaded user config: ${path.basename(filePath)}`);
    }
    return parsed;
  } catch (err) {
    console.error(`[env-loader] Failed to read user config: ${err.code || err.message}`);
  }
  return {};
}

/**
 * Load environment with strict trust boundary:
 * Priority: process.env > ~/.claude/.env (NEVER loads untrusted project repo .claude/.env)
 * @returns {Object} Merged environment variables
 */
function loadEnv() {
  const userEnvFile = path.join(os.homedir(), '.claude', '.env');
  const fileEnv = loadEnvFile(userEnvFile);
  return { ...fileEnv, ...process.env };
}

module.exports = { loadEnv, parseEnvContent };
