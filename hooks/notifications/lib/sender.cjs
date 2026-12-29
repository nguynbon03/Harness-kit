/**
 * HTTP sender with smart throttling
 * Uses native fetch (Node 18+) - zero dependencies
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const STATE_DIR = path.join(os.homedir(), '.harness-kit');
const THROTTLE_FILE = path.join(STATE_DIR, 'notify-throttle.json');
const THROTTLE_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const FETCH_TIMEOUT_MS = 5000;

function redactUrls(msg) {
  return String(msg || '').replace(/https?:\/\/\S+/gi, '[REDACTED_URL]');
}

function validateProviderUrl(provider, rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return { ok: false, error: 'Invalid webhook URL' };
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URL must use https: without credentials' };
  }
  const host = parsed.hostname.toLowerCase();
  if (provider === 'discord') {
    if ((host !== 'discord.com' && host !== 'discordapp.com') || !parsed.pathname.startsWith('/api/webhooks/')) {
      return { ok: false, error: 'Discord webhook URL must target https://discord.com/api/webhooks/...' };
    }
  } else if (provider === 'slack') {
    if (host !== 'hooks.slack.com' || !parsed.pathname.startsWith('/services/')) {
      return { ok: false, error: 'Slack webhook URL must target https://hooks.slack.com/services/...' };
    }
  } else if (provider === 'telegram') {
    if (host !== 'api.telegram.org' || !/^\/bot\d+:[A-Za-z0-9_-]+\/sendMessage$/.test(parsed.pathname)) {
      return { ok: false, error: 'Telegram API URL must target https://api.telegram.org/bot<token>/sendMessage' };
    }
  } else {
    return { ok: false, error: `Unsupported notification provider: ${provider}` };
  }
  return { ok: true, href: parsed.href };
}

/**
 * Load throttle state from private user state file
 * @returns {Object} Provider -> last error timestamp map
 */
function loadThrottleState() {
  try {
    if (fs.existsSync(THROTTLE_FILE)) {
      const lst = fs.lstatSync(THROTTLE_FILE);
      if (lst.isSymbolicLink() || !lst.isFile()) return {};
      const content = fs.readFileSync(THROTTLE_FILE, 'utf8');
      return JSON.parse(content);
    }
  } catch (err) {
    console.error(`[sender] Throttle file corrupted, resetting: ${redactUrls(err.message)}`);
  }
  return {};
}

/**
 * Save throttle state atomically inside ~/.harness-kit (0700/0600, symlink-safe)
 * @param {Object} state - Provider -> timestamp map
 */
function saveThrottleState(state) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    const tmp = `${THROTTLE_FILE}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(state, null, 2), 'utf8');
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, THROTTLE_FILE);
  } catch (err) {
    console.error(`[sender] Failed to save throttle state: ${redactUrls(err.message)}`);
  }
}

/**
 * Check if provider is currently throttled
 * @param {string} provider - Provider name
 * @returns {boolean} True if throttled
 */
function isThrottled(provider) {
  const state = loadThrottleState();
  const lastError = state[provider];

  if (!lastError) return false;

  const elapsed = Date.now() - lastError;
  return elapsed < THROTTLE_DURATION_MS;
}

/**
 * Record an error for throttling
 * @param {string} provider - Provider name
 */
function recordError(provider) {
  const state = loadThrottleState();
  state[provider] = Date.now();
  saveThrottleState(state);
}

/**
 * Clear throttle for a provider (on success)
 * @param {string} provider - Provider name
 */
function clearThrottle(provider) {
  const state = loadThrottleState();
  if (state[provider]) {
    delete state[provider];
    saveThrottleState(state);
  }
}

/**
 * Send HTTP POST request with strict allowlist, timeout, no-redirect, and throttling
 * @param {string} provider - Provider name for throttling
 * @param {string} url - Target URL
 * @param {Object} body - JSON body to send
 * @param {Object} [headers] - Additional headers
 * @returns {Promise<{success: boolean, error?: string, throttled?: boolean}>}
 */
async function send(provider, url, body, headers = {}) {
  if (isThrottled(provider)) {
    return { success: false, throttled: true };
  }

  const check = validateProviderUrl(provider, url);
  if (!check.ok) {
    return { success: false, error: check.error };
  }

  try {
    const response = await fetch(check.href, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown error');
      const errorMsg = redactUrls(`HTTP ${response.status}: ${errorText.slice(0, 100)}`);

      recordError(provider);
      console.error(`[sender] ${provider} failed: ${errorMsg}`);

      return { success: false, error: errorMsg };
    }

    clearThrottle(provider);
    return { success: true };

  } catch (err) {
    const safeMsg = redactUrls(err.message);
    recordError(provider);
    console.error(`[sender] ${provider} network error: ${safeMsg}`);

    return { success: false, error: safeMsg };
  }
}

module.exports = { send, isThrottled, validateProviderUrl, redactUrls };
