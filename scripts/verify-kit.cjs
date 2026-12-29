'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MAX_SKILL_LINES = 80;
const BIDI_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/;

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
    if (m) {
      const val = m[2].trim().replace(/^["']|["']$/g, '');
      if (val === '>' || val === '|') return null;
      meta[m[1].trim()] = val;
    }
  }
  return meta;
}

function listSkillDirs(baseDir) {
  if (!fs.existsSync(baseDir)) return [];
  return fs.readdirSync(baseDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(baseDir, d.name, 'SKILL.md')))
    .map((d) => ({ name: d.name, file: path.join(baseDir, d.name, 'SKILL.md') }));
}

function verifyKit(rootDir = ROOT) {
  const errors = [];
  const seenNames = new Set();

  const buckets = [
    { label: 'workflow', dir: path.join(rootDir, 'workflows'), requireHarnessPrefix: true },
    { label: 'domain', dir: path.join(rootDir, 'skills', 'domains'), requireHarnessPrefix: true },
    { label: 'core-skill', dir: path.join(rootDir, 'skills', 'core'), requireHarnessPrefix: false },
  ];

  let skillCount = 0;
  for (const bucket of buckets) {
    for (const item of listSkillDirs(bucket.dir)) {
      skillCount++;
      const raw = fs.readFileSync(item.file, 'utf8');
      const lines = raw.split(/\r?\n/).length;
      if (lines > MAX_SKILL_LINES) {
        errors.push(`${bucket.label} ${item.name}: ${lines} lines exceeds ${MAX_SKILL_LINES}-line budget`);
      }
      if (BIDI_RE.test(raw)) {
        errors.push(`${bucket.label} ${item.name}: contains hidden Unicode bidi control characters`);
      }
      const fm = parseFrontmatter(raw);
      if (!fm || !fm.name || !fm.description) {
        errors.push(`${bucket.label} ${item.name}: missing or invalid frontmatter`);
        continue;
      }
      if (seenNames.has(fm.name)) {
        errors.push(`Duplicate skill/workflow name: "${fm.name}"`);
      }
      seenNames.add(fm.name);
      if (bucket.requireHarnessPrefix) {
        if (fm['user-invocable'] !== 'true') {
          errors.push(`${bucket.label} ${item.name}: must set user-invocable: true`);
        }
        if (!fm.name.startsWith('harness:')) {
          errors.push(`${bucket.label} ${item.name}: frontmatter name "${fm.name}" must start with "harness:"`);
        }
        if (!item.name.startsWith('harness-')) {
          errors.push(`${bucket.label} ${item.name}: directory name must start with "harness-"`);
        }
      }
    }
  }

  // Cross-check domains.json <-> skills/domains/harness-*
  const domainsManifestPath = path.join(rootDir, 'skills', 'domains', 'domains.json');
  if (!fs.existsSync(domainsManifestPath)) {
    errors.push('Missing skills/domains/domains.json');
  } else {
    try {
      const manifest = JSON.parse(fs.readFileSync(domainsManifestPath, 'utf8'));
      for (const [key, def] of Object.entries(manifest.domains || {})) {
        const skPath = path.join(rootDir, 'skills', 'domains', def.dir, 'SKILL.md');
        if (!fs.existsSync(skPath)) {
          errors.push(`domains.json "${key}" references missing "${def.dir}/SKILL.md"`);
        }
      }
    } catch (e) {
      errors.push(`Invalid domains.json: ${e.message}`);
    }
  }

  // Verify agents
  const agentsDir = path.join(rootDir, 'agents');
  let agentCount = 0;
  if (fs.existsSync(agentsDir)) {
    for (const f of fs.readdirSync(agentsDir).filter((x) => x.endsWith('.md'))) {
      agentCount++;
      const raw = fs.readFileSync(path.join(agentsDir, f), 'utf8');
      const fm = parseFrontmatter(raw);
      if (!fm || !fm.name || !fm.description) {
        errors.push(`agent ${f}: missing frontmatter name or description`);
      }
      if (BIDI_RE.test(raw)) {
        errors.push(`agent ${f}: contains hidden Unicode bidi control characters`);
      }
    }
  }

  // Verify CORE.md length <= 100 lines & no bidi chars
  const corePath = path.join(rootDir, 'rules', 'CORE.md');
  if (!fs.existsSync(corePath)) {
    errors.push('Missing rules/CORE.md');
  } else {
    const coreRaw = fs.readFileSync(corePath, 'utf8');
    const coreLines = coreRaw.split(/\r?\n/).length;
    if (coreLines > 100) {
      errors.push(`rules/CORE.md is ${coreLines} lines (must be <= 100 lines)`);
    }
    if (BIDI_RE.test(coreRaw)) {
      errors.push('rules/CORE.md contains hidden Unicode bidi control characters');
    }
  }

  return { ok: errors.length === 0, errors, skillCount, agentCount };
}

module.exports = { verifyKit, parseFrontmatter };
