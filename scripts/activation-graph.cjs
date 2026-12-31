#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { collectInventory } = require('./inventory.cjs');
const { ROUTE_RULES, READ_ONLY_VERIFIERS } = require('./intent-router.cjs');
const { ALLOWLISTED_SCRIPTS, DOMAIN_GATES } = require('./gate-runner.cjs');
const { REQUIRED_CLIS } = require('./check-clis.cjs');
const { parseFrontmatter } = require('./verify-kit.cjs');

const ROOT = path.resolve(__dirname, '..');

// Authoritative mapping of 14 core skills -> owning specialist(s) & runtime layer
const CORE_SKILL_OWNERS = {
  'using-harness': { agents: ['planner', 'backend-architect'], runtime: ['hooks/session-start.cjs'] },
  'tdd': { agents: ['tester'], runtime: ['skills/core/tdd/scripts/property-checker.mjs'] },
  'systematic-debugging': { agents: ['debugger'], workflow: '/harness:fix', runtime: ['workflows/harness-fix/scripts/find-polluter.sh'] },
  'verification-gate': { agents: ['tester'], runtime: ['hooks/lib/receipts.cjs', 'hooks/stop-handoff.cjs', 'skills/core/verification-gate/scripts/pstack-hygiene-gate.mjs'] },
  'security-floor': { agents: ['security-auditor'], domain: '/harness:security', runtime: ['hooks/pre-tool-guard.cjs'] },
  'git-worktree': { agents: ['git-manager'], workflow: '/harness:ship', runtime: [] },
  'domain-modeling': { agents: ['planner'], workflow: '/harness:plan', runtime: [] },
  'architecture-diagrams': { agents: ['planner', 'docs-manager'], workflow: '/harness:plan', runtime: [] },
  'writing-for-agents': { agents: ['docs-manager'], workflow: '/harness:init', runtime: ['scripts/verify-kit.cjs'] },
  'power-tools': { agents: ['researcher'], workflow: '/harness:research', runtime: ['hooks/lib/rtk-rewrite.cjs', 'scripts/mcp-sync.cjs'] },
  'video-and-memory': { agents: ['researcher'], workflow: '/harness:research', runtime: ['scripts/memory-engine.cjs', 'scripts/lesson-vault.cjs'] },
  'web-research-cited': { agents: ['researcher'], workflow: '/harness:research', runtime: [] },
  'ponytail': { agents: ['backend-architect', 'planner'], runtime: ['hooks/session-start.cjs', 'skills/core/ponytail/scripts/ponytail-verify.cjs'] },
  'caveman': { agents: ['docs-manager', 'planner'], runtime: ['hooks/session-start.cjs'] },
};

// Repo-level CLI/hook/runtime bindings for KEEP repos backed by installed external CLIs or core hooks
const REPO_CLI_BINDINGS = {
  'github.com/googlecolab/google-colab-cli': ['colab'],
  'github.com/d4vinci/scrapling': ['scrapling'],
  'github.com/can1357/oh-my-pi': ['omp'],
  'github.com/openai/skills': ['playwright'],
};

