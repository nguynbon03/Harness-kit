'use strict';

/**
 * compact-handoff.cjs — Cross-Harness Auto-Compact Continuity, Workspace Resolution,
 * and Fast In-Process Daily Auto-Improve Pulse (<15ms, zero subprocesses).
 *
 * Bridges the lifecycle gap between:
 *  - Claude Code (native PreCompact hook + SessionStart source=compact)
 *  - Antigravity (built-in Auto-Compact writing SYSTEM CHECKPOINT in transcript.jsonl,
 *    recovered automatically on PreInvocation — including mid-turn compactions)
 *  - Codex CLI (Stop handoff + SessionStart restoration)
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveStateDir } = require('../../scripts/pack-manager.cjs');
const {
  resolveMemoryDir,
  deriveProjectScope,
  isEphemeralCwd,
  loadHandoff,
  sanitizeAndRedact,
  sanitizeScope,
  writeFileAtomic,
} = require('../../scripts/memory-engine.cjs');
const { isSensitivePath } = require('./security.cjs');
const { getDirtyDomains } = require('./turn-state.cjs');

const TRANSCRIPT_TAIL_BYTES = 262144; // 256 KB primary tail scan (<1ms)
const TRANSCRIPT_FALLBACK_BYTES = 1048576; // 1 MB fallback scan when large post-compact tool outputs follow checkpoint
const MAX_MARKER_BYTES = 8192;
const COMPACT_FRESH_MS = 2 * 3600 * 1000; // 2h resume window (prevents stale banners in unrelated sessions)
const DAILY_PULSE_TTL_MS = 24 * 3600 * 1000;
const PRE_COMPACT_PRESSURE_BYTES = 350_000;
const PRE_COMPACT_PRESSURE_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_RECOVERY_MSG_CHARS = 1400;

// Known live Harness Kit enforcement mechanisms referenced in lessons
// (shared by daily-improve.cjs and fast SessionStart pulse to avoid circular requires)
const KNOWN_RUNTIME_ENFORCERS = [
  { re: /\b(?:poteto-guards|block-sleep)\b/i, id: 'hook:poteto-guards' },
  { re: /\b(?:pstack-hygiene-gate)\b/i, id: 'gate:pstack-hygiene-gate' },
  { re: /\b(?:url-fetch-cascade|Silent-Recon-Law)\b/i, id: 'hook:silent-recon-law' },
  { re: /\b(?:orca-tui-guard|--surface\s+terminal)\b/i, id: 'hook:orca-tui-guard' },
  { re: /\b(?:harness\s+inventory|check-drift)\b/i, id: 'gate:inventory-drift' },
  { re: /\b(?:harness\s+absorb-audit|absorb-check|ABSORB_MANIFEST)\b/i, id: 'gate:absorb-audit' },
  { re: /\b(?:verify-refs\.cjs|verify-kit\.cjs)\b/i, id: 'gate:verify-refs' },
  { re: /\b(?:pre-tool-guard|block-no-verify|config-protection)\b/i, id: 'hook:pre-tool-guard' },
  { re: /\b(?:stop-handoff|HMAC|receipts\.cjs)\b/i, id: 'hook:stop-hmac-gate' },
  { re: /\b(?:compact-handoff|Auto-Compact Handoff)\b/i, id: 'hook:compact-handoff' },
  { re: /\b(?:harness\s+gate\s+(?:fe|be|db|devops|security|mmo|growth|data|ai|all))\b/i, id: 'gate:domain-gates' },
  { re: /\b(?:harness\s+memory\s+learn|memory-engine\.cjs)\b/i, id: 'script:memory-engine' },
];

function stripControlChars(text, maxLen = 220) {
  return sanitizeAndRedact(String(text || ''), maxLen * 2)
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1F\x7F-\x9F\p{Cf}\u{E0000}-\u{E007F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function safeRealpath(p) {
  const resolved = path.resolve(String(p || process.cwd()));
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function isBroadOrSensitiveDir(dir) {
  if (!dir || typeof dir !== 'string') return true;
  if (isSensitivePath(dir)) return true;
  const resolved = path.resolve(dir);
  if (isSensitivePath(resolved)) return true;
  const real = safeRealpath(resolved);
  if (isSensitivePath(real)) return true;
  const rootPath = path.parse(real).root;
  const homeReal = safeRealpath(os.homedir());
  if (real === rootPath || real === homeReal || homeReal.startsWith(real + path.sep)) {
    return true;
  }
  return false;
}

function inferEnforcement(lesson) {
  if (lesson && typeof lesson.enforcedBy === 'string' && lesson.enforcedBy.trim()) {
    return stripControlChars(lesson.enforcedBy, 120);
  }
  const combined = `${lesson?.trigger || ''} ${lesson?.rule || ''}`;
  for (const m of KNOWN_RUNTIME_ENFORCERS) {
    if (m.re.test(combined)) return m.id;
  }
  return '';
}

function readSmallSafeJson(filePath, maxBytes = MAX_MARKER_BYTES) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readJsonlSafe(filePath, maxBytes = 4 * 1024 * 1024) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) return [];
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      try {
        const parsed = JSON.parse(t);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.push(parsed);
        }
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

function isAgentScratchDir(cwd) {
  if (!cwd) return false;
  const norm = path.resolve(cwd).replace(/\\/g, '/');
  return (
    /\/\.gemini\/antigravity\/brain\/[^/]+\/scratch(?:\/|$)/.test(norm) ||
    /\/orca\/chat-scratch\/[^/]+(?:\/|$)/.test(norm)
  );
}

function isNonRepoEphemeral(cwd) {
  if (!cwd) return true;
  if (isAgentScratchDir(cwd)) return true;
  const resolved = path.resolve(cwd);
  const norm = resolved.replace(/\\/g, '/');
  const tmpReal = safeRealpath(os.tmpdir()).replace(/\\/g, '/').replace(/\/+$/, '');
  const inTmp = isEphemeralCwd(resolved) || norm === tmpReal || norm.startsWith(tmpReal + '/');
  if (!inTmp) return false;
  try {
    return !fs.existsSync(path.join(resolved, '.git'));
  } catch {
    return true;
  }
}

function pickSafeWorkspace(workspaces) {
  if (!Array.isArray(workspaces)) return '';
  for (const candidate of workspaces) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    const abs = path.resolve(candidate.trim());
    if (isAgentScratchDir(abs) || isSensitivePath(abs)) continue;
    try {
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      const real = fs.realpathSync(abs);
      if (isBroadOrSensitiveDir(real) || isNonRepoEphemeral(real)) continue;
      return real;
    } catch {}
  }
  return '';
}

function resolveEffectiveCwd(payload = {}) {
  const hasPayloadCwd = Boolean(payload && typeof payload.cwd === 'string' && payload.cwd.trim());
  const rawCwd = hasPayloadCwd ? payload.cwd.trim() : process.cwd();
  const workspaces = payload && Array.isArray(payload.workspacePaths) ? payload.workspacePaths : [];

  // Reject sensitive or broad root/$HOME paths even if passed directly in payload.cwd
  if (isBroadOrSensitiveDir(rawCwd)) {
    const ws = pickSafeWorkspace(workspaces);
    if (ws) return ws;
    const procCwd = safeRealpath(process.cwd());
    return isBroadOrSensitiveDir(procCwd) ? os.tmpdir() : procCwd;
  }

  if (!isNonRepoEphemeral(rawCwd)) {
    return path.resolve(rawCwd);
  }

  const ws = pickSafeWorkspace(workspaces);
  if (ws) return ws;

  return path.resolve(rawCwd);
}

function scanTranscriptTailForCheckpoint(fd, fileSize, windowBytes) {
  const readLen = Math.min(fileSize, windowBytes);
  if (readLen <= 0) return null;
  const startPos = Math.max(0, fileSize - readLen);
  // Read 1 extra preceding byte when startPos > 0 so we know whether lines[0] starts on an exact newline boundary
  const extraLead = startPos > 0 ? 1 : 0;
  const totalBytes = readLen + extraLead;
  const buf = Buffer.allocUnsafe(totalBytes);
  const bytesRead = fs.readSync(fd, buf, 0, totalBytes, startPos - extraLead);
  if (bytesRead <= extraLead) return null;

  const startsAtLineBoundary = extraLead === 0 || buf[0] === 0x0a;
  const chunk = buf.toString('utf8', extraLead, bytesRead);
  const lines = chunk.split(/\r?\n/);
  const firstComplete = startsAtLineBoundary ? 0 : 1;

  for (let i = lines.length - 1; i >= firstComplete; i--) {
    const line = lines[i].trim();
    if (!line || !line.includes('"CHECKPOINT"')) continue;
    try {
      const obj = JSON.parse(line);
      if (
        obj &&
        typeof obj === 'object' &&
        obj.type === 'CHECKPOINT' &&
        obj.source === 'SYSTEM' &&
        Number.isInteger(obj.step_index) &&
        obj.step_index >= 0
      ) {
        return obj.step_index;
      }
    } catch {}
  }
  return null;
}

function inspectTranscriptCompact(transcriptPath, opts = {}) {
  const empty = { ok: false, fileSize: 0, checkpointStep: null };
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) return empty;
  if (isSensitivePath(transcriptPath)) return empty;

  const resolved = path.resolve(transcriptPath.trim());
  if (isSensitivePath(resolved)) return empty;

  let fd = -1;
  try {
    const lst = fs.lstatSync(resolved);
    if (lst.isSymbolicLink() || !lst.isFile()) return empty;
    const real = fs.realpathSync(resolved);
    if (isSensitivePath(real)) return empty;

    const openFlags = fs.constants.O_RDONLY
      | (fs.constants.O_NOFOLLOW || 0)
      | (fs.constants.O_NONBLOCK || 0);
    fd = fs.openSync(real, openFlags);
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) return empty;

    const fileSize = fst.size;
    const primaryBytes = Math.max(4096, Math.min(TRANSCRIPT_FALLBACK_BYTES, Number(opts.tailBytes) || TRANSCRIPT_TAIL_BYTES));
    let checkpointStep = scanTranscriptTailForCheckpoint(fd, fileSize, primaryBytes);

    // Automatic single-step 1MB fallback if a large tool result pushed the checkpoint line behind the 256KB tail
    if (checkpointStep === null && fileSize > primaryBytes && !opts.tailBytes) {
      checkpointStep = scanTranscriptTailForCheckpoint(fd, fileSize, TRANSCRIPT_FALLBACK_BYTES);
    }

    return { ok: true, fileSize, checkpointStep };
  } catch {
    return empty;
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function compactMarkerPathForScope(stateDir, scope) {
  return path.join(stateDir, `last-compact-${sanitizeScope(scope, 'global')}.json`);
}

function writeLastCompactMarker(cwd, meta = {}, opts = {}) {
  try {
    const canonicalCwd = safeRealpath(cwd || process.cwd());
    if (isNonRepoEphemeral(canonicalCwd) || isBroadOrSensitiveDir(canonicalCwd)) return null;
    const stateDir = resolveStateDir(opts);
    if (!fs.existsSync(stateDir)) fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const scope = deriveProjectScope(canonicalCwd);
    const markerPath = compactMarkerPathForScope(stateDir, scope);
    try {
      if (fs.lstatSync(markerPath).isSymbolicLink()) return null;
    } catch {}
    const payload = {
      ts: new Date(typeof opts.now === 'number' ? opts.now : Date.now()).toISOString(),
      cwd: canonicalCwd,
      scope,
      source: sanitizeScope(meta.source || 'compact', 'compact'),
      ...(Number.isInteger(meta.stepIndex) && meta.stepIndex >= 0 ? { stepIndex: meta.stepIndex } : {}),
    };
    writeFileAtomic(markerPath, JSON.stringify(payload, null, 2) + '\n', 0o600);
    return payload;
  } catch {
    return null;
  }
}

function readLastCompactMarker(opts = {}) {
  if (!opts.cwd) return null;
  const canonicalCwd = safeRealpath(opts.cwd);
  if (isNonRepoEphemeral(canonicalCwd) || isBroadOrSensitiveDir(canonicalCwd)) return null;

  const stateDir = resolveStateDir(opts);
  const scope = deriveProjectScope(canonicalCwd);
  const scopedPath = compactMarkerPathForScope(stateDir, scope);
  const parsed = readSmallSafeJson(scopedPath, MAX_MARKER_BYTES);
  if (!parsed || typeof parsed.ts !== 'string' || typeof parsed.cwd !== 'string' || !parsed.cwd.trim()) {
    return null;
  }

  const tsMs = Date.parse(parsed.ts);
  const nowMs = typeof opts.now === 'number' ? opts.now : Date.now();
  const maxAgeMs = typeof opts.maxAgeMs === 'number' ? opts.maxAgeMs : COMPACT_FRESH_MS;
  if (!Number.isFinite(tsMs) || nowMs - tsMs > maxAgeMs || tsMs > nowMs + 60_000) return null;

  const markerCwd = safeRealpath(parsed.cwd);
  if (markerCwd !== canonicalCwd) return null;

  return {
    ts: new Date(tsMs).toISOString(),
    cwd: markerCwd,
    scope: sanitizeScope(parsed.scope, scope),
    source: sanitizeScope(parsed.source, 'compact'),
    ...(Number.isInteger(parsed.stepIndex) && parsed.stepIndex >= 0 ? { stepIndex: parsed.stepIndex } : {}),
  };
}

function buildActiveTaskSnippet(rawPrompt) {
  const cleaned = stripControlChars(rawPrompt, 150);
  if (!cleaned || cleaned.length < 8) return '';
  // Skip trivial acknowledgments / greetings so handoff stays high-signal
  if (/^(?:ok|okay|yes|no|thanks|thank you|hi|hello|chào|cảm ơn|được rồi|tiếp tục|làm đi)[!.\s?]*$/i.test(cleaned)) {
    return '';
  }
  return `[ActiveTask] ${cleaned}`.slice(0, 165);
}

function buildPostCompactRecoveryMessage(cwd, opts = {}) {
  const canonicalCwd = safeRealpath(cwd || process.cwd());
  const scope = deriveProjectScope(canonicalCwd);
  const memDir = resolveMemoryDir(opts);

  const lines = [
    `[Auto-Compact Handoff Restored] Context compacted (scope: ${sanitizeScope(scope, 'global')}) — Harness Kit v5.0 continuity reloaded automatically:`,
  ];

  // 1. Active cross-harness handoff (check both caller path & canonical realpath for macOS /var vs /private/var symmetry)
  const resolvedInputCwd = path.resolve(cwd || process.cwd());
  const handoff = loadHandoff(resolvedInputCwd, opts) || (canonicalCwd !== resolvedInputCwd ? loadHandoff(canonicalCwd, opts) : null);
  if (handoff && (handoff.branch || handoff.summary || handoff.nextSteps)) {
    const parts = [];
    if (handoff.branch) parts.push(`branch=${stripControlChars(handoff.branch, 50)}`);
    if (typeof handoff.dirtyCount === 'number' && Number.isFinite(handoff.dirtyCount)) {
      parts.push(`dirty=${Math.max(0, Math.floor(handoff.dirtyCount))}`);
    }
    if (handoff.summary) parts.push(`summary=${JSON.stringify(stripControlChars(handoff.summary, 150))}`);
    if (handoff.nextSteps) parts.push(`next=${JSON.stringify(stripControlChars(handoff.nextSteps, 150))}`);
    lines.push(`- Handoff (${stripControlChars(String(handoff.updatedAt || '').slice(0, 16), 20)}): ${parts.join(' | ')}`);
  }

  // 2. Unverified domain edits (Shift-Left continuity)
  if (opts.sessionId) {
    try {
      const dirty = getDirtyDomains(canonicalCwd, { sessionId: opts.sessionId, stateDir: opts.stateDir });
      if (dirty.length > 0) {
        const summary = dirty.slice(0, 3).map((d) => `${d.domain}(${d.fileCount}f -> \`${d.gateCmd}\`)`).join(', ');
        lines.push(`- Unverified edits: ${summary}`);
      }
    } catch {}
  }

  // 3. Top 3 active high-confidence / repeated lessons
  try {
    const lessons = readJsonlSafe(path.join(memDir, 'lessons.jsonl'));
    const topLessons = lessons
      .filter((l) => l && (l.scope === 'global' || l.scope === scope))
      .sort((a, b) => {
        const sA = (a.scope === scope ? 2 : 0) + (Number(a.confidence) || 3);
        const sB = (b.scope === scope ? 2 : 0) + (Number(b.confidence) || 3);
        return (sB - sA)
          || ((Number(b.hits) || 1) - (Number(a.hits) || 1))
          || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      })
      .slice(0, 3);
    if (topLessons.length > 0) {
      lines.push('- Active lessons (apply automatically):');
      for (const l of topLessons) {
        const enf = inferEnforcement(l);
        const hitsInt = Math.max(1, Math.floor(Number(l.hits) || 1));
        const confInt = Math.max(1, Math.min(5, Math.floor(Number(l.confidence) || 3)));
        const tag = enf ? `enforced:${enf}` : (hitsInt >= 2 ? `UNENFORCEDx${hitsInt}` : `c=${confInt}`);
        lines.push(`  * [${tag}] ${stripControlChars(l.trigger, 70)} -> ${stripControlChars(l.rule, 110)}`);
      }
    }
  } catch {}

  // 4. Core Autonomous Zero-Slash Law reminder
  lines.push(
    '- Continuity Law: Execute Zero-Slash Auto-Pipeline end-to-end without waiting for slash commands or "ok" (silent CLI recon for social URLs, real code 0 mock, Builder!=Breaker audit until PASS, fresh exit-0 proof).'
  );

  let out = lines.join('\n');
  if (out.length > MAX_RECOVERY_MSG_CHARS) {
    out = out.slice(0, MAX_RECOVERY_MSG_CHARS - 18).trimEnd() + '\n...(truncated)';
  }
  return out;
}

function dailyStampPathForScope(stateDir, scope) {
  return path.join(stateDir, `last-daily-improve-${sanitizeScope(scope, 'global')}.json`);
}

function stampDailyImprove(cwd, meta = {}, opts = {}) {
  try {
    const canonicalCwd = safeRealpath(cwd || process.cwd());
    if (isBroadOrSensitiveDir(canonicalCwd)) return null;
    const stateDir = resolveStateDir(opts);
    if (!fs.existsSync(stateDir)) fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const scope = deriveProjectScope(canonicalCwd);
    const stampPath = dailyStampPathForScope(stateDir, scope);
    try {
      if (fs.lstatSync(stampPath).isSymbolicLink()) return null;
    } catch {}
    const payload = {
      ts: new Date(typeof opts.now === 'number' ? opts.now : Date.now()).toISOString(),
      scope,
      actionCount: Number.isInteger(meta.actionCount) && meta.actionCount >= 0 ? meta.actionCount : 0,
    };
    writeFileAtomic(stampPath, JSON.stringify(payload, null, 2) + '\n', 0o600);
    return payload;
  } catch {
    return null;
  }
}

function buildDailyAutoImprovePulse(cwd, opts = {}) {
  const canonicalCwd = safeRealpath(cwd || process.cwd());
  const scope = deriveProjectScope(canonicalCwd);
  const memDir = resolveMemoryDir(opts);
  const stateDir = resolveStateDir(opts);
  const nowMs = typeof opts.now === 'number' ? opts.now : Date.now();
  const ttlMs = typeof opts.ttlMs === 'number' ? opts.ttlMs : DAILY_PULSE_TTL_MS;

  let repeatedUnenforcedCount = 0;
  try {
    const lessons = readJsonlSafe(path.join(memDir, 'lessons.jsonl'));
    for (const l of lessons) {
      if (!l || (l.scope !== 'global' && l.scope !== scope)) continue;
      if ((Number(l.hits) || 1) >= 2 && !inferEnforcement(l)) {
        repeatedUnenforcedCount++;
      }
    }
  } catch {}

  let recurringFailureCount = 0;
  try {
    const experiences = readJsonlSafe(path.join(memDir, 'experiences.jsonl'));
    const counts = new Map();
    for (const e of experiences) {
      if (!e || e.kind !== 'failure-dna' || e.ephemeral === true) continue;
      if (e.scope && e.scope !== 'global' && e.scope !== scope) continue;
      const key = stripControlChars(e.title || e.detail || '', 100).toLowerCase();
      if (!key) continue;
      const w = Number.isFinite(Number(e.resolutions)) && Number(e.resolutions) >= 1
        ? Math.floor(Number(e.resolutions))
        : 1;
      counts.set(key, (counts.get(key) || 0) + w);
    }
    for (const c of counts.values()) {
      if (c >= 2) recurringFailureCount++;
    }
  } catch {}

  const stampPath = dailyStampPathForScope(stateDir, scope);
  const stamp = readSmallSafeJson(stampPath, 4096);
  const stampTs = stamp && typeof stamp.ts === 'string' && stamp.scope === scope
    ? Date.parse(stamp.ts)
    : NaN;
  // Reject missing, stale (>ttlMs), or future-spoofed (>nowMs+60s) timestamps
  const dueDaily = !Number.isFinite(stampTs) || (nowMs - stampTs > ttlMs) || (stampTs > nowMs + 60_000);

  let line = '';
  if (repeatedUnenforcedCount > 0 || recurringFailureCount > 0) {
    line = `[Daily-Auto-Improve] ${repeatedUnenforcedCount} repeated (2x+) unenforced lesson(s), ${recurringFailureCount} recurring Failure DNA -> proactively run \`harness improve\` & encode into code/lint/hook/test (no slash needed).`;
  } else if (dueDaily) {
    line = '[Daily-Auto-Improve] 24h codebase hygiene & lesson-enforcement audit due -> run `harness improve` proactively during engineering work or wrap-up.';
  }

  return {
    repeatedUnenforcedCount,
    recurringFailureCount,
    dueDaily,
    line: line.slice(0, 220),
  };
}

module.exports = {
  PRE_COMPACT_PRESSURE_BYTES,
  PRE_COMPACT_PRESSURE_COOLDOWN_MS,
  KNOWN_RUNTIME_ENFORCERS,
  safeRealpath,
  isBroadOrSensitiveDir,
  readJsonlSafe,
  isAgentScratchDir,
  isNonRepoEphemeral,
  inferEnforcement,
  resolveEffectiveCwd,
  inspectTranscriptCompact,
  writeLastCompactMarker,
  readLastCompactMarker,
  buildActiveTaskSnippet,
  buildPostCompactRecoveryMessage,
  stampDailyImprove,
  buildDailyAutoImprovePulse,
};
