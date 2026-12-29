#!/usr/bin/env node
/**
 * capcut-hyperframes-guard.mjs — Deterministic Safety, Determinism & Security Guard
 * for CapCut/JianYing JSON Hybrid drafts and HeyGen HyperFrames HTML/CSS/GSAP video compositions.
 *
 * Modes:
 *   node capcut-hyperframes-guard.mjs --capcut <draftDir> [--json]
 *   node capcut-hyperframes-guard.mjs --hyperframes <projectDir> [--json]
 *   node capcut-hyperframes-guard.mjs --self-check
 *
 * Exit codes:
 *   0 = PASS (no blocking findings)
 *   1 = FAIL (one or more blocking security, corruption, or determinism findings)
 *   2 = USAGE / INVALID CLI ARGUMENTS
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sanitizeForLog, hasInvalidPathChars, toPosixRel, isWithinRoot, safeRealpath } from './guard-fs-utils.mjs';
import { inspectDraftJsonBytes, inspectCapcutDraftDir } from './capcut-draft-inspector.mjs';
import { HYPERFRAMES_RULES, inspectHyperframesDir } from './hyperframes-inspector.mjs';

export {
  sanitizeForLog,
  hasInvalidPathChars,
  toPosixRel,
  isWithinRoot,
  inspectDraftJsonBytes,
  inspectCapcutDraftDir,
  inspectHyperframesDir,
};

function runSelfCheck() {
  const enc = inspectDraftJsonBytes(Buffer.from([0x00, 0x01, 0x02]));
  if (enc.ok || enc.code !== 'ENCRYPTED_OR_BINARY_DRAFT') {
    console.error('FAIL: self-check failed encrypted-draft detection');
    return 1;
  }
  const okDraft = inspectDraftJsonBytes(Buffer.from('{"tracks":[],"materials":{}}', 'utf8'));
  if (!okDraft.ok || HYPERFRAMES_RULES.length < 8) {
    console.error('FAIL: self-check failed valid-draft or rule-table check');
    return 1;
  }
  console.log('PASS: capcut-hyperframes-guard.mjs ready (CapCut JSON safety + HyperFrames security/determinism guard)');
  return 0;
}

function runCli(argv) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    console.log('Usage: node capcut-hyperframes-guard.mjs (--capcut <draftDir> | --hyperframes <projectDir> | --self-check | --help) [--json]');
    return 0;
  }
  if (argv.length === 1 && argv[0] === '--self-check') return runSelfCheck();

  let mode = null;
  let target = null;
  let asJson = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      asJson = true;
    } else if (arg === '--capcut' || arg === '--hyperframes') {
      if (mode !== null || i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
        console.error('Usage: node capcut-hyperframes-guard.mjs (--capcut <draftDir> | --hyperframes <projectDir> | --self-check) [--json]');
        return 2;
      }
      mode = arg === '--capcut' ? 'capcut' : 'hyperframes';
      target = argv[i + 1];
      i += 1;
    } else {
      console.error(`Error: unexpected argument "${sanitizeForLog(arg)}".`);
      console.error('Usage: node capcut-hyperframes-guard.mjs (--capcut <draftDir> | --hyperframes <projectDir> | --self-check) [--json]');
      return 2;
    }
  }

  if (!mode || !target) {
    console.error('Usage: node capcut-hyperframes-guard.mjs (--capcut <draftDir> | --hyperframes <projectDir> | --self-check) [--json]');
    return 2;
  }

  const result = mode === 'capcut' ? inspectCapcutDraftDir(target) : inspectHyperframesDir(target);

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const label = result.meta.mode === 'capcut' ? 'CapCut Draft Guard' : 'HyperFrames Guard';
    console.log(`[${label}] ${result.ok ? 'PASS' : 'FAIL'} (${result.findings.length} error(s), ${result.warnings.length} warning(s))`);
    for (const f of result.findings) {
      const loc = f.file ? `${sanitizeForLog(f.file)}${f.line ? `:${f.line}` : ''} ` : '';
      console.error(`  FAIL [${f.code}] ${loc}${sanitizeForLog(f.message)}`);
    }
    for (const w of result.warnings) {
      const loc = w.file ? `${sanitizeForLog(w.file)} ` : '';
      console.log(`  WARN [${w.code}] ${loc}${sanitizeForLog(w.message)}`);
    }
  }

  return result.ok ? 0 : 1;
}

const entryRealPath = process.argv[1] ? safeRealpath(path.resolve(process.argv[1])) : null;
const isMain = Boolean(entryRealPath && import.meta.url === pathToFileURL(entryRealPath).href);
if (isMain) {
  process.exit(runCli(process.argv.slice(2)));
}
