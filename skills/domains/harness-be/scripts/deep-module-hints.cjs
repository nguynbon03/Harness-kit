#!/usr/bin/env node
/**
 * deep-module-hints.cjs — Non-blocking WARN advisories (R6a/R6b/R6c) for shallow pass-throughs,
 * hypothetical 1-adapter interfaces, and tiny single-use file fragmentation.
 */
const fs = require('node:fs');
const path = require('node:path');

const ADAPTER_OR_BARREL_RE = /(?:^|\/)(?:adapters?|infra|infrastructure|di|composition|index)\b|\.d\.ts$/i;
const SIMPLE_RETURN_RE = /(?:^|\n)\s*(?:export\s+(?:async\s+)?)?(?:function\s+[a-zA-Z0-9_]+\s*|const\s+[a-zA-Z0-9_]+\s*=\s*(?:async\s*)?|(?:async\s+)?[a-zA-Z0-9_]+\s*)\(([^)]*)\)[^{]*\{\s*return\s+(?:await\s+)?(?:[a-zA-Z0-9_]+\.)*[a-zA-Z0-9_]+\(([^)]*)\);?\s*\}/g;
const INTERFACE_DECL_RE = /\b(?:export\s+)?interface\s+(I?[A-Z][A-Za-z0-9_]*)\b/g;
const ABSTRACT_CLASS_RE = /\b(?:export\s+)?abstract\s+class\s+([A-Z][A-Za-z0-9_]*)\b/g;
const CLASS_PY_ABSTRACT_RE = /^\s*class\s+([A-Z][A-Za-z0-9_]*)\s*\(\s*(?:Protocol|ABC)\s*\)/gm;

function normalizeParams(raw) {
  return String(raw || '').split(',').map((s) => s.trim().split(/[:=]/)[0].replace(/^\.\.\./, '').trim()).filter(Boolean).join(',');
}

