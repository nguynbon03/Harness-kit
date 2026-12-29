'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function stripFencedBlocks(md) {
  return md.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, '');
}

function stripProseCode(md) {
  return stripFencedBlocks(md).replace(/`[^`\n]+`/g, '');
}

function collectSkillFiles(rootDir = ROOT) {
  const files = [];
  for (const base of [path.join(rootDir, 'workflows'), path.join(rootDir, 'skills')]) {
    if (!fs.existsSync(base)) continue;
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'references' || e.name === '.git' || e.name === 'node_modules') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === 'SKILL.md') files.push(p);
      }
    })(base);
  }
  return files;
}

function collectAllMarkdown(dirs) {
  const files = [];
  for (const base of dirs) {
    if (!fs.existsSync(base)) continue;
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === '.git' || e.name === 'node_modules') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.md')) files.push(p);
      }
    })(base);
  }
  return files;
}

function verifySkillLinks(rootDir = ROOT) {
  const broken = [];
  const files = collectSkillFiles(rootDir);
  const re = /\[[^\]]*\]\(([^)#\s]+)(?:#[^)\s]*)?(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;

  for (const f of files) {
    const txt = stripProseCode(fs.readFileSync(f, 'utf8'));
    let m;
    while ((m = re.exec(txt)) !== null) {
      const target = m[1];
      if (/^(https?:|mailto:|file:|data:|javascript:|vscode:|tel:|#)/.test(target)) continue;
      const resolved = path.resolve(path.dirname(f), target);
      if (!fs.existsSync(resolved)) {
        broken.push(`${path.relative(rootDir, f)} -> ${target}`);
      }
    }
  }
  return { ok: broken.length === 0, checkedFiles: files.length, broken };
}

function verifyDeepReferences(rootDir = ROOT) {
  const broken = [];
  const vendorGstackRoot = fs.existsSync(path.join(rootDir, 'vendor', 'gstack'))
    ? fs.realpathSync(path.join(rootDir, 'vendor', 'gstack'))
    : path.resolve(rootDir, 'vendor', 'gstack');

  const deepMd = collectAllMarkdown([
    path.join(rootDir, 'workflows'),
    path.join(rootDir, 'skills', 'core'),
    path.join(rootDir, 'vendor', 'gstack'),
  ]);
  const domainMd = collectAllMarkdown([path.join(rootDir, 'skills', 'domains')]);

  const relLinkRe = /\[[^\]]+\]\(([^)#\s]+)(?:#[^)\s]*)?(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;
  // Deterministic: forbid ANY hardcoded host-dependent ~/.claude|codex|gemini/skills/* path in active prose (zero host-machine reliance)
  const hardcodedHomeSkillRe = /(?:~|\$HOME)\/\.(?:claude|codex|gemini)(?:\/config)?\/skills\/[a-zA-Z0-9._\/-]+/g;
  const gstackPathRe = /~\/\.harness-kit\/gstack\/([a-zA-Z0-9._\/-]+)/g;

  for (const f of deepMd) {
    const raw = fs.readFileSync(f, 'utf8');
    const relFile = path.relative(rootDir, f);
    const noFences = stripFencedBlocks(raw);
    const prose = stripProseCode(raw);

    for (const m of noFences.matchAll(hardcodedHomeSkillRe)) {
      const clean = m[0].replace(/[.,;:]+$/, '');
      broken.push(`HARDCODED_HOME_SKILL: ${relFile} -> ${clean}`);
    }

    for (const m of noFences.matchAll(gstackPathRe)) {
      const sub = m[1].replace(/[.,;:]+$/, '');
      if (sub === 'bin/' || sub === 'bin') continue;
      const candidate = path.resolve(vendorGstackRoot, sub);
      if (!candidate.startsWith(vendorGstackRoot + path.sep) || !fs.existsSync(candidate)) {
        broken.push(`MISSING_GSTACK_ASSET: ${relFile} -> ~/.harness-kit/gstack/${sub}`);
      } else {
        try {
          const real = fs.realpathSync(candidate);
          if (!real.startsWith(vendorGstackRoot + path.sep)) {
            broken.push(`ESCAPED_GSTACK_SYMLINK: ${relFile} -> ~/.harness-kit/gstack/${sub}`);
          }
        } catch {
          broken.push(`BROKEN_GSTACK_SYMLINK: ${relFile} -> ~/.harness-kit/gstack/${sub}`);
        }
      }
    }

    for (const m of prose.matchAll(relLinkRe)) {
      const tgt = m[1];
      if (/^(https?:|mailto:|file:|data:|javascript:|vscode:|tel:|#|\/)/.test(tgt)) continue;
      const resolved = path.resolve(path.dirname(f), tgt);
      if (!fs.existsSync(resolved)) {
        broken.push(`BROKEN_REL_LINK: ${relFile} -> ${tgt}`);
      }
    }
  }

  for (const f of domainMd) {
    const raw = fs.readFileSync(f, 'utf8');
    const relFile = path.relative(rootDir, f);
    const noFences = stripFencedBlocks(raw);
    for (const m of noFences.matchAll(hardcodedHomeSkillRe)) {
      const clean = m[0].replace(/[.,;:]+$/, '');
      broken.push(`HARDCODED_DOMAIN_HOME_SKILL: ${relFile} -> ${clean}`);
    }
    for (const m of noFences.matchAll(gstackPathRe)) {
      const sub = m[1].replace(/[.,;:]+$/, '');
      if (sub === 'bin/' || sub === 'bin') continue;
      const candidate = path.resolve(vendorGstackRoot, sub);
      if (!candidate.startsWith(vendorGstackRoot + path.sep) || !fs.existsSync(candidate)) {
        broken.push(`MISSING_DOMAIN_GSTACK_ASSET: ${relFile} -> ~/.harness-kit/gstack/${sub}`);
      }
    }
  }

  return {
    ok: broken.length === 0,
    checkedDeepFiles: deepMd.length,
    checkedDomainFiles: domainMd.length,
    broken: [...new Set(broken)],
  };
}

if (require.main === module) {
  const top = verifySkillLinks();
  const deep = verifyDeepReferences();
  if (top.ok && deep.ok) {
    console.log(`[PASS] Verified ${top.checkedFiles} SKILL.md entrypoints + ${deep.checkedDeepFiles} deep reference docs + ${deep.checkedDomainFiles} domain docs: 0 broken links, 0 hardcoded ~/.claude/skills paths.`);
    process.exit(0);
  } else {
    for (const b of top.broken) console.error(`[FAIL] Top-level link: ${b}`);
    for (const b of deep.broken) console.error(`[FAIL] Deep ref: ${b}`);
    process.exit(1);
  }
}

module.exports = { verifySkillLinks, verifyDeepReferences };
