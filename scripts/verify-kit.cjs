'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MAX_SKILL_LINES = 80;
const MAX_DESCRIPTION_CHARS = 200;
const MAX_LAYER1_DESC_CHARS = 8000;
const BIDI_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/;
const STALE_UNPREFIXED_CMD_RE = /(^|[\s(`"'[*|,;>])\/(init|research|grill|spec|plan|build|fix|review|ship|retro|absorb)\b(?!(?:\/|[.-][a-zA-Z0-9_]))/g;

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

function scanStaleUnprefixedCommands(filePath, relLabel, errors) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Ignore URLs and git/filepath contexts
    const stripped = line.replace(/https?:\/\/\S+/g, '').replace(/file:\/\/\S+/g, '');
    for (const m of stripped.matchAll(STALE_UNPREFIXED_CMD_RE)) {
      errors.push(`Stale unprefixed command "/${m[2]}" in ${relLabel}:${i + 1} (must use /harness:${m[2]})`);
    }
  }
}

function verifyKit(rootDir = ROOT) {
  const errors = [];
  const seenNames = new Set();

  const buckets = [
    { label: 'workflow', dir: path.join(rootDir, 'workflows'), requireHarnessPrefix: true, requireRefs: false },
    { label: 'domain', dir: path.join(rootDir, 'skills', 'domains'), requireHarnessPrefix: true, requireRefs: true },
    { label: 'core-skill', dir: path.join(rootDir, 'skills', 'core'), requireHarnessPrefix: false, requireRefs: false },
  ];

  let skillCount = 0;
  let layer1Chars = 0;
  const diskDomainDirs = new Set();

  for (const bucket of buckets) {
    for (const item of listSkillDirs(bucket.dir)) {
      skillCount++;
      if (bucket.label === 'domain') diskDomainDirs.add(item.name);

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
      if (fm.description.length > MAX_DESCRIPTION_CHARS) {
        errors.push(`${bucket.label} ${item.name}: description is ${fm.description.length} chars (max ${MAX_DESCRIPTION_CHARS})`);
      }
      if (fm['disable-model-invocation'] !== 'true') {
        layer1Chars += fm.description.length;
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
      if (bucket.requireRefs) {
        const refsDir = path.join(path.dirname(item.file), 'references');
        if (!fs.existsSync(refsDir)) {
          errors.push(`domain ${item.name}: missing references/ directory`);
        }
      }
      const relPath = path.relative(rootDir, item.file);
      scanStaleUnprefixedCommands(item.file, relPath, errors);
    }
  }

  if (layer1Chars > MAX_LAYER1_DESC_CHARS) {
    errors.push(`Layer-1 active description budget exceeded: ${layer1Chars} chars (max ${MAX_LAYER1_DESC_CHARS})`);
  }

  // Bidirectional cross-check domains.json <-> skills/domains/harness-*
  const domainsManifestPath = path.join(rootDir, 'skills', 'domains', 'domains.json');
  if (!fs.existsSync(domainsManifestPath)) {
    errors.push('Missing skills/domains/domains.json');
  } else {
    try {
      const manifest = JSON.parse(fs.readFileSync(domainsManifestPath, 'utf8'));
      const manifestDirs = new Set();
      for (const [key, def] of Object.entries(manifest.domains || {})) {
        manifestDirs.add(def.dir);
        const skPath = path.join(rootDir, 'skills', 'domains', def.dir, 'SKILL.md');
        if (!fs.existsSync(skPath)) {
          errors.push(`domains.json "${key}" references missing "${def.dir}/SKILL.md"`);
        }
      }
      for (const d of diskDomainDirs) {
        if (!manifestDirs.has(d)) {
          errors.push(`Domain directory "${d}" on disk is missing from domains.json`);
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
      scanStaleUnprefixedCommands(path.join(agentsDir, f), `agents/${f}`, errors);
    }
  }

  // Verify CORE.md length <= 100 lines & no bidi chars & no stale prefixes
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
    scanStaleUnprefixedCommands(corePath, 'rules/CORE.md', errors);
  }

  // Scan top-level docs, hooks, and adapters for stale unprefixed commands
  for (const rel of [
    'README.md',
    'hooks/session-start.cjs',
    'adapters/antigravity/tools.md',
    'adapters/claude-code/tools.md',
    'adapters/codex/tools.md',
  ]) {
    scanStaleUnprefixedCommands(path.join(rootDir, rel), rel, errors);
  }

  // Version alignment across package.json and plugin manifests
  try {
    const pkgVer = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version;
    for (const rel of ['plugin.json', '.antigravity-plugin/plugin.json', '.claude-plugin/plugin.json']) {
      const p = path.join(rootDir, rel);
      if (fs.existsSync(p)) {
        const ver = JSON.parse(fs.readFileSync(p, 'utf8')).version;
        if (ver !== pkgVer) {
          errors.push(`Version drift: ${rel} is ${ver}, expected ${pkgVer} (from package.json)`);
        }
      }
    }
  } catch (e) {
    errors.push(`Manifest version check failed: ${e.message}`);
  }

  // Validate root hooks.json & mcp/mcp-profiles.json schemas structurally
  const hooksJsonPath = path.join(rootDir, 'hooks.json');
  if (fs.existsSync(hooksJsonPath)) {
    try {
      const hj = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
      const reqEvents = [
        { event: 'SessionStart', grouped: false, mode: 'session-start' },
        { event: 'PreToolUse', grouped: true, mode: 'pre-tool' },
        { event: 'PostToolUse', grouped: true, mode: 'post-tool' },
        { event: 'Stop', grouped: false, mode: 'stop' },
      ];
      const seenEvents = new Set();
      for (const [hookName, spec] of Object.entries(hj || {})) {
        if (!spec || typeof spec !== 'object' || spec.enabled === false) continue;
        for (const req of reqEvents) {
          const list = spec[req.event];
          if (!Array.isArray(list) || list.length === 0) continue;
          seenEvents.add(req.event);
          if (req.grouped) {
            for (const g of list) {
              if (!g || typeof g.matcher !== 'string' || !g.matcher.trim()) {
                errors.push(`hooks.json ${hookName}.${req.event} missing non-empty matcher`);
              }
            }
          }
          const handlers = req.grouped
            ? list.flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : []))
            : list;
          if (handlers.length === 0) errors.push(`hooks.json ${hookName}.${req.event} has no handlers`);
          for (const h of handlers) {
            if (!h || typeof h.command !== 'string' || !h.command.includes(`bridge.cjs" antigravity ${req.mode}`)) {
              errors.push(`hooks.json ${hookName}.${req.event} must route via bridge.cjs antigravity ${req.mode}`);
            }
          }
        }
      }
      for (const req of reqEvents) {
        if (!seenEvents.has(req.event)) errors.push(`hooks.json missing required event ${req.event}`);
      }
    } catch (e) {
      errors.push(`Invalid hooks.json: ${e.message}`);
    }
  }

  const mcpProfilesPath = path.join(rootDir, 'mcp', 'mcp-profiles.json');
  if (fs.existsSync(mcpProfilesPath)) {
    try {
      const mp = JSON.parse(fs.readFileSync(mcpProfilesPath, 'utf8'));
      const validTransports = new Set(['mcp-stdio', 'mcp-http', 'cli']);
      if (!mp || typeof mp.servers !== 'object') {
        errors.push('mcp/mcp-profiles.json missing servers object');
      } else {
        for (const [name, def] of Object.entries(mp.servers)) {
          if (!def || !validTransports.has(def.transport)) {
            errors.push(`mcp/mcp-profiles.json "${name}" has invalid or missing transport "${def && def.transport}"`);
          }
        }
      }
    } catch (e) {
      errors.push(`Invalid mcp/mcp-profiles.json: ${e.message}`);
    }
  }

  return { ok: errors.length === 0, errors, skillCount, agentCount, layer1Chars };
}

module.exports = { verifyKit, parseFrontmatter, scanStaleUnprefixedCommands };
