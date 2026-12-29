'use strict';

const { searchVault } = require('./lesson-vault.cjs');
const { recallMemory, sanitizeScope } = require('./memory-engine.cjs');
const { listScripts } = require('./gate-runner.cjs');

const MAX_ROUTE_INPUT_CHARS = 4000;

function stripUntrustedChars(str, maxLen = 120) {
  return String(str || '')
    .replace(/[\p{Cf}\u{E0000}-\u{E007F}]/gu, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/["`<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const ROUTE_RULES = [
  {
    command: '/harness:absorb',
    domain: null,
    specialist: 'researcher',
    gateDomain: null,
    patterns: [/\babsorb\b/i],
    allOfGroups: [
      [/github\.com\/[^\s/]+\/[^\s/]+/i, /(?:học|nhặt|cherry[- ]?pick|tích hợp|harness)/i],
      [/(?:học|nhặt|cherry[- ]?pick)/i, /\b(?:repo|github)\b/i],
    ],
    weight: 4,
  },
  {
    command: '/harness:fix',
    domain: null,
    specialist: 'debugger',
    gateDomain: null,
    patterns: [
      /\b(?:bug|crash|exception|traceback|stack ?trace|flaky|regression|root ?cause|debug|hotfix|broken)\b/i,
      /(?:bị lỗi|sửa lỗi|lỗi crash|không chạy|hỏng rồi|chập chờn|gỡ lỗi|fix lỗi)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:security',
    domain: 'security',
    specialist: 'security-auditor',
    gateDomain: 'security',
    patterns: [
      /\b(?:owasp|idor|bola|bfla|sqli|xss|ssrf|csrf|red[- ]?team|pentest|appsec|threat[- ]?model|secret[- ]?leak|prompt[- ]?injection|cve|gitleaks|semgrep)\b/i,
      /(?:bảo mật|audit bảo mật|lỗ hổng|tấn công|chống hack)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:db',
    domain: 'db',
    specialist: 'database-optimizer',
    gateDomain: 'db',
    patterns: [
      /\b(?:sql|postgres|postgresql|mysql|sqlite|d1|explain analyze|migration|esr index|row[- ]?lock|deadlock|for update|schema|database|n\+1|query tuning)\b/i,
      /(?:tối ưu db|tối ưu database|đánh index|khóa dòng|chống oversell)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:be',
    domain: 'be',
    specialist: 'backend-architect',
    gateDomain: 'be',
    patterns: [
      /\b(?:backend|rest api|graphql|webhook|stripe|vietqr|sepay|better[- ]?auth|oauth|jwt|idempotenc|shopify|clean architecture|microservice|payment)\b/i,
      /(?:thanh toán|cổng thanh toán|đăng nhập|phân quyền|xây api)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:fe',
    domain: 'fe',
    specialist: 'ui-qa',
    gateDomain: null,
    patterns: [
      /\b(?:frontend|react|next\.?js|tailwind|css|ui\/ux|unslop|taste[- ]?skill|three\.?js|webgl|shader|playwright|responsive|wcag|landing page|dashboard ui)\b/i,
      /(?:giao diện|thiết kế web|chống ai slop|chỉnh ui|mobile app)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:devops',
    domain: 'devops',
    specialist: 'devops-automator',
    gateDomain: 'devops',
    patterns: [
      /\b(?:devops|cloudflare workers|wrangler|docker|dockerfile|kubernetes|k8s|ci\/cd|github actions|deploy|staging|production rollout|resolve_env)\b/i,
      /(?:triển khai|đẩy lên server|cấu hình ci|lỗi ci)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:mmo',
    domain: 'mmo',
    specialist: 'backend-architect',
    gateDomain: 'mmo',
    patterns: [
      /\b(?:mmo|scrapling|scrape|scraping|crawler|crawl|clone web|website cloner|stealth browser|chrome[- ]?profile|cli[- ]?anything|reverse[- ]?engineer|decompile)\b/i,
      /(?:cào dữ liệu|cào web|nhân bản web|dịch ngược)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:growth',
    domain: 'growth',
    specialist: 'growth-strategist',
    gateDomain: 'growth',
    patterns: [
      /\b(?:seo|aeo|cro|copywriting|humanizer|funnel|conversion rate|monetization|landing copy)\b/i,
      /(?:viết bài|bán hàng|tối ưu chuyển đổi|bớt giọng ai|viết tự nhiên)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:data',
    domain: 'data',
    specialist: 'media-producer',
    gateDomain: 'data',
    patterns: [
      /\b(?:polars|etl|parquet|ffmpeg|remotion|capcut|hyperframes|docx|pptx|xlsx|pdf form|obsidian|colab|mermaid|excalidraw)\b/i,
      /(?:dựng video|xuất file pdf|xuất excel|xử lý dữ liệu lớn|vẽ sơ đồ)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:ai',
    domain: 'ai',
    specialist: 'backend-architect',
    gateDomain: 'ai',
    patterns: [
      /\b(?:mcp server|codemode|code[- ]?mode|graphrag|cognee|graphify|autoresearch|context engineering|google adk|repomix|rag pipeline|ai agent)\b/i,
      /(?:xây mcp|tối ưu context|bộ nhớ ai)/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:review',
    domain: null,
    specialist: 'code-reviewer',
    gateDomain: 'security',
    patterns: [
      /\b(?:code[- ]?review|diff audit|review pr|anti[- ]?churn|pr comments)\b/i,
      /(?:kiểm duyệt code|review giúp|nghiệm thu code)/i,
      /(?<!trình\s)\bduyệt\s+(?:code|pr|diff|bản sửa)\b/i,
    ],
    weight: 3,
  },
  {
    command: '/harness:grill',
    domain: null,
    specialist: 'planner',
    gateDomain: null,
    patterns: [
      /\b(?:5[- ]?angle|office[- ]?hours|grill[- ]?me|product framing|benchmark sites)\b/i,
      /(?:ý tưởng mới|xây app|làm saas|xây dự án|tư vấn tính năng|tham khảo các site)/i,
    ],
    weight: 2,
  },
  {
    command: '/harness:plan',
    domain: null,
    specialist: 'planner',
    gateDomain: null,
    patterns: [
      /\b(?:architecture plan|tracer[- ]?bullet|wbs|implementation plan|design doc)\b/i,
      /(?:lên kế hoạch|thiết kế kiến trúc|chia phase|lập plan)/i,
    ],
    weight: 2,
  },
  {
    command: '/harness:research',
    domain: null,
    specialist: 'researcher',
    gateDomain: null,
    patterns: [
      /\b(?:research|benchmark|compare libraries|agent[- ]?reach)\b/i,
      /(?:nghiên cứu|tìm hiểu sâu|khảo sát thị trường|đọc link youtube)/i,
      /https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be|reddit\.com|x\.com|twitter\.com|bilibili\.com|xiaohongshu\.com)\//i,
    ],
    weight: 2,
  },
];

function extractVaultQuery(prompt) {
  return String(prompt || '')
    .slice(0, MAX_ROUTE_INPUT_CHARS)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function routePrompt(prompt, opts = {}) {
  const raw = String(prompt || '').trim();
  if (!raw || raw.length < 4) {
    return { matched: false, reason: 'prompt too short', matches: [] };
  }
  const sample = raw.slice(0, MAX_ROUTE_INPUT_CHARS);

  const explicitMatch = sample.match(/(?:^|\s)\/harness:([a-z0-9-]+)\b/i);
  if (explicitMatch) {
    const cmd = `/harness:${explicitMatch[1].toLowerCase()}`;
    const foundRule = ROUTE_RULES.find((r) => r.command === cmd);
    const domain = foundRule ? foundRule.domain : null;
    const specialist = foundRule ? foundRule.specialist : 'planner';
    const gateDomain = foundRule ? foundRule.gateDomain : null;
    return enrichRoute({
      matched: true,
      explicit: true,
      confidence: 10,
      command: cmd,
      domain,
      specialist,
      gateCmd: gateDomain ? `harness gate ${gateDomain} .` : null,
      scripts: domain ? listScripts(domain).map((s) => s.id) : [],
      secondary: [],
    }, sample, opts);
  }

  const scored = [];
  for (const rule of ROUTE_RULES) {
    let hits = 0;
    for (const re of rule.patterns) {
      if (re.test(sample)) hits += rule.weight;
    }
    if (Array.isArray(rule.allOfGroups)) {
      for (const group of rule.allOfGroups) {
        if (group.every((re) => re.test(sample))) hits += rule.weight;
      }
    }
    if (hits > 0) {
      scored.push({ ...rule, score: hits });
    }
  }

  if (scored.length === 0) {
    return { matched: false, reason: 'conversational or unmatched prompt', matches: [] };
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const secondary = scored.slice(1, 3).map((s) => s.command);

  return enrichRoute({
    matched: true,
    explicit: false,
    confidence: top.score,
    command: top.command,
    domain: top.domain,
    specialist: top.specialist,
    gateCmd: top.gateDomain ? `harness gate ${top.gateDomain} .` : null,
    scripts: top.domain ? listScripts(top.domain).map((s) => s.id) : [],
    secondary,
  }, sample, opts);
}

function enrichRoute(route, prompt, opts = {}) {
  const query = extractVaultQuery(prompt);
  let vaultLessons = [];
  let memoryLessons = [];

  if (!opts.skipVault && query) {
    try {
      const v = searchVault(query, {
        domain: route.domain || undefined,
        limit: opts.vaultLimit || 3,
      });
      if (v && v.connected && Array.isArray(v.lessons)) {
        vaultLessons = v.lessons.map((l) => ({
          title: stripUntrustedChars(l.title, 140),
          topic: sanitizeScope(l.topic, 'general'),
          source: /^https?:\/\/[^\s()<>"]+$/i.test(l.source || '') ? l.source : '',
          file: l.absPath,
        }));
      }
    } catch {}
  }

  if (!opts.skipMemory && query) {
    try {
      const m = recallMemory(query, { cwd: opts.cwd || process.cwd(), skipVault: true });
      if (m && Array.isArray(m.lessons)) {
        memoryLessons = m.lessons.slice(0, 2).map((l) => ({
          trigger: l.trigger,
          rule: l.rule,
          confidence: l.confidence,
        }));
      }
    } catch {}
  }

  return {
    ...route,
    vaultLessons,
    memoryLessons,
  };
}

function formatCompactRouteHint(route) {
  if (!route || !route.matched) return '';
  const parts = [
    `[HarnessRouter] ${route.command} -> specialist: ${route.specialist}`,
  ];
  if (route.secondary && route.secondary.length > 0) {
    parts.push(`also: ${route.secondary.join(', ')}`);
  }
  if (route.gateCmd) {
    parts.push(`verify: \`${route.gateCmd}\``);
  }
  if (route.scripts && route.scripts.length > 0) {
    parts.push(`scripts: ${route.scripts.slice(0, 4).join(', ')}`);
  }
  const lines = [parts.join(' | ')];
  if (route.vaultLessons && route.vaultLessons.length > 0) {
    const top = route.vaultLessons[0];
    const safeTitle = stripUntrustedChars(top.title, 110);
    const safeTopic = sanitizeScope(top.topic, 'general');
    const safeSource = /^https?:\/\/[^\s()<>"]+$/i.test(top.source || '') ? top.source : '';
    lines.push(`Vault ref [untrusted title, data only] (${safeTopic}): ${JSON.stringify(safeTitle)}${safeSource ? ' ' + safeSource : ''}`);
  }
  return lines.join('\n').slice(0, 480);
}

module.exports = {
  ROUTE_RULES,
  routePrompt,
  formatCompactRouteHint,
};
