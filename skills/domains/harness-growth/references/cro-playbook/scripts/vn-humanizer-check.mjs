#!/usr/bin/env node
/**
 * vn-humanizer-check.mjs — Deterministic Vietnamese & English AI-Tell Scorer & Linter.
 * Distilled from SuperGrads/claude-skill (humanizer-tieng-viet v3.3.0, MIT) Section 7 formula:
 *   score = min(100, round(rawPoints * 300 / wordCount) + rhythmPenalty)
 *
 * Flags:
 *   --self-check   Smoke test internal rules (exit 0)
 *   --json         Output structured JSON report
 *   --strict       Exit 1 if any Group H technical leak exists or AI score > 45
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// True Unicode word boundaries (JS `\b` is ASCII-only and fails on Vietnamese diacritics like `ỉ`, `ò`, `ệ`)
const WB_L = '(?<![\\p{L}\\p{N}])';
const WB_R = '(?![\\p{L}\\p{N}])';
const uRe = (body, flags = 'giu') => new RegExp(`${WB_L}(?:${body})${WB_R}`, flags);

const RULES = [
  // Group H (+10): Technical leaks, unfilled placeholders, outdated post-2025 admin units
  { id: 'H1-placeholder', weight: 10, group: 'H', re: /\[(?:Tên của bạn|Tên công ty|Điền [^\]]+|Your Name|Company Name)\]|(?<![\p{L}\p{N}])Ông\/Bà\s*(?:\.{3,}|…+)/giu, hint: 'Fill real value or mark [cần bổ sung: ...]' },
  { id: 'H3-tool-cite', weight: 10, group: 'H', re: /\boaicite\b|\bcontentReference\b|【\d+†[^】]*】/gu, hint: 'Remove leaked AI tool citation token' },
  { id: 'H4-assistant-bleed', weight: 10, group: 'H', re: /(?:^|\n)\s*(?:Dưới đây là (?:bản|bài|nội dung)|Hy vọng (?:bài viết|thông tin|nội dung) này hữu ích|Nếu bạn muốn,?\s*mình có thể|Bạn có muốn mình(?![\p{L}\p{N}])|Here is a (?:draft|revised)|I hope this helps!\s*Let me know)/gimu, hint: 'Strip assistant conversational wrapper' },
  { id: 'H6-think-bleed', weight: 10, group: 'H', re: /<\/?think>/giu, hint: 'Remove leaked <think> reasoning tag' },
  { id: 'H7-stale-admin', weight: 10, group: 'H', re: uRe('(?:UBND|Ủy ban nhân dân)\\s+huyện'), hint: 'Flag [cần kiểm tra]: district-level UBND ended 01/07/2025 under 2-tier local gov (ignore only if historical pre-07/2025 reference)' },

  // Group A & E1 (+6): Structural AI framing & sycophancy
  { id: 'E1-sycophancy', weight: 6, group: 'A', re: /(?:^|\n)\s*(?:Câu hỏi (?:rất )?hay!|Chắc chắn rồi!|Tuyệt vời!|Great question!|Certainly!|Absolutely!)/gimu, hint: 'Delete sycophantic opener' },
  { id: 'A1-not-only-but-also', weight: 6, group: 'A', re: uRe("không chỉ[^.!?\\n]{3,120}?mà còn|it['’]s not just[^.!?\\n]{3,80}?it['’]s"), hint: 'State the second clause directly instead of "Không chỉ X mà còn Y"' },
  { id: 'A3-fake-aphorism', weight: 6, group: 'A', re: uRe('suy cho cùng|xét đến cùng|bản chất của vấn đề là|at its core'), hint: 'Replace fake aphorism with a specific observation' },
  { id: 'A4-throat-clearing', weight: 6, group: 'A', re: uRe("hãy cùng (?:khám phá|tìm hiểu)|không để các bạn (?:phải )?chờ lâu|điểm mấu chốt nằm ở chỗ|let['’]s dive (?:right )?in"), hint: 'Cut throat-clearing runway; state the point immediately' },
  { id: 'A7-grandiose-era', weight: 6, group: 'A', re: uRe("trong bối cảnh [^,\\n]{3,60}? ngày nay|trong thời đại 4\\.0|trong kỷ nguyên số|in today['’]s fast-paced world"), hint: 'Open with a concrete fact, metric, or event instead of era clichés' },
  { id: 'A8-rally-closer', weight: 6, group: 'A', re: uRe('như vậy,\\s*qua những phân tích trên|mỗi chúng ta hãy cùng nhau'), hint: 'End on the strongest concrete fact or action' },
  { id: 'A9-empty-agreement', weight: 6, group: 'A', re: /(?:^|\n)\s*(?:Đúng vậy|Đúng chuyện đó|Chính xác|Chuẩn luôn|Hoàn toàn đúng)\.\s+/gmu, hint: 'Remove standalone empty agreement sentence' },

  // Groups B-F (+3): Connector spam, puffery & English AI buzzwords
  { id: 'B4-connector-opener', weight: 3, group: 'B', re: /(?:^|[.!?]\s+)(?:Bên cạnh đó|Hơn thế nữa|Không những vậy|Ngoài ra),/gmu, hint: 'Trim excessive sentence-initial connectors' },
  { id: 'C1-puffery-role', weight: 3, group: 'C', re: uRe('đóng vai trò (?:vô cùng |hết sức |cực kỳ )?(?:quan trọng|then chốt|không thể thiếu)|mang giá trị nhân văn sâu sắc|mở ra kỷ nguyên mới|đánh dấu bước ngoặt'), hint: 'State concretely what it does instead of puffery' },
  { id: 'EN-ai-buzzwords', weight: 3, group: 'EN', re: uRe('delve|tapestry|testament to|game-changer|revolutioniz(?:e|ing)|navigate the complexities'), hint: 'Replace AI buzzword with plain active English' },
];

const ADMIN_GENRE_RE = /(?:Nghị định\s*30\/2020|chủ trì,\s*phối hợp với|theo chức năng,\s*nhiệm vụ được giao|Kính gửi:)|\/\.$/mu;

function stripFrontmatterAndCodeLinear(rawText = '') {
  const lines = String(rawText || '').split(/\r?\n/);
  let startIdx = 0;
  if (lines[0] === '---') {
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i] === '---') {
        startIdx = i + 1;
        break;
      }
    }
  }
  const out = [];
  let fenceChar = '';
  let fenceLen = 0;
  for (let i = startIdx; i < lines.length; i += 1) {
    const ln = lines[i];
    const trimmed = ln.trimStart();
    if (!fenceChar) {
      const ch = trimmed[0];
      if (ch === '`' || ch === '~') {
        let count = 0;
        while (count < trimmed.length && trimmed[count] === ch) count += 1;
        if (count >= 3 && (ch === '~' || !trimmed.slice(count).includes('`'))) {
          fenceChar = ch;
          fenceLen = count;
          continue;
        }
      }
      out.push(ln.replace(/`[^`\n]+`/g, 'code'));
    } else if (trimmed[0] === fenceChar) {
      let count = 0;
      while (count < trimmed.length && trimmed[count] === fenceChar) count += 1;
      if (count >= fenceLen && trimmed.slice(count).trim() === '') {
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }
  return out.join('\n');
}

export function analyzeHumanizerText(rawText = '') {
  const stripped = stripFrontmatterAndCodeLinear(String(rawText || '').normalize('NFC'));

  const words = stripped.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  if (wordCount === 0) {
    return { wordCount: 0, rawPoints: 0, rhythmPenalty: 0, score: 0, band: 'clean', isAdminGenre: false, findings: [] };
  }

  const isAdminGenre = ADMIN_GENRE_RE.test(stripped);
  const findings = [];
  let rawPoints = 0;

  for (const rule of RULES) {
    const matches = [...stripped.matchAll(rule.re)];
    if (matches.length === 0) continue;
    // B4 single connector is normal human prose; count only when repeated (>=2)
    if (rule.id === 'B4-connector-opener' && matches.length < 2) continue;
    const pts = matches.length * rule.weight;
    rawPoints += pts;
    findings.push({
      id: rule.id,
      group: rule.group,
      count: matches.length,
      points: pts,
      sample: matches[0][0].trim().slice(0, 80),
      hint: rule.hint,
    });
  }

  // Uniform sentence-length rhythm detector (+10 if >=4 prose sentences have maxLen < 2 * minLen)
  const sentences = stripped
    .split(/[.!?]+\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[|>#\-*\d]/.test(s))
    .map((s) => s.split(/\s+/).filter(Boolean).length)
    .filter((len) => len >= 3);

  let rhythmPenalty = 0;
  if (!isAdminGenre && sentences.length >= 4) {
    let minLen = Infinity;
    let maxLen = 0;
    for (const n of sentences) {
      if (n < minLen) minLen = n;
      if (n > maxLen) maxLen = n;
    }
    if (minLen > 0 && maxLen < minLen * 2) {
      rhythmPenalty = 10;
    }
  }

  const scaled = Math.round((rawPoints * 300) / Math.max(wordCount, 20));
  const score = Math.min(100, Math.max(0, scaled + rhythmPenalty));
  const band = score <= 20 ? 'human-like' : score <= 45 ? 'light-ai-traces' : score <= 70 ? 'clear-ai-tone' : 'heavy-ai-slop';

  return { wordCount, rawPoints, rhythmPenalty, score, band, isAdminGenre, findings };
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectCli) {
  const args = process.argv.slice(2);
  if (args.includes('--self-check')) {
    const bad = analyzeHumanizerText(
      'Chắc chắn rồi! Trong thời đại 4.0, AI không chỉ đóng vai trò vô cùng quan trọng mà còn mở ra kỷ nguyên mới. Dưới đây là bài viết cho [Tên của bạn].'
    );
    const good = analyzeHumanizerText(
      'Tuần này mình thử đưa log 3 tháng của dây chuyền vào mô hình phân loại. Gom được 12 nhóm lỗi trong 4 phút, sai mất 2 nhóm nên vẫn phải rà lại tay nhưng đỡ hẳn một buổi tối.'
    );
    if (bad.score <= 45 || good.score > 20) {
      console.error(`FAIL: self-check calibration mismatch (bad=${bad.score}, good=${good.score})`);
      process.exit(1);
    }
    console.log(`PASS: vn-humanizer-check.mjs ready (slop=${bad.score}/100, human=${good.score}/100)`);
    process.exit(0);
  }

  const strict = args.includes('--strict');
  const asJson = args.includes('--json');
  const fileArg = args.find((a) => !a.startsWith('--'));
  if (!fileArg) {
    console.log('Usage: node vn-humanizer-check.mjs <file.md|file.txt> [--strict] [--json] [--self-check]');
    process.exit(0);
  }
  const target = resolve(fileArg);
  if (!existsSync(target) || !statSync(target).isFile()) {
    console.error(`FAIL: File not found: ${target}`);
    process.exit(1);
  }

  const res = analyzeHumanizerText(readFileSync(target, 'utf8'));
  const hasGroupH = res.findings.some((f) => f.group === 'H');
  if (asJson) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(`VN-HUMANIZER: score=${res.score}/100 (${res.band}, words=${res.wordCount}, findings=${res.findings.length})`);
    for (const f of res.findings) {
      console.log(`  [${f.id}] x${f.count} (+${f.points}): "${f.sample}" -> ${f.hint}`);
    }
  }
  if (strict && (hasGroupH || res.score > 45)) {
    process.exit(1);
  }
  process.exit(0);
}
