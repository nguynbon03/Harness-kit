/**
 * capcut-draft-inspector.mjs — Deterministic CapCut / JianYing JSON Hybrid draft validator.
 */

import path from 'node:path';
import {
  CTRL_CHAR_RE,
  sanitizeForLog,
  hasInvalidPathChars,
  toPosixRel,
  isWithinRoot,
  safeRealpath,
  safeLstat,
  safeStat,
  safeReaddir,
  readRegularFileBounded,
} from './guard-fs-utils.mjs';

const MAX_CAPCUT_JSON_BYTES = 50 * 1024 * 1024;
const BACKUP_FILE_RE = /^(?:template(?:-\d+)?\.tmp|draft_(?:content|info)\.json(?:\.[A-Za-z0-9_.-]+)?\.bak)$/i;
const FATAL_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

export function inspectDraftJsonBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return { ok: false, code: 'ZERO_BYTE_CORRUPT', message: 'Draft JSON is 0 bytes (likely crash corruption).' };
  }

  const sampleLen = Math.min(buf.length, 512);
  let controlBytes = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const b = buf[i];
    if (b === 0x00) {
      return {
        ok: false,
        code: 'ENCRYPTED_OR_BINARY_DRAFT',
        message: 'Binary NUL byte detected (likely JianYing v6.0+ AES-encrypted draft; refusing mutation).',
      };
    }
    if (b < 0x09 || (b > 0x0d && b < 0x20)) controlBytes += 1;
  }
  if (controlBytes / sampleLen > 0.05) {
    return {
      ok: false,
      code: 'ENCRYPTED_OR_BINARY_DRAFT',
      message: 'High control-byte density detected (likely encrypted binary draft; refusing mutation).',
    };
  }

  let decoded;
  try {
    decoded = FATAL_UTF8_DECODER.decode(buf);
  } catch {
    return {
      ok: false,
      code: 'ENCRYPTED_OR_BINARY_DRAFT',
      message: 'Invalid UTF-8 byte sequence detected (likely encrypted or binary-corrupted draft).',
    };
  }

  const text = decoded.replace(/^\uFEFF/, '').trimStart();
  if (text.length === 0) {
    return { ok: false, code: 'ZERO_BYTE_CORRUPT', message: 'Draft JSON contains only whitespace (likely truncated/corrupted).' };
  }
  if (!text.startsWith('{')) {
    return {
      ok: false,
      code: 'ENCRYPTED_OR_BINARY_DRAFT',
      message: 'Draft file does not start with JSON object "{" (possibly encrypted or base64/binary wrapped).',
    };
  }

  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, code: 'INVALID_DRAFT_SCHEMA', message: 'Parsed draft root is not a JSON object.' };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    return {
      ok: false,
      code: 'MALFORMED_JSON',
      message: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function collectRecoverySnapshots(dirPath, rootRealPath, findings, snapshotsOut) {
  const entries = safeReaddir(dirPath, findings, toPosixRel(rootRealPath, dirPath) || '.');
  if (!entries) return;
  for (const entry of entries) {
    if (!BACKUP_FILE_RE.test(entry.name)) continue;
    const full = path.join(dirPath, entry.name);
    const rel = toPosixRel(rootRealPath, full);
    if (entry.isSymbolicLink()) {
      findings.push({
        severity: 'FAIL',
        code: 'SYMLINK_ESCAPE',
        file: sanitizeForLog(rel),
        message: `Backup snapshot ${sanitizeForLog(rel)} is a symlink; refusing unsafe backup path.`,
      });
      continue;
    }
    if (entry.isFile()) {
      const st = safeLstat(full, findings, rel);
      if (st && st.size > 0) snapshotsOut.push(rel);
    }
  }
}

function findNestedTimelineDrafts(rootRealPath, findings, snapshotsOut) {
  const timelinesDir = path.join(rootRealPath, 'Timelines');
  const tlLstat = safeLstat(timelinesDir, findings, 'Timelines');
  if (!tlLstat) return [];
  if (tlLstat.isSymbolicLink()) {
    findings.push({
      severity: 'FAIL',
      code: 'SYMLINK_ESCAPE',
      file: 'Timelines',
      message: 'Timelines directory is a symlink; refusing symlink traversal inside CapCut draft.',
    });
    return [];
  }
  if (!tlLstat.isDirectory()) return [];

  const entries = safeReaddir(timelinesDir, findings, 'Timelines');
  if (!entries) return [];

  const found = [];
  for (const entry of entries) {
    const subDir = path.join(timelinesDir, entry.name);
    const subRel = toPosixRel(rootRealPath, subDir);
    if (CTRL_CHAR_RE.test(entry.name)) {
      findings.push({
        severity: 'FAIL',
        code: 'INVALID_PATH',
        file: sanitizeForLog(subRel),
        message: 'Nested timeline folder name contains control characters.',
      });
      continue;
    }
    if (entry.isSymbolicLink()) {
      findings.push({
        severity: 'FAIL',
        code: 'SYMLINK_ESCAPE',
        file: sanitizeForLog(subRel),
        message: `Nested timeline folder ${sanitizeForLog(subRel)} is a symlink; refusing mutation.`,
      });
      continue;
    }
    if (!entry.isDirectory()) continue;

    collectRecoverySnapshots(subDir, rootRealPath, findings, snapshotsOut);

    for (const candidate of ['draft_info.json', 'draft_content.json']) {
      const full = path.join(subDir, candidate);
      const rel = toPosixRel(rootRealPath, full);
      const st = safeLstat(full, findings, rel);
      if (!st) continue;
      if (st.isSymbolicLink()) {
        findings.push({
          severity: 'FAIL',
          code: 'SYMLINK_ESCAPE',
          file: sanitizeForLog(rel),
          message: `Nested draft ${sanitizeForLog(rel)} is a symlink; refusing mutation.`,
        });
        continue;
      }
      if (!st.isFile()) {
        findings.push({
          severity: 'FAIL',
          code: 'NON_REGULAR_FILE',
          file: sanitizeForLog(rel),
          message: `Nested draft ${sanitizeForLog(rel)} is not a regular file.`,
        });
        continue;
      }
      found.push({ path: full, rel, mtimeMs: st.mtimeMs });
    }
  }
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function inspectCapcutDraftDir(draftDirInput) {
  const findings = [];
  const warnings = [];
  const meta = {
    mode: 'capcut',
    draftDir: sanitizeForLog(draftDirInput),
    activeTarget: null,
    appVersion: null,
    newVersion: null,
    recoverySnapshots: [],
    nestedTimelines: [],
  };

  if (hasInvalidPathChars(draftDirInput)) {
    findings.push({ severity: 'FAIL', code: 'INVALID_PATH', message: 'Path is empty or contains control characters.' });
    return { ok: false, findings, warnings, meta };
  }

  const rootRealPath = safeRealpath(path.resolve(draftDirInput));
  const rootStat = rootRealPath ? safeStat(rootRealPath) : null;
  if (!rootRealPath || !rootStat || !rootStat.isDirectory()) {
    findings.push({
      severity: 'FAIL',
      code: 'MISSING_DRAFT_DIR',
      message: `Draft directory not found: ${sanitizeForLog(draftDirInput)}`,
    });
    return { ok: false, findings, warnings, meta };
  }

  collectRecoverySnapshots(rootRealPath, rootRealPath, findings, meta.recoverySnapshots);

  const rootCandidates = [];
  for (const name of ['draft_content.json', 'draft_info.json']) {
    const full = path.join(rootRealPath, name);
    const lst = safeLstat(full, findings, name);
    if (!lst) continue;
    if (lst.isSymbolicLink()) {
      const targetReal = safeRealpath(full);
      const escapes = !targetReal || !isWithinRoot(rootRealPath, targetReal);
      findings.push({
        severity: 'FAIL',
        code: escapes ? 'SYMLINK_ESCAPE' : 'SYMLINK_DISALLOWED',
        file: name,
        message: escapes
          ? `${name} is a broken or escaping symlink outside the draft directory root.`
          : `${name} is a symlink inside draft root; refusing mutation on symlinked draft JSON.`,
      });
      continue;
    }
    if (!lst.isFile()) {
      findings.push({
        severity: 'FAIL',
        code: 'NON_REGULAR_FILE',
        file: name,
        message: `${name} is not a regular file (directory, FIFO, or device).`,
      });
      continue;
    }
    rootCandidates.push({ rel: name, full, isNested: false, mtimeMs: lst.mtimeMs });
  }

  const nestedTimelines = findNestedTimelineDrafts(rootRealPath, findings, meta.recoverySnapshots);
  meta.nestedTimelines = nestedTimelines.map((t) => t.rel);

  if (rootCandidates.length === 0 && nestedTimelines.length === 0) {
    if (findings.length === 0) {
      findings.push({
        severity: 'FAIL',
        code: 'NO_DRAFT_JSON_FOUND',
        message: 'Neither root draft_content.json/draft_info.json nor Timelines/<id>/draft_info.json exists.',
      });
    }
    return { ok: false, findings, warnings, meta };
  }

  const filesToInspect = [
    ...rootCandidates,
    ...nestedTimelines.map((nt) => ({ rel: nt.rel, full: nt.path, isNested: true, mtimeMs: nt.mtimeMs })),
  ];

  if (nestedTimelines.length > 0 && rootCandidates.length > 0) {
    const newestNested = nestedTimelines[0];
    const rootPrimary = rootCandidates[0];
    meta.activeTarget = newestNested.rel;
    if (newestNested.mtimeMs > rootPrimary.mtimeMs + 1000) {
      findings.push({
        severity: 'FAIL',
        code: 'NESTED_TIMELINE_DRIFT',
        file: sanitizeForLog(newestNested.rel),
        message: `Newer active timeline exists at ${sanitizeForLog(newestNested.rel)}; mutating root ${rootPrimary.rel} will be silently ignored on CapCut load.`,
      });
    } else {
      warnings.push({
        severity: 'WARN',
        code: 'NESTED_TIMELINE_PRESENT',
        file: sanitizeForLog(newestNested.rel),
        message: `Nested timeline detected at ${sanitizeForLog(newestNested.rel)}; target nested timeline and keep atomic .bak backup.`,
      });
    }
  } else if (filesToInspect.length > 0) {
    meta.activeTarget = filesToInspect[0].rel;
  }

  for (const item of filesToInspect) {
    const readRes = readRegularFileBounded(item.full, MAX_CAPCUT_JSON_BYTES);
    if (!readRes.ok) {
      findings.push({
        severity: 'FAIL',
        code: readRes.code === 'OVERSIZED_FILE' ? 'OVERSIZED_DRAFT_JSON' : readRes.code,
        file: sanitizeForLog(item.rel),
        message: readRes.message,
      });
      continue;
    }

    const parsedRes = inspectDraftJsonBytes(readRes.buffer);
    if (!parsedRes.ok) {
      const recoveryHint =
        parsedRes.code === 'ZERO_BYTE_CORRUPT' && meta.recoverySnapshots.length > 0
          ? ` Recovery snapshots found: ${meta.recoverySnapshots.join(', ')}.`
          : '';
      findings.push({
        severity: 'FAIL',
        code: parsedRes.code,
        file: sanitizeForLog(item.rel),
        message: `${parsedRes.message}${recoveryHint}`,
      });
      continue;
    }

    const data = parsedRes.data;
    const detectedAppVersion =
      (typeof data.app_version === 'string' && data.app_version) ||
      (typeof data.last_modified_platform?.app_version === 'string' && data.last_modified_platform.app_version) ||
      (typeof data.platform?.app_version === 'string' && data.platform.app_version) ||
      null;
    if (detectedAppVersion && !meta.appVersion) meta.appVersion = detectedAppVersion;
    if (typeof data.new_version === 'string' && !meta.newVersion) meta.newVersion = data.new_version;

    if (!Array.isArray(data.tracks)) {
      findings.push({
        severity: 'FAIL',
        code: 'MISSING_TRACKS_ARRAY',
        file: sanitizeForLog(item.rel),
        message: `${sanitizeForLog(item.rel)} is missing required top-level "tracks" array.`,
      });
    }
    if (!data.materials || typeof data.materials !== 'object' || Array.isArray(data.materials)) {
      findings.push({
        severity: 'FAIL',
        code: 'MISSING_MATERIALS_OBJECT',
        file: sanitizeForLog(item.rel),
        message: `${sanitizeForLog(item.rel)} is missing required top-level "materials" object.`,
      });
    }
  }

  if (meta.recoverySnapshots.length === 0) {
    warnings.push({
      severity: 'WARN',
      code: 'NO_BACKUP_SNAPSHOT',
      message: 'No non-empty .bak or template.tmp backup found; create an atomic .bak copy before mutating draft JSON.',
    });
  }

  return { ok: findings.length === 0, findings, warnings, meta };
}
