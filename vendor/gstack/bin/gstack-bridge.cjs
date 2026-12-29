'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const {
  deriveProjectScope,
  sanitizeScope,
  redactSecrets,
  sanitizeAndRedact,
  assertNotSymlink,
  writeFileAtomic,
  withMemoryLock,
  recordLesson,
  recordExperience,
  recallMemory,
  resolveMemoryDir,
} = require('../../../scripts/memory-engine.cjs');
const { resolveStateDir } = require('../../../scripts/pack-manager.cjs');
const { isSensitivePath } = require('../../../hooks/lib/security.cjs');

const CONFIG_KEY_RE = /^[a-zA-Z0-9._-]+$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function getGstackStateRoot() {
  return process.env.GSTACK_STATE_ROOT || process.env.GSTACK_HOME || path.join(resolveStateDir(), 'gstack-state');
}

function getAllowedDocRoots() {
  const roots = [];
  for (const rel of [path.resolve(__dirname, '..'), path.resolve(__dirname, '../../..')]) {
    try {
      roots.push(fs.realpathSync(rel));
    } catch {}
  }
  return roots;
}

function isContainedPath(realTarget, allowedRoots) {
  return allowedRoots.some((root) => realTarget === root || realTarget.startsWith(root + path.sep));
}

function safeGit(args) {
  try {
    return execFileSync('git', args, {
      cwd: process.cwd(), encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function getSlugAndBranch() {
  const remote = safeGit(['remote', 'get-url', 'origin']);
  let slug = deriveProjectScope(process.cwd());
  if (remote) {
    const m = remote.match(/[:/]([^/:]+\/[^/.]+?)(?:\.git)?$/);
    if (m) slug = sanitizeScope(m[1].replace(/\//g, '-'), slug);
  }
  const rawBranch = safeGit(['rev-parse', '--abbrev-ref', 'HEAD']) || 'main';
  const branch = sanitizeScope(rawBranch.replace(/\//g, '-'), 'main');
  return { slug, branch };
}

function findMatchingDoc(dirs, keyword) {
  const hits = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.md') && (!keyword || p.toLowerCase().includes(keyword))) {
          try {
            hits.push({ p, mtime: fs.statSync(p).mtimeMs });
          } catch {}
        }
      }
    };
    walk(dir);
  }
  hits.sort((a, b) => b.mtime - a.mtime);
  return hits[0] ? hits[0].p : '';
}

function run(toolName, args = []) {
  const stateRoot = getGstackStateRoot();
  const { slug, branch } = getSlugAndBranch();

  if (args.includes('--help') || args.includes('-h')) {
    console.log(`${toolName} (Harness Kit unified gstack bridge -> ~/.harness-kit/memory)`);
    return 0;
  }

  switch (toolName) {
    case 'gstack-skill-load': {
      const sub = args[0];
      if (sub === 'preamble') {
        const fileArg = args.find((a) => a.endsWith('.md'));
        if (!fileArg) return 0;
        const expanded = path.resolve(fileArg.replace(/^~/, os.homedir()));
        let realTarget;
        try {
          realTarget = fs.realpathSync(expanded);
        } catch {
          console.error(`[gstack-skill-load] File not found: ${fileArg}`);
          return 2;
        }
        const allowedRoots = getAllowedDocRoots();
        if (!isContainedPath(realTarget, allowedRoots) || isSensitivePath(realTarget)) {
          console.error(`[gstack-skill-load] Blocked path outside allowed kit roots: ${fileArg}`);
          return 2;
        }
        const st = fs.statSync(realTarget);
        if (!st.isFile()) {
          console.error(`[gstack-skill-load] Not a regular file: ${fileArg}`);
          return 2;
        }
        process.stdout.write(fs.readFileSync(realTarget, 'utf8'));
        return 0;
      }
      if (sub === 'start') {
        return run('gstack-skill-start', args.slice(1));
      }
      return 0;
    }

    case 'gstack-skill-start': {
      const skillIdx = args.indexOf('--skill');
      const skillName = sanitizeScope(skillIdx >= 0 ? args[skillIdx + 1] : 'harness', 'harness');
      console.log(`STATUS: OK`);
      console.log(`SKILL: ${skillName}`);
      console.log(`SLUG: ${slug}`);
      console.log(`BRANCH: ${branch}`);
      console.log(`STATE_ROOT: ${stateRoot}`);
      console.log(`MEMORY_DIR: ${resolveMemoryDir()}`);
      return 0;
    }

    case 'gstack-slug': {
      const getIdx = args.indexOf('--get');
      if (getIdx >= 0) {
        const key = String(args[getIdx + 1] || '').toUpperCase();
        console.log(key === 'BRANCH' ? branch : slug);
      } else {
        console.log(`SLUG=${slug}`);
        console.log(`BRANCH=${branch}`);
      }
      return 0;
    }

    case 'gstack-paths': {
      const planRoot = path.join(stateRoot, 'projects', slug);
      const tmpRoot = path.join(os.tmpdir(), 'harness-gstack');
      const getIdx = args.indexOf('--get');
      if (getIdx >= 0) {
        const key = String(args[getIdx + 1] || '').toUpperCase();
        if (key === 'PLAN_ROOT') console.log(planRoot);
        else if (key === 'TMP_ROOT') console.log(tmpRoot);
        else console.log(stateRoot);
      } else {
        console.log(`GSTACK_STATE_ROOT=${stateRoot}`);
        console.log(`PLAN_ROOT=${planRoot}`);
        console.log(`TMP_ROOT=${tmpRoot}`);
      }
      return 0;
    }

    case 'gstack-base-branch': {
      const remote = safeGit(['remote', 'get-url', 'origin']);
      const platform = /github\.com/i.test(remote) ? 'GitHub' : /gitlab/i.test(remote) ? 'GitLab' : 'local';
      const headRef = safeGit(['symbolic-ref', 'refs/remotes/origin/HEAD']);
      const baseBranch = sanitizeScope(headRef ? headRef.replace(/^refs\/remotes\/origin\//, '') : 'main', 'main');
      console.log(`PLATFORM: ${platform}`);
      console.log(`BASE_BRANCH: ${baseBranch}`);
      return 0;
    }

    case 'gstack-learnings-search': {
      const qIdx = args.indexOf('--query');
      const query = qIdx >= 0 ? args[qIdx + 1] : '';
      const res = recallMemory(query, { cwd: process.cwd() });
      if (args.includes('--stats')) {
        console.log(JSON.stringify({ lessons: res.lessons.length, experiences: res.experiences.length }));
        return 0;
      }
      for (const l of res.lessons.slice(0, 10)) {
        console.log(`[c=${l.confidence}|${l.scope}] ${l.trigger} -> ${l.rule}`);
      }
      for (const e of res.experiences.slice(0, 5)) {
        console.log(`[${e.kind}|${e.scope}] ${e.title}: ${e.detail}`);
      }
      return 0;
    }

    case 'gstack-learnings-log': {
      const rawArg = args[0] || '';
      if (!rawArg) return 0;
      try {
        const obj = JSON.parse(rawArg);
        const trigger = obj.key || obj.trigger || obj.title || 'gstack learning';
        const rule = obj.insight || obj.rule || obj.summary || obj.detail || rawArg;
        recordLesson({
          scope: obj.scope || slug,
          trigger,
          rule,
          consequence: obj.consequence || obj.type || '',
          confidence: Number(obj.confidence) || 4,
          source: obj.source || 'gstack-learnings-log',
        });
      } catch {
        recordLesson({ scope: slug, trigger: 'session learning', rule: rawArg, confidence: 4, source: 'gstack-learnings-log' });
      }
      console.log('LOGGED: ok');
      return 0;
    }

    case 'gstack-decision-log': {
      const detail = args.join(' ').trim() || 'Recorded architecture decision';
      recordExperience({ scope: slug, kind: 'decision', title: `Decision (${branch})`, detail, source: 'gstack-decision-log' });
      console.log('LOGGED: ok');
      return 0;
    }

    case 'gstack-design-doc-find': {
      const doc = findMatchingDoc([path.join(process.cwd(), 'docs', 'specs'), path.join(stateRoot, 'projects', slug)], '');
      if (doc) console.log(doc);
      return 0;
    }

    case 'gstack-ceo-plan-find': {
      const doc = findMatchingDoc([path.join(process.cwd(), 'docs', 'plans'), path.join(stateRoot, 'projects', slug)], 'plan');
      if (doc) console.log(doc);
      return 0;
    }

    case 'gstack-config': {
      const cfgPath = path.join(stateRoot, 'config.json');
      const loadSafeCfg = () => {
        const map = Object.create(null);
        try {
          if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              for (const [k, v] of Object.entries(parsed)) {
                if (CONFIG_KEY_RE.test(k) && !FORBIDDEN_KEYS.has(k)) map[k] = v;
              }
            }
          }
        } catch {}
        return map;
      };
      const action = args[0] || 'list';
      if (action === 'get') {
        const key = args[1] === '--stored' ? args[2] : args[1];
        if (!key || !CONFIG_KEY_RE.test(key) || FORBIDDEN_KEYS.has(key)) {
          console.error('[gstack-config] Invalid or missing config key');
          return 2;
        }
        const cfg = loadSafeCfg();
        console.log(Object.hasOwn(cfg, key) ? String(cfg[key]) : 'unset');
      } else if (action === 'set') {
        const key = args[1];
        if (!key || !CONFIG_KEY_RE.test(key) || FORBIDDEN_KEYS.has(key)) {
          console.error('[gstack-config] Invalid or forbidden config key');
          return 2;
        }
        const val = sanitizeAndRedact(args.slice(2).join(' '), 300);
        withMemoryLock(stateRoot, () => {
          const cfg = loadSafeCfg();
          cfg[key] = val;
          writeFileAtomic(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 0o600);
        });
        console.log('OK');
      } else {
        console.log(JSON.stringify(loadSafeCfg(), null, 2));
      }
      return 0;
    }

    case 'gstack-review-read': {
      const revLog = path.join(stateRoot, 'projects', slug, 'reviews.jsonl');
      if (fs.existsSync(revLog)) process.stdout.write(fs.readFileSync(revLog, 'utf8'));
      return 0;
    }

    case 'gstack-review-log': {
      const dir = path.join(stateRoot, 'projects', slug);
      const revLog = path.join(dir, 'reviews.jsonl');
      withMemoryLock(stateRoot, () => {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        assertNotSymlink(revLog);
        const safeArgs = args.map((a) => sanitizeAndRedact(a, 200));
        fs.appendFileSync(revLog, JSON.stringify({ ts: new Date().toISOString(), branch, args: safeArgs }) + '\n', { mode: 0o600 });
      });
      console.log('LOGGED: ok');
      return 0;
    }

    case 'gstack-redact': {
      try {
        const input = fs.readFileSync(0, 'utf8');
        process.stdout.write(redactSecrets(input));
      } catch {}
      return 0;
    }

    default: {
      console.log(JSON.stringify({ ok: true, tool: toolName, slug, branch }));
      return 0;
    }
  }
}

module.exports = { run };