const REPO_EXTRA_RUNTIME = {
  'github.com/obra/superpowers': ['hooks/session-start.cjs', 'workflows/harness-build/references/superpowers-executing-plans/scripts/task-start'],
  'github.com/mattpocock/skills': ['hooks/pre-tool-guard.cjs', 'skills/core/git-worktree/references/matt-git-guardrails/scripts/block-dangerous-git.sh'],
  'github.com/heydamir/unslop': ['skills/domains/harness-fe/references/unslop/scripts/snapshot.mjs'],
  'github.com/leonxlnx/taste-skill': ['skills/domains/harness-fe/references/taste-skill/scripts/gate.mjs'],
  'github.com/deadinternetstudios/100x-engineer-skill': ['hooks/lib/receipts.cjs', 'hooks/stop-handoff.cjs'],
  'github.com/dietrichgebert/ponytail': ['hooks/session-start.cjs'],
  'github.com/juliusbrussee/caveman': ['hooks/session-start.cjs', 'skills/core/caveman/references/caveman-compress/scripts/compress.py'],
  'github.com/alibaba/open-code-review': ['workflows/harness-review/references/open-code-review/scripts/review_pr.py'],
  'github.com/hkuds/cli-anything': ['skills/domains/harness-mmo/references/cli-anything/verify-plugin.sh'],
  'github.com/jcodesmore/ai-website-cloner-template': ['harness gate mmo'],
  'github.com/cursor/plugins': [
    'hooks/lib/poteto-guards.cjs',
    'hooks/pre-tool-guard.cjs',
    'workflows/harness-build/references/pstack/poteto-mode/scripts/worktree-audit.sh',
    'workflows/harness-build/references/pstack/show-me-your-work/scripts/log.sh',
  ],
  'github.com/poteto/brainmaxxing': [
    'skills/core/video-and-memory/references/brainmaxxing/skills/meditate/scripts/snapshot.sh',
    'skills/core/video-and-memory/references/brainmaxxing/skills/ruminate/scripts/extract-conversations.py',
  ],
};

