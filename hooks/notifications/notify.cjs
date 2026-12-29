#!/usr/bin/env node
/**
 * Notification Router - Main entry point for hook notifications
 * Reads stdin JSON, routes to enabled providers
 *
 * Usage: echo '{"hook_event_name":"Stop"}' | node notify.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { loadEnv } = require('./lib/env-loader.cjs');

// Provider prefixes to check for enablement
const PROVIDER_PREFIXES = ['TELEGRAM', 'DISCORD', 'SLACK'];

const MAX_STDIN_BYTES = 256 * 1024;

function redactUrl(s) {
  return String(s || '').replace(/https?:\/\/\S+/gi, '[REDACTED_URL]');
}

/**
 * Read JSON from stdin (bounded to 256 KiB)
 * @returns {Promise<Object>} Parsed JSON input
 */
async function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    let bytes = 0;
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    if (process.stdin.isTTY) {
      finish({});
      return;
    }

    const timer = setTimeout(() => {
      console.error('[notify] Stdin timeout');
      finish({});
    }, 5000);

    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      bytes += Buffer.byteLength(chunk, 'utf8');
      if (bytes > MAX_STDIN_BYTES) {
        console.error('[notify] Stdin exceeds 256 KiB safety limit');
        process.stdin.destroy();
        finish({});
        return;
      }
      data += chunk;
    });
    process.stdin.on('end', () => {
      if (!data.trim()) {
        finish({});
        return;
      }
      try {
        finish(JSON.parse(data));
      } catch (err) {
        console.error(`[notify] Invalid JSON input: ${redactUrl(err.message)}`);
        finish({});
      }
    });
    process.stdin.on('error', (err) => {
      console.error(`[notify] Stdin error: ${redactUrl(err.message)}`);
      finish({});
    });
  });
}

/**
 * Check if a provider has any env vars set
 * @param {string} prefix - Provider prefix (e.g., 'TELEGRAM')
 * @param {Object} env - Environment variables
 * @returns {boolean}
 */
function hasProviderEnv(prefix, env) {
  return Object.keys(env).some(key => key.startsWith(prefix + '_'));
}

/**
 * Load provider module if it exists
 * @param {string} providerName - Provider name (lowercase)
 * @returns {Object|null} Provider module or null
 */
function loadProvider(providerName) {
  const providerPath = path.join(__dirname, 'providers', `${providerName}.cjs`);

  try {
    if (fs.existsSync(providerPath)) {
      return require(providerPath);
    }
  } catch (err) {
    console.error(`[notify] Failed to load provider ${providerName}: ${err.message}`);
  }
  return null;
}

/**
 * Main notification router
 */
async function main() {
  try {
    // Read input from stdin
    const input = await readStdin();

    // Load user-owned environment only (never untrusted repo .claude/.env)
    const env = loadEnv();

    // Find and call enabled providers
    const results = [];

    for (const prefix of PROVIDER_PREFIXES) {
      if (!hasProviderEnv(prefix, env)) continue;

      const providerName = prefix.toLowerCase();
      const provider = loadProvider(providerName);

      if (!provider) {
        console.error(`[notify] Provider ${providerName} not found`);
        continue;
      }

      // Check if provider considers itself enabled
      if (typeof provider.isEnabled === 'function' && !provider.isEnabled(env)) {
        continue;
      }

      // Call provider
      try {
        const result = await provider.send(input, env);
        results.push({
          provider: provider.name || providerName,
          ...result,
        });

        if (result.success) {
          console.error(`[notify] ${providerName}: sent`);
        } else if (result.throttled) {
          console.error(`[notify] ${providerName}: throttled`);
        } else {
          console.error(`[notify] ${providerName}: failed - ${result.error}`);
        }
      } catch (err) {
        const safeErr = redactUrl(err.message);
        console.error(`[notify] ${providerName} error: ${safeErr}`);
        results.push({
          provider: provider.name || providerName,
          success: false,
          error: safeErr,
        });
      }
    }

    // Log summary if any providers ran
    if (results.length > 0) {
      const successful = results.filter(r => r.success).length;
      console.error(`[notify] Summary: ${successful}/${results.length} succeeded`);
    }

  } catch (err) {
    console.error(`[notify] Fatal error: ${err.message}`);
  }

  // Always exit 0 - never block Claude
  process.exit(0);
}

main();