function countModuleImports(files, rootDir) {
  const counts = new Map();
  const contentCache = new Map();
  for (const fp of files) {
    try { contentCache.set(fp, fs.readFileSync(fp, 'utf8')); } catch { continue; }
  }
  const stemToPaths = new Map();
  for (const fp of files) {
    const noExt = path.relative(rootDir, fp).replace(/\\/g, '/').replace(/\.[a-z0-9]+$/i, '');
    stemToPaths.set(noExt, fp);
  }
  for (const [fp, src] of contentCache.entries()) {
    const dirRel = path.relative(rootDir, path.dirname(fp)).replace(/\\/g, '/');
    for (const m of src.matchAll(/(?:from\s+['"]|require\(\s*['"])(\.[^'"]+)['"]/g)) {
      const joined = path.posix.normalize(dirRel ? `${dirRel}/${m[1]}` : m[1]).replace(/\.[a-z0-9]+$/i, '');
      const target = stemToPaths.get(joined);
      if (target && target !== fp) counts.set(target, (counts.get(target) || 0) + 1);
    }
  }
  return { counts, contentCache };
}

function scanDeepModuleAdvisories({ files, rootDir }) {
  const advisories = [];
  const { counts: importCounts, contentCache } = countModuleImports(files, rootDir);
  const nonTestFiles = [];
  const allCodeFiles = [];
  const testContents = [];

  for (const fp of files) {
    const rel = path.relative(rootDir, fp).replace(/\\/g, '/');
    const isTest = /(?:^|\/)(?:test|tests|__tests__|__mocks__|fixtures)\/|\.(?:test|spec|e2e)\.[a-z0-9]+$/i.test(rel);
    const src = contentCache.get(fp) || '';
    allCodeFiles.push({ fp, rel, src, isTest });
    if (isTest) { testContents.push(src); continue; }
    nonTestFiles.push({ fp, rel, src });
  }

  const allNonTestSrc = nonTestFiles
    .map((f) => f.src)
    .join('\n')
    .replace(/\bclass\s+[^{\n]+/g, (hdr) => {
      let prev;
      let cur = hdr;
      do { prev = cur; cur = cur.replace(/<[^<>]*>/g, ''); } while (cur !== prev);
      return cur;
    });
  const allTestSrc = testContents.join('\n');
  let tinySingleUse = 0;

  for (const { fp, rel, src } of nonTestFiles) {
    const lineCount = src.split(/\r?\n/).length;
    // R6a_PASSTHROUGH
    if (!ADAPTER_OR_BARREL_RE.test(rel)) {
      const fnTotal = (src.match(/\b(?:function\s+[a-zA-Z0-9_]+|=>\s*\{)/g) || []).length;
      let passCount = 0;
      for (const m of src.matchAll(SIMPLE_RETURN_RE)) {
        const p1 = normalizeParams(m[1]);
        const p2 = normalizeParams(m[2]);
        if (p1 && p1 === p2) passCount += 1;
      }
      if (passCount >= 3 || (fnTotal >= 2 && passCount / fnTotal >= 0.5)) {
        advisories.push({
          rule: 'R6a_PASSTHROUGH',
          severity: 'WARN',
          location: `${rel}:1`,
          message: `Detected ${passCount} shallow pass-through wrapper(s) forwarding identical arguments.`,
          remediation: 'Apply the deletion test: inline pass-throughs or deepen into a module that hides real complexity.',
        });
      }
    }

    // R6b_HYPOTHETICAL_SEAM (only concrete class implements/extends counts as an implementer, never `interface B extends A`; handles generic TS classes)
    for (const re of [INTERFACE_DECL_RE, ABSTRACT_CLASS_RE, CLASS_PY_ABSTRACT_RE]) {
      for (const m of src.matchAll(re)) {
        const sym = m[1];
        const safeSym = sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const implMatches = (
          allNonTestSrc.match(
            new RegExp(`\\bclass\\s+\\w+[^\\n{]*\\b(?:implements|extends)\\b[^\\n{]*\\b${safeSym}\\b|\\bclass\\s+\\w+\\([^)\\n]*\\b${safeSym}\\b`, 'g')
          ) || []
        ).length;
        const testRefs = new RegExp(`\\b${safeSym}\\b`).test(allTestSrc);
        if (implMatches === 1 && !testRefs) {
          advisories.push({
            rule: 'R6b_HYPOTHETICAL_SEAM',
            severity: 'WARN',
            location: `${rel}:1`,
            message: `Interface/Protocol "${sym}" has 1 implementer and 0 test references (hypothetical seam).`,
            remediation: 'Keep internal until >=2 adapters exist (prod + in-memory test fake count as 2).',
          });
        }
      }
    }

    // R6c_TINY_SINGLE_USE
    const exportsCount = (src.match(/\bexport\s+(?:default|function|const|class|type|interface)\b|module\.exports\b/g) || []).length;
    if (
      !ADAPTER_OR_BARREL_RE.test(rel) &&
      !/types?\.[a-z]+$/i.test(rel) &&
      lineCount < 30 &&
      exportsCount === 1 &&
      (importCounts.get(fp) || 0) === 1
    ) {
      tinySingleUse += 1;
    }
  }

  // R6d_DEEP_MODULE_INTERNAL_IMPORT across non-test files and packages/<pkg>/tests/* (relative & @scope/pkg/(lib|internal)/* aliases)
  for (const { rel, src, isTest } of allCodeFiles) {
    const callerPkgMatch = rel.match(/(?:^|\/)packages\/([^/]+)\//);
    const callerPkg = callerPkgMatch ? callerPkgMatch[1] : '';
    if (isTest && !callerPkg) continue;
    const isCallerPkgTest = Boolean(
      callerPkg &&
      (rel.includes(`packages/${callerPkg}/tests/`) || rel.includes(`packages/${callerPkg}/__tests__/`))
    );
    for (const imp of src.matchAll(/(?:from\s+['"]|require\(\s*['"])([^'"]+)['"]/g)) {
      const spec = imp[1];
      const line = src.slice(0, imp.index).split('\n').length;
      if (spec.startsWith('.')) {
        const resolvedImp = path.posix.normalize(path.posix.dirname(rel) === '.' ? spec : `${path.posix.dirname(rel)}/${spec}`);
        const tm = resolvedImp.match(/(?:^|\/)packages\/([^/]+)\/(lib|internal|internals)\//);
        if (tm && (tm[1] !== callerPkg || isCallerPkgTest)) {
          advisories.push({
            rule: 'R6d_DEEP_MODULE_INTERNAL_IMPORT',
            severity: 'WARN',
            location: `${rel}:${line}`,
            message: `Deep import into private subfolder "${resolvedImp}" bypasses package "${tm[1]}" root entry point.`,
            remediation: 'Import only from the package root entry points (index.ts, client.ts, etc.) and keep lib/ private.',
          });
        }
      } else {
        const aliasMatch = spec.match(/^@[^/]+\/([^/]+)\/(lib|internal|internals)\//);
        if (aliasMatch && (aliasMatch[1] !== callerPkg || isCallerPkgTest)) {
          advisories.push({
            rule: 'R6d_DEEP_MODULE_INTERNAL_IMPORT',
            severity: 'WARN',
            location: `${rel}:${line}`,
            message: `Deep alias import "${spec}" bypasses package "${aliasMatch[1]}" root entry point.`,
            remediation: 'Import only from the package root entry points (index.ts, client.ts, etc.) and keep lib/ private.',
          });
        }
      }
    }
  }

  const ratio = nonTestFiles.length > 0 ? tinySingleUse / nonTestFiles.length : 0;
  if (nonTestFiles.length >= 4 && ratio > 0.2) {
    advisories.push({
      rule: 'R6c_TINY_SINGLE_USE',
      severity: 'WARN',
      location: 'repo:1',
      message: `High fragmentation: singleUseTinyModules=${tinySingleUse}/${nonTestFiles.length} (${Math.round(ratio * 100)}% > 20%).`,
      remediation: 'Merge single-use tiny modules back into their parent deep module unless they cross a real seam.',
    });
  }
  return { advisories, metrics: { singleUseTinyModules: tinySingleUse, nonTestFiles: nonTestFiles.length } };
}

module.exports = { scanDeepModuleAdvisories };
