'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { auditAbsorbManifest } = require('./absorb-audit.cjs');
const { checkReadmeDrift } = require('./inventory.cjs');
const { ALLOWLISTED_SCRIPTS, DOMAIN_GATES } = require('./gate-runner.cjs');

const ROOT = path.resolve(__dirname, '..');
const MAX_SKILL_LINES = 80;
const MAX_DESCRIPTION_CHARS = 200;
const MAX_LAYER1_DESC_CHARS = 8000;
const BIDI_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C\u{E0000}-\u{E007F}]/u;
const SAFE_DIR_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const SHELL_CHAIN_RE = /[;&|`]|\$\(/;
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

function verifyKit(rootDir = ROOT, opts = {}) {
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
        if (!def || typeof def.dir !== 'string' || !SAFE_DIR_NAME_RE.test(def.dir)) {
          errors.push(`domains.json "${key}" has invalid dir "${def && def.dir}"`);
          continue;
        }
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

  // Verify agents (Staff-grade depth, role/read_only metadata, required sections, zero dead kit refs/scripts/gates)
  const agentsDir = path.join(rootDir, 'agents');
  const isRealKit = path.resolve(rootDir) === ROOT;
  let agentCount = 0;
  if (fs.existsSync(agentsDir)) {
    for (const f of fs.readdirSync(agentsDir).filter((x) => x.endsWith('.md'))) {
      agentCount++;
      const raw = fs.readFileSync(path.join(agentsDir, f), 'utf8');
      const fm = parseFrontmatter(raw);
      if (!fm || !fm.name || !fm.description) {
        errors.push(`agent ${f}: missing frontmatter name or description`);
      }
      if (!fm || !fm.role || !['true', 'false'].includes(fm.read_only)) {
        errors.push(`agent ${f}: frontmatter must declare explicit "role" and "read_only: true|false"`);
      }
      const lineCount = raw.split(/\r?\n/).length;
      if (lineCount < 60) {
        errors.push(`agent ${f}: only ${lineCount} lines (Staff-grade minimum is 60 lines — no thin stubs)`);
      }
      if (!/^##\s+Behavioral Checklist\b/m.test(raw)) {
        errors.push(`agent ${f}: missing required "## Behavioral Checklist" section`);
      }
      if (!/^##\s+Team Mode\b/m.test(raw)) {
        errors.push(`agent ${f}: missing required "## Team Mode" section`);
      }
      if (BIDI_RE.test(raw)) {
        errors.push(`agent ${f}: contains hidden Unicode bidi control characters`);
      }
      if (isRealKit) {
        // Enforce zero broken kit-internal path references inside agents/*.md (no dead/stale scripts or playbooks)
        for (const m of raw.matchAll(/`((?:skills|workflows|scripts|hooks|rules|vendor)\/[^`\s{*}<>,;)]+)`/g)) {
          const refPath = m[1].replace(/\/+$/, '');
          if (!fs.existsSync(path.join(rootDir, refPath))) {
            errors.push(`agent ${f}: broken kit reference "${refPath}" does not exist on disk`);
          }
        }
        // Enforce every referenced `harness script run <id>` exists in ALLOWLISTED_SCRIPTS
        for (const m of raw.matchAll(/harness\s+script\s+run\s+([a-z0-9][a-z0-9_-]*)/gi)) {
          const sid = m[1];
          if (!Object.hasOwn(ALLOWLISTED_SCRIPTS, sid)) {
            errors.push(`agent ${f}: unknown allowlisted script ID "${sid}" in harness script run`);
          }
        }
        // Enforce every referenced `harness gate <dom>` exists in DOMAIN_GATES (or "all")
        for (const m of raw.matchAll(/harness\s+gate\s+([a-z0-9_-]+)/gi)) {
          const dom = m[1].toLowerCase();
          if (dom !== 'all' && !Object.hasOwn(DOMAIN_GATES, dom)) {
            errors.push(`agent ${f}: unknown gate domain "${dom}" in harness gate`);
          }
        }
      }
      scanStaleUnprefixedCommands(path.join(agentsDir, f), `agents/${f}`, errors);
    }
  }

  // Verify docs/CHERRY_PICK_MATRIX.md & docs/ABSORB_MANIFEST.json parity for Universal Absorb
  const matrixPath = path.join(rootDir, 'docs', 'CHERRY_PICK_MATRIX.md');
  if (!fs.existsSync(matrixPath)) {
    errors.push('Missing docs/CHERRY_PICK_MATRIX.md (required by Universal Absorb pre-check hook)');
  } else if (!opts.skipAbsorbAudit) {
    const manifestPath = path.join(rootDir, 'docs', 'ABSORB_MANIFEST.json');
    if (fs.existsSync(manifestPath)) {
      const absAudit = auditAbsorbManifest(rootDir);
      if (!absAudit.ok) errors.push(...absAudit.errors);
    } else if (path.resolve(rootDir) === ROOT) {
      errors.push('Missing docs/ABSORB_MANIFEST.json (required by Verbatim Absorption Completeness Gate)');
    }
  }

  // Zero-drift live inventory check against README.md & CHERRY_PICK_MATRIX.md on real kit repo
  if (!opts.skipDriftCheck && path.resolve(rootDir) === ROOT && fs.existsSync(path.join(rootDir, 'README.md'))) {
    const driftRes = checkReadmeDrift(rootDir);
    if (!driftRes.ok) {
      for (const d of driftRes.drifts) errors.push(`METRIC_DRIFT: ${d}`);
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
        { event: 'PreInvocation', grouped: false, mode: 'pre-invocation' },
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
              } else if (req.event === 'PreToolUse' && g.matcher.trim() !== '*') {
                errors.push(`hooks.json ${hookName}.PreToolUse matcher must be "*" to prevent security guard narrowing`);
              } else if (req.event === 'PostToolUse' && isRealKit) {
                const m = g.matcher.trim();
                if (m !== '*' && (!/\binvoke_subagent\b/.test(m) || !/\bread_file\b/.test(m))) {
                  errors.push(`hooks.json ${hookName}.PostToolUse matcher must include invoke_subagent and read_file for activation telemetry`);
                }
              }
            }
          }
          const handlers = req.grouped
            ? list.flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : []))
            : list;
          if (handlers.length === 0) errors.push(`hooks.json ${hookName}.${req.event} has no handlers`);
          const expectedBridge = path.resolve(rootDir, 'hooks', 'bridge.cjs');
          for (const h of handlers) {
            if (!h || typeof h.command !== 'string') {
              errors.push(`hooks.json ${hookName}.${req.event} missing command`);
              continue;
            }
            if (SHELL_CHAIN_RE.test(h.command)) {
              errors.push(`hooks.json ${hookName}.${req.event} contains forbidden shell chaining metacharacters`);
            }
            const scriptMatch = h.command.match(/(?:"([^"]+\.cjs)"|'([^']+\.cjs)'|(\.\/[^\s"']+\.cjs))/);
            const relScript = scriptMatch ? (scriptMatch[1] || scriptMatch[2] || scriptMatch[3]) : '';
            if (!relScript || path.resolve(rootDir, relScript) !== expectedBridge || !h.command.endsWith(`antigravity ${req.mode}`)) {
              errors.push(`hooks.json ${hookName}.${req.event} must route strictly via bridge.cjs antigravity ${req.mode}`);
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
