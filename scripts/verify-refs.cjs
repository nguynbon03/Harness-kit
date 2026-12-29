'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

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

function verifySkillLinks(rootDir = ROOT) {
  const broken = [];
  const files = collectSkillFiles(rootDir);
  const re = /\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g;

  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = re.exec(txt)) !== null) {
      const target = m[1];
      if (/^(https?:|mailto:|file:|#)/.test(target)) continue;
      const resolved = path.resolve(path.dirname(f), target);
      if (!fs.existsSync(resolved)) {
        broken.push(`${path.relative(rootDir, f)} -> ${target}`);
      }
    }
  }
  return { ok: broken.length === 0, checkedFiles: files.length, broken };
}

if (require.main === module) {
  const res = verifySkillLinks();
  if (res.ok) {
    console.log(`[PASS] Verified ${res.checkedFiles} SKILL.md entrypoints: 0 broken links.`);
    process.exit(0);
  } else {
    for (const b of res.broken) console.error(`[FAIL] Broken link: ${b}`);
    process.exit(1);
  }
}

module.exports = { verifySkillLinks };