function normRel(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function loadManifestSafe(rootDir) {
  const p = path.join(rootDir, 'docs', 'ABSORB_MANIFEST.json');
  if (!fs.existsSync(p)) return { repos: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed && Array.isArray(parsed.repos) ? parsed : { repos: [] };
  } catch {
    return { repos: [] };
  }
}

// Fine-grained script ownership for split-role domains so each specialist only receives its own scripts (zero cross-role pollution)
const SCRIPT_AGENT_OVERRIDE = {
  'polars-check': ['database-optimizer'],
  'media-memory-gate': ['media-producer'],
  'remotion-verify': ['media-producer'],
  'rea-reverse-gate': ['debugger'],
  'qa-mmo-gate': ['tester'],
  'clone-check': ['ui-qa'],
  'agent-reach-audit': ['backend-architect', 'researcher'],
  'property-checker-demo': ['tester'],
  'pstack-hygiene-gate': ['tester', 'code-reviewer', 'planner', 'docs-manager'],
};

function scriptsOwnedByAgent(agentName, bucketScripts) {
  return bucketScripts.filter((sid) => {
    const ov = SCRIPT_AGENT_OVERRIDE[sid];
    return !ov || ov.includes(agentName);
  });
}

function buildRouteIndex() {
  const byCommand = new Map();
  for (const r of ROUTE_RULES) {
    if (!byCommand.has(r.command)) {
      byCommand.set(r.command, {
        command: r.command,
        domain: r.domain || null,
        specialists: new Set([r.specialist]),
        gateDomain: r.gateDomain || null,
      });
    } else {
      const rec = byCommand.get(r.command);
      rec.specialists.add(r.specialist);
      if (r.gateDomain && !rec.gateDomain) rec.gateDomain = r.gateDomain;
      if (r.domain && !rec.domain) rec.domain = r.domain;
    }
  }
  return byCommand;
}

function buildScriptIndex() {
  const byRel = new Map();
  const byBucket = new Map();
  for (const [id, meta] of Object.entries(ALLOWLISTED_SCRIPTS)) {
    const rel = normRel(meta.relPath);
    byRel.set(rel, { id, ...meta });
    const b = String(meta.domain || '').toLowerCase();
    if (!byBucket.has(b)) byBucket.set(b, []);
    byBucket.get(b).push(id);
  }
  return { byRel, byBucket };
}

function buildActivationGraph(rootDir = ROOT) {
  const rootReal = fs.realpathSync(rootDir);
  const inv = collectInventory(rootReal, { fast: true });
  const manifest = loadManifestSafe(rootReal);
  const routeByCmd = buildRouteIndex();
  const { byRel: scriptByRel, byBucket: scriptsByBucket } = buildScriptIndex();
  const cliSet = new Set(REQUIRED_CLIS.map((c) => c.bin));
  const diskAgents = new Set(inv.agents);

  const repoEntries = [];
  const commandBindings = new Map();
  const agentBindings = new Map();

  const ensureCmd = (cmd) => {
    if (!commandBindings.has(cmd)) {
      const rInfo = routeByCmd.get(cmd);
      const short = cmd.replace(/^\/harness:/, '');
      const bucketScripts = scriptsByBucket.get(short) || [];
      commandBindings.set(cmd, {
        command: cmd,
        kind: cmd.startsWith('/harness:')
          ? (inv.domains.some((d) => d.command === cmd) ? 'domain' : 'workflow')
          : 'core-skill',
        specialists: new Set(rInfo ? [...rInfo.specialists] : []),
        gateDomain: rInfo ? rInfo.gateDomain : (Object.hasOwn(DOMAIN_GATES, short) ? short : null),
        allowlistedScripts: new Set(bucketScripts),
        keepRepos: new Set(),
        hooks: new Set(),
      });
    }
    return commandBindings.get(cmd);
  };

  const ensureAgent = (name) => {
    if (!agentBindings.has(name)) {
      agentBindings.set(name, {
        agent: name,
        existsOnDisk: diskAgents.has(name),
        commands: new Set(),
        coreSkills: new Set(),
        keepRepos: new Set(),
        gates: new Set(),
        scripts: new Set(),
      });
    }
    return agentBindings.get(name);
  };

  // Seed all 20 /harness:* commands, 14 core skills, and all disk agents
  for (const w of inv.workflows) ensureCmd(w.command);
  for (const d of inv.domains) ensureCmd(d.command);
  for (const a of inv.agents) ensureAgent(a);

  // Wire ROUTE_RULES specialists into agents & commands (precise per-role bindings — zero cartesian pollution)
  for (const [cmd, info] of commandBindings.entries()) {
    for (const sp of info.specialists) {
      const ag = ensureAgent(sp);
      ag.commands.add(cmd);
      if (info.gateDomain) ag.gates.add(info.gateDomain);
      for (const sid of scriptsOwnedByAgent(sp, [...info.allowlistedScripts])) ag.scripts.add(sid);
    }
  }
  for (const [csName, owner] of Object.entries(CORE_SKILL_OWNERS)) {
    const csScripts = scriptsByBucket.get(csName) || [];
    for (const sp of owner.agents) {
      const ag = ensureAgent(sp);
      ag.coreSkills.add(csName);
      for (const sid of scriptsOwnedByAgent(sp, csScripts)) ag.scripts.add(sid);
    }
  }
  // Reverse-wire explicit SCRIPT_AGENT_OVERRIDE owners so cross-role read-only scripts bind to every listed specialist
  for (const [sid, owners] of Object.entries(SCRIPT_AGENT_OVERRIDE)) {
    if (!Object.hasOwn(ALLOWLISTED_SCRIPTS, sid)) continue;
    for (const sp of owners) {
      if (diskAgents.has(sp)) ensureAgent(sp).scripts.add(sid);
    }
  }

  // Map every KEEP repo across all 7 layers
  for (const entry of manifest.repos) {
    const key = String(entry.canonicalKey || entry.repo || '').toLowerCase();
    const commands = new Set();
    const coreSkills = new Set();
    const agents = new Set();
    const allowlistedScripts = new Set();
    const domainGates = new Set();
    const hooks = new Set();
    const coreScripts = new Set();
    const clis = new Set();
    const missingTargets = [];
    let hasGstackBins = false;

    const targets = Array.isArray(entry.localTargets) ? entry.localTargets : [];
    for (const rawTgt of targets) {
      const tgt = normRel(rawTgt);
      const abs = path.join(rootReal, tgt);
      if (!fs.existsSync(abs)) {
        missingTargets.push(tgt);
      }

      // Match allowlisted scripts contained inside this target
      for (const [sRel, sMeta] of scriptByRel.entries()) {
        if (sRel === tgt || sRel.startsWith(tgt + '/')) {
          allowlistedScripts.add(sMeta.id);
        }
      }

      let m;
      if ((m = tgt.match(/^workflows\/(harness-[a-z0-9-]+)(?:\/|$)/))) {
        const cmd = `/harness:${m[1].slice(8)}`;
        commands.add(cmd);
        const cb = ensureCmd(cmd);
        cb.keepRepos.add(entry.repo);
        for (const sp of cb.specialists) agents.add(sp);
        if (cb.gateDomain) domainGates.add(cb.gateDomain);
      } else if ((m = tgt.match(/^skills\/domains\/(harness-[a-z0-9-]+)(?:\/|$)/))) {
        const short = m[1].slice(8);
        const cmd = `/harness:${short}`;
        commands.add(cmd);
        const cb = ensureCmd(cmd);
        cb.keepRepos.add(entry.repo);
        for (const sp of cb.specialists) agents.add(sp);
        if (Object.hasOwn(DOMAIN_GATES, short)) domainGates.add(short);
      } else if ((m = tgt.match(/^skills\/core\/([a-z0-9-]+)(?:\/|$)/))) {
        const cs = m[1];
        coreSkills.add(cs);
        const owner = CORE_SKILL_OWNERS[cs];
        if (owner) {
          for (const sp of owner.agents) agents.add(sp);
          if (owner.workflow) {
            commands.add(owner.workflow);
            ensureCmd(owner.workflow).keepRepos.add(entry.repo);
          }
          if (owner.domain) {
            commands.add(owner.domain);
            ensureCmd(owner.domain).keepRepos.add(entry.repo);
          }
          for (const rt of owner.runtime || []) {
            if (rt.startsWith('hooks/')) hooks.add(rt);
            else coreScripts.add(rt);
          }
        }
      } else if (tgt === 'vendor/gstack' || tgt.startsWith('vendor/gstack/')) {
        hasGstackBins = true;
        for (const c of ['/harness:grill', '/harness:plan', '/harness:review', '/harness:ship', '/harness:retro']) {
          commands.add(c);
          const cb = ensureCmd(c);
          cb.keepRepos.add(entry.repo);
          for (const sp of cb.specialists) agents.add(sp);
        }
      } else if (tgt.startsWith('hooks/')) {
        hooks.add(tgt);
      } else if (tgt.startsWith('scripts/')) {
        coreScripts.add(tgt);
      } else if (tgt.startsWith('rules/') || tgt.startsWith('templates/plans')) {
        commands.add('/harness:plan');
        ensureCmd('/harness:plan').keepRepos.add(entry.repo);
        agents.add('planner');
      } else if (tgt.startsWith('templates/')) {
        commands.add('/harness:init');
        ensureCmd('/harness:init').keepRepos.add(entry.repo);
        agents.add('docs-manager');
      }
    }

    // Bind verified required CLIs & extra runtime helpers
    for (const cliName of (REPO_CLI_BINDINGS[key] || [])) {
      if (cliSet.has(cliName)) clis.add(cliName);
    }
    for (const rt of (REPO_EXTRA_RUNTIME[key] || [])) {
      if (rt.startsWith('hooks/')) hooks.add(rt);
      else if (rt.startsWith('harness gate ')) domainGates.add(rt.slice('harness gate '.length));
      else if (fs.existsSync(path.join(rootReal, rt))) coreScripts.add(rt);
    }

    // Back-link agents -> keepRepos ONLY (never cartesian-pollute an agent's gates/scripts across unrelated domains of a multi-domain KEEP repo!)
    for (const agName of agents) {
      const ag = ensureAgent(agName);
      ag.keepRepos.add(entry.repo);
    }

    const hasReachableEntry = (commands.size + coreSkills.size) > 0 && agents.size > 0;
    const hasRuntimeBinding =
      allowlistedScripts.size > 0 ||
      domainGates.size > 0 ||
      hooks.size > 0 ||
      coreScripts.size > 0 ||
      clis.size > 0 ||
      hasGstackBins;

    let activationStatus = 'ORPHAN';
    if (missingTargets.length === 0 && targets.length > 0 && hasReachableEntry) {
      activationStatus = hasRuntimeBinding ? 'ACTIVE_RUNTIME' : 'ACTIVE_PLAYBOOK';
    }

    repoEntries.push({
      id: entry.id,
      repo: entry.repo,
      canonicalKey: key,
      archiveStatus: entry.archiveStatus || 'active',
      activationStatus,
      commands: [...commands].sort(),
      coreSkills: [...coreSkills].sort(),
      agents: [...agents].sort(),
      allowlistedScripts: [...allowlistedScripts].sort(),
      domainGates: [...domainGates].sort(),
      hooks: [...hooks].sort(),
      coreScripts: [...coreScripts].sort(),
      clis: [...clis].sort(),
      hasGstackBins,
      missingTargets,
    });
  }

  const commandsList = [...commandBindings.values()]
    .map((c) => ({
      command: c.command,
      kind: c.kind,
      specialists: [...c.specialists].sort(),
      gateDomain: c.gateDomain,
      allowlistedScripts: [...c.allowlistedScripts].sort(),
      keepRepos: [...c.keepRepos].sort(),
    }))
    .sort((a, b) => a.command.localeCompare(b.command));

  const agentsList = [...agentBindings.values()]
    .map((a) => ({
      agent: a.agent,
      existsOnDisk: a.existsOnDisk,
      commands: [...a.commands].sort(),
      coreSkills: [...a.coreSkills].sort(),
      keepRepos: [...a.keepRepos].sort(),
      gates: [...a.gates].sort(),
      scripts: [...a.scripts].sort(),
    }))
    .sort((a, b) => a.agent.localeCompare(b.agent));

  const orphans = repoEntries.filter((r) => r.activationStatus === 'ORPHAN');
  const activeRuntime = repoEntries.filter((r) => r.activationStatus === 'ACTIVE_RUNTIME').length;
  const activePlaybook = repoEntries.filter((r) => r.activationStatus === 'ACTIVE_PLAYBOOK').length;

  return {
    version: inv.version,
    totals: {
      keepRepos: repoEntries.length,
      activeRuntime,
      activePlaybook,
      orphans: orphans.length,
      commands: commandsList.length,
      agents: inv.agents.length,
      domainGates: Object.keys(DOMAIN_GATES).length,
      allowlistedScripts: Object.keys(ALLOWLISTED_SCRIPTS).length,
    },
    repos: repoEntries,
    commands: commandsList,
    agents: agentsList,
    orphans,
  };
}

function auditActivationGraph(rootDir = ROOT) {
  const rootReal = fs.realpathSync(rootDir);
  const graph = buildActivationGraph(rootReal);
  const inv = collectInventory(rootReal, { fast: true });
  const errors = [];

  for (const orph of graph.orphans) {
    errors.push(`ORPHAN_KEEP_REPO: #${orph.id} ${orph.repo} (missingTargets=${orph.missingTargets.length}, cmds=${orph.commands.length}, core=${orph.coreSkills.length}, agents=${orph.agents.length})`);
  }

  // Every industry domain on disk MUST have a deterministic gate in DOMAIN_GATES, non-null gateDomain in ROUTE_RULES, >= 1 allowlisted script, and (for non-audit domains) a write-capable builder
  const routeByCmd = buildRouteIndex();
  const { byBucket: scriptsByBucket } = buildScriptIndex();
  const agentReadOnly = new Map();
  for (const agName of inv.agents) {
    const agPath = path.join(rootReal, 'agents', `${agName}.md`);
    const fm = fs.existsSync(agPath) ? parseFrontmatter(fs.readFileSync(agPath, 'utf8')) : null;
    agentReadOnly.set(agName, fm && fm.read_only === 'true');
  }

  for (const dom of inv.domains) {
    if (!Object.hasOwn(DOMAIN_GATES, dom.name)) {
      errors.push(`MISSING_DOMAIN_GATE: domain /harness:${dom.name} has no entry in DOMAIN_GATES`);
    }
    const r = routeByCmd.get(dom.command);
    if (!r || !r.gateDomain) {
      errors.push(`UNWIRED_ROUTE_GATE: ${dom.command} in ROUTE_RULES is missing gateDomain`);
    }
    if (!scriptsByBucket.get(dom.name) || scriptsByBucket.get(dom.name).length === 0) {
      errors.push(`DOMAIN_WITHOUT_SCRIPTS: domain /harness:${dom.name} has 0 allowlisted scripts`);
    }
    if (dom.name !== 'security' && r) {
      const hasRwBuilder = [...r.specialists].some((sp) => agentReadOnly.get(sp) === false);
      if (!hasRwBuilder) {
        errors.push(`DOMAIN_WITHOUT_BUILDER: domain /harness:${dom.name} has no write-capable (read_only: false) builder specialist`);
      }
    }
  }

  // Every workflow on disk MUST have an explicit rule in ROUTE_RULES
  for (const wf of inv.workflows) {
    if (!routeByCmd.has(wf.command)) {
      errors.push(`UNROUTABLE_WORKFLOW: ${wf.command} is missing from ROUTE_RULES`);
    }
  }

  // Every allowlisted script MUST exist on disk inside rootReal AND map to a valid command/domain/core-skill bucket
  const validBuckets = new Set([
    ...inv.domains.map((d) => d.name),
    ...inv.workflows.map((w) => w.name),
    ...inv.coreSkills.map((c) => c.name),
  ]);
  for (const [id, meta] of Object.entries(ALLOWLISTED_SCRIPTS)) {
    const abs = path.resolve(rootReal, meta.relPath);
    if (!fs.existsSync(abs)) {
      errors.push(`MISSING_ALLOWLISTED_SCRIPT: ${id} -> ${meta.relPath}`);
    } else {
      const real = fs.realpathSync(abs);
      if (!real.startsWith(rootReal + path.sep)) {
        errors.push(`ESCAPED_ALLOWLISTED_SCRIPT: ${id} resolves outside repo root`);
      }
    }
    const bucket = String(meta.domain || '').toLowerCase();
    if (!validBuckets.has(bucket)) {
      errors.push(`ORPHAN_ALLOWLISTED_SCRIPT: ${id} has unknown domain/workflow/skill bucket "${meta.domain}"`);
    }
  }

  // Every specialist agent on disk MUST be live-routable in ROUTE_RULES AND match Builder != Breaker read_only boundary
  const routedSpecialists = new Set(ROUTE_RULES.map((r) => r.specialist));
  for (const ag of graph.agents) {
    if (!ag.existsOnDisk) continue;
    if (ag.commands.length === 0 && ag.coreSkills.length === 0) {
      errors.push(`UNREACHABLE_AGENT: agents/${ag.agent}.md has 0 command/skill bindings`);
    }
    if (!routedSpecialists.has(ag.agent)) {
      errors.push(`UNROUTABLE_AGENT: agents/${ag.agent}.md is never referenced in intent-router ROUTE_RULES`);
    }
    const isRoDisk = agentReadOnly.get(ag.agent) === true;
    const isRoConst = READ_ONLY_VERIFIERS.has(ag.agent);
    if (isRoDisk !== isRoConst) {
      errors.push(`READ_ONLY_PARITY_MISMATCH: agents/${ag.agent}.md read_only=${isRoDisk} != READ_ONLY_VERIFIERS=${isRoConst}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    totals: graph.totals,
    graph,
  };
}

function resolveExplainTarget(query, graph, kind = 'auto') {
  const q = String(query || '').trim();
  const qLower = q.toLowerCase();

  if (!q || kind === 'summary') {
    return { ok: true, kind: 'summary', data: { totals: graph.totals, orphans: graph.orphans } };
  }
  if (kind === 'orphans') {
    return { ok: graph.orphans.length === 0, kind: 'orphans', data: { orphans: graph.orphans, totals: graph.totals } };
  }

  // 1. Command lookup
  if (kind === 'auto' || kind === 'command') {
    const normCmd = qLower.startsWith('/harness:')
      ? qLower
      : qLower.startsWith('harness:')
        ? `/${qLower}`
        : qLower.startsWith('harness-')
          ? `/harness:${qLower.slice(8)}`
          : `/harness:${qLower}`;
    const cmdHit = graph.commands.find((c) => c.command === normCmd || c.command === qLower);
    if (cmdHit) return { ok: true, kind: 'command', data: cmdHit };
    if (kind === 'command') return { ok: false, error: `Unknown command "${q}"` };
  }

  // 2. Agent lookup
  if (kind === 'auto' || kind === 'agent') {
    const agHit = graph.agents.find((a) => a.agent === qLower);
    if (agHit) return { ok: true, kind: 'agent', data: agHit };
    if (kind === 'agent') return { ok: false, error: `Unknown agent "${q}"` };
  }

  // 3. KEEP repo lookup (numeric id, exact repo/key, or unambiguous substring)
  if (kind === 'auto' || kind === 'repo') {
    const asId = Number(q);
    if (Number.isInteger(asId) && asId > 0) {
      const idHit = graph.repos.find((r) => r.id === asId);
      if (idHit) return { ok: true, kind: 'repo', data: idHit };
    }
    const exact = graph.repos.find((r) => r.repo.toLowerCase() === qLower || r.canonicalKey === qLower);
    if (exact) return { ok: true, kind: 'repo', data: exact };
    const matches = graph.repos.filter((r) => r.repo.toLowerCase().includes(qLower) || r.canonicalKey.includes(qLower));
    if (matches.length === 1) return { ok: true, kind: 'repo', data: matches[0] };
    if (matches.length > 1) {
      return {
        ok: false,
        error: `Ambiguous target "${q}" matched ${matches.length} repos: ${matches.map((m) => m.repo).join(', ')}`,
      };
    }
  }

  return { ok: false, error: `No command, agent, or KEEP repo matched "${q}"` };
}

function formatExplainText(res, graph) {
  if (!res.ok) return `[FAIL] ${res.error}`;
  if (res.kind === 'summary') {
    const t = res.data.totals;
    return [
      `Active 7-Layer Execution Graph (v${graph.version})`,
      `  • KEEP repos:     ${t.keepRepos} (${t.activeRuntime} ACTIVE_RUNTIME · ${t.activePlaybook} ACTIVE_PLAYBOOK · ${t.orphans} ORPHAN)`,
      `  • Commands:       ${t.commands} (/harness:*) | Agents: ${t.agents} | Domain Gates: ${t.domainGates} | Allowlisted Scripts: ${t.allowlistedScripts}`,
    ].join('\n');
  }
  if (res.kind === 'orphans') {
    if (res.data.orphans.length === 0) {
      return `[PASS] Zero orphan KEEP repos (${res.data.totals.activeRuntime} ACTIVE_RUNTIME + ${res.data.totals.activePlaybook} ACTIVE_PLAYBOOK = ${res.data.totals.keepRepos}/${res.data.totals.keepRepos}).`;
    }
    return `[FAIL] ${res.data.orphans.length} orphan KEEP repo(s):\n` + res.data.orphans.map((o) => `  - #${o.id} ${o.repo}`).join('\n');
  }
  if (res.kind === 'command') {
    const c = res.data;
    return [
      `Command: ${c.command} (${c.kind})`,
      `  • Specialists:   ${c.specialists.join(', ') || '(none)'}`,
      `  • Domain Gate:   ${c.gateDomain ? `harness gate ${c.gateDomain} .` : '(none)'}`,
      `  • Scripts (${c.allowlistedScripts.length}):  ${c.allowlistedScripts.join(', ') || '(none)'}`,
      `  • KEEP Repos (${c.keepRepos.length}): ${c.keepRepos.join(', ') || '(none)'}`,
    ].join('\n');
  }
  if (res.kind === 'agent') {
    const a = res.data;
    return [
      `Specialist Agent: ${a.agent} (onDisk=${a.existsOnDisk})`,
      `  • Commands:      ${a.commands.join(', ') || '(none)'}`,
      `  • Core Skills:   ${a.coreSkills.join(', ') || '(none)'}`,
      `  • Domain Gates:  ${a.gates.join(', ') || '(none)'}`,
      `  • Scripts (${a.scripts.length}):  ${a.scripts.join(', ') || '(none)'}`,
      `  • KEEP Repos (${a.keepRepos.length}): ${a.keepRepos.join(', ') || '(none)'}`,
    ].join('\n');
  }
  if (res.kind === 'repo') {
    const r = res.data;
    const rt = [...r.allowlistedScripts, ...r.domainGates.map((g) => `gate:${g}`), ...r.hooks, ...r.coreScripts, ...r.clis.map((c) => `cli:${c}`)];
    if (r.hasGstackBins) rt.push('vendor/gstack/bin/*');
    return [
      `KEEP Repo #${r.id}: ${r.repo} [${r.activationStatus}${r.archiveStatus !== 'active' ? ` | ${r.archiveStatus}` : ''}]`,
      `  • Commands:      ${r.commands.join(', ') || '(none)'}`,
      `  • Core Skills:   ${r.coreSkills.join(', ') || '(none)'}`,
      `  • Specialists:   ${r.agents.join(', ') || '(none)'}`,
      `  • Runtime Layer: ${rt.join(', ') || '(playbook-only)'}`,
    ].join('\n');
  }
  return '';
}

function runExplainCli(rawArgs = [], rootDir = ROOT) {
  const args = Array.isArray(rawArgs) ? rawArgs : [];
  if (args.includes('-h') || args.includes('--help')) {
    console.log('Usage: harness explain [<command|repo|agent> | --all | --orphans] [--json]');
    return 0;
  }
  const asJson = args.includes('--json');
  const showAll = args.includes('--all');
  const showOrphans = args.includes('--orphans');
  const positionals = args.filter((a) => !a.startsWith('-'));

  const audit = auditActivationGraph(rootDir);
  if (showOrphans) {
    if (asJson) {
      console.log(JSON.stringify({ ok: audit.ok, errors: audit.errors, orphans: audit.graph.orphans, totals: audit.totals }, null, 2));
    } else if (audit.ok) {
      console.log(`[PASS] Active 7-Layer Graph verified: ${audit.totals.activeRuntime} ACTIVE_RUNTIME + ${audit.totals.activePlaybook} ACTIVE_PLAYBOOK = ${audit.totals.keepRepos}/${audit.totals.keepRepos} KEEP repos (0 orphans, ${audit.totals.domainGates} gates, ${audit.totals.allowlistedScripts} scripts).`);
    } else {
      console.error(`[FAIL] Activation graph issues (${audit.errors.length}):`);
      for (const e of audit.errors) console.error(`  - ${e}`);
    }
    return audit.ok ? 0 : 1;
  }

  if (showAll) {
    if (asJson) {
      console.log(JSON.stringify(audit.graph, null, 2));
    } else {
      console.log(formatExplainText({ ok: true, kind: 'summary', data: { totals: audit.totals, orphans: audit.graph.orphans } }, audit.graph));
      console.log(`\n--- ${audit.totals.keepRepos} KEEP Repos ---`);
      for (const r of audit.graph.repos) {
        console.log(`  #${String(r.id).padStart(2)} [${r.activationStatus.padEnd(15)}] ${r.repo.padEnd(40)} -> cmds=${r.commands.join(',') || r.coreSkills.join(',')} | agents=${r.agents.join(',')}`);
      }
    }
    return 0;
  }

  const target = positionals.join(' ').trim();
  const res = resolveExplainTarget(target, audit.graph);
  if (asJson) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(formatExplainText(res, audit.graph));
  }
  return res.ok ? 0 : 1;
}

if (require.main === module) {
  process.exit(runExplainCli(process.argv.slice(2)));
}

module.exports = {
  CORE_SKILL_OWNERS,
  buildActivationGraph,
  auditActivationGraph,
  resolveExplainTarget,
  formatExplainText,
  runExplainCli,
};
