/**
 * guard-fs-utils.mjs — Shared safe filesystem, O_NOFOLLOW bounded reader, and path-sanitization utilities
 * shared by capcut-draft-inspector.mjs, hyperframes-inspector.mjs, and capcut-hyperframes-guard.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';

export const CTRL_CHAR_RE = /[\x00-\x1f\x7f-\x9f]/;
const CTRL_CHAR_GLOBAL_RE = /[\x00-\x1f\x7f-\x9f]/g;

export function sanitizeForLog(value) {
  return String(value ?? '').replace(CTRL_CHAR_GLOBAL_RE, (ch) => `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

export function hasInvalidPathChars(p) {
  return typeof p !== 'string' || p.length === 0 || CTRL_CHAR_RE.test(p);
}

export function toPosixRel(rootPath, targetPath) {
  return path.relative(rootPath, targetPath).split(path.sep).join('/');
}

export function isWithinRoot(rootRealPath, candidatePath) {
  const rel = path.relative(rootRealPath, candidatePath);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function safeRealpath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return null;
  }
}

export function safeLstat(targetPath, findings = null, rel = null) {
  try {
    return fs.lstatSync(targetPath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
    if (findings) {
      findings.push({
        severity: 'FAIL',
        code: 'FS_ACCESS_ERROR',
        file: rel ? sanitizeForLog(rel) : undefined,
        message: `Unable to stat path: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
    return null;
  }
}

export function safeStat(targetPath) {
  try {
    return fs.statSync(targetPath);
  } catch {
    return null;
  }
}

export function safeReaddir(dirPath, findings, rel = '.') {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch (err) {
    findings.push({
      severity: 'FAIL',
      code: 'FS_ACCESS_ERROR',
      file: sanitizeForLog(rel),
      message: `Unable to read directory: ${err instanceof Error ? err.message : String(err)}`,
    });
    return null;
  }
}

/**
 * Open a regular file safely with O_NOFOLLOW (eliminating FIFO hangs, EISDIR crashes,
 * and intra-process symlink TOCTOU races) and read up to maxBytes to enforce size caps.
 */
export function readRegularFileBounded(filePath, maxBytes) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  let fd;
  try {
    fd = fs.openSync(filePath, flags);
  } catch (err) {
    if (err && (err.code === 'ELOOP' || err.code === 'EMLINK')) {
      return { ok: false, code: 'SYMLINK_DISALLOWED', message: 'Refused to open symlink via O_NOFOLLOW.' };
    }
    if (err && (err.code === 'EISDIR' || err.code === 'EINVAL')) {
      return { ok: false, code: 'NON_REGULAR_FILE', message: 'Target is a directory or non-regular file.' };
    }
    return {
      ok: false,
      code: 'FS_ACCESS_ERROR',
      message: `Unable to open file: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      return { ok: false, code: 'NON_REGULAR_FILE', message: 'Target is not a regular file (directory, FIFO, or device).' };
    }
    if (st.size > maxBytes) {
      return { ok: false, code: 'OVERSIZED_FILE', message: `File exceeds ${maxBytes} bytes safety limit.` };
    }

    const chunks = [];
    let total = 0;
    const chunkSize = Math.min(65536, Math.max(4096, st.size || 4096));
    const buf = Buffer.allocUnsafe(chunkSize);
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      total += n;
      if (total > maxBytes) {
        return { ok: false, code: 'OVERSIZED_FILE', message: `File stream exceeded ${maxBytes} bytes safety limit.` };
      }
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    return { ok: true, buffer: Buffer.concat(chunks, total), mtimeMs: st.mtimeMs, size: total };
  } catch (err) {
    return {
      ok: false,
      code: 'FS_ACCESS_ERROR',
      message: `Unable to read file: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    fs.closeSync(fd);
  }
}
