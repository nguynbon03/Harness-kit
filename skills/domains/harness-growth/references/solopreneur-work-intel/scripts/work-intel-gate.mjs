#!/usr/bin/env node
/**
 * work-intel-gate.mjs — Deterministic verifier for 5-Part SOP Contracts,
 * V2 (Velocity x Longevity) Delivery Plans, and AEO Proof Readiness.
 *
 * Usage:
 *   node skills/solopreneur-work-intel/scripts/work-intel-gate.mjs --self-check
 *   node skills/solopreneur-work-intel/scripts/work-intel-gate.mjs <sop-or-plan.md>
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function validateWorkIntelDoc(text, mode = 'auto') {
  const raw = String(text || '');
  const issues = [];
  const detectedMode =
    mode !== 'auto'
      ? mode
      : /\b(SOP|quy trình|checklist bàn giao)\b/i.test(raw)
        ? 'sop'
        : /\b(AEO|AI\s+Citation|Perplexity|ChatGPT\s+Search|direct\s+answer)\b/i.test(raw) && !/(first value date|30[\/ -]*90[\/ -]*180)/i.test(raw)
          ? 'aeo'
          : 'v2';

  if (detectedMode === 'sop') {
    const required = [
      ['Trigger / Khi nào chạy', /(trigger|khi nào bắt đầu|điểm kích hoạt)/i],
      ['Input / Đầu vào', /(input|đầu vào|tài liệu cần)/i],
      ['Steps / Các bước', /(steps|các bước|quy trình thực hiện)/i],
      ['Done Criteria / Tiêu chí xong', /(done criteria|tiêu chí hoàn thành|tiêu chí xong|nghiệm thu)/i],
      ['Exceptions / Ngoại lệ dừng', /(exception|ngoại lệ|khi nào dừng|xin duyệt)/i],
    ];
    for (const [label, re] of required) {
      if (!re.test(raw)) issues.push(`SOP missing required section: ${label}`);
    }
  } else if (detectedMode === 'aeo') {
    if (!/(^|\n)\|[^|\n]+\|[^|\n]+\|/m.test(raw)) {
      issues.push('AEO brief missing structured Markdown comparison/fact table for AI citation.');
    }
    if (!/(https?:\/\/[^\s]+|source|nguồn|citation|trích dẫn)/i.test(raw)) {
      issues.push('AEO brief missing verifiable sources or citation anchors.');
    }
    if (raw.trim().length < 120) {
      issues.push('AEO brief is too short (<120 chars) for standalone direct-answer citation.');
    }
  } else {
    if (!/(first value date|ngày có giá trị đầu tiên|mốc giá trị đầu)/i.test(raw)) {
      issues.push('V2 plan missing explicit First Value Date commitment.');
    }
    if (!/(30[\/ -]*90[\/ -]*180|30 ngày.*90 ngày)/i.test(raw)) {
      issues.push('V2 plan missing 30/90/180-day Longevity review milestones.');
    }
    if (!/(handover|bàn giao|transfer)/i.test(raw)) {
      issues.push('V2 plan missing Transfer / Handover Checklist.');
    }
  }

  return { ok: issues.length === 0, mode: detectedMode, issues };
}

const args = process.argv.slice(2);
if (args.includes('--self-check')) {
  const validSop = `
# SOP Bàn Giao Dự Án
- Trigger: Khi hoàn tất staging QA.
- Input: Repo Git, tài khoản Cloudflare, checklist khách hàng.
- Steps: 1. Chuyển quyền repo 2. Đổi secret 3. Hướng dẫn vận hành.
- Done Criteria: Khách tự chạy được 1 luồng thật không cần dev.
- Exceptions: Nếu cổng thanh toán chưa duyệt KYC thì dừng và xin duyệt tay.
`;
  const validV2 = `
# Kế hoạch Triển Khai B2B + AEO
- First Value Date: 2026-12-01
- Handover bàn giao toàn bộ source, OAuth riêng và tài liệu SOP.
- Đo lường bền vững tại mốc 30/90/180 ngày kèm tỷ lệ AI Citation trên ChatGPT/Perplexity.
`;
  const brokenSop = `# SOP làm đại\nBước 1: Mở AI viết hợp đồng luôn.`;

  const s1 = validateWorkIntelDoc(validSop, 'sop');
  const s2 = validateWorkIntelDoc(validV2, 'v2');
  const s3 = validateWorkIntelDoc(brokenSop, 'sop');

  if (!s1.ok || !s2.ok || s3.ok) {
    console.error('FAIL: work-intel-gate self-check failed', { s1, s2, s3 });
    process.exit(1);
  }
  console.log('PASS: work-intel-gate.mjs --self-check verified 5-part SOP contract & V2 (First Value Date + Handover + 30/90/180d).');
  process.exit(0);
}

const modeIdx = args.indexOf('--mode');
const explicitMode = modeIdx !== -1 && args[modeIdx + 1] ? args[modeIdx + 1] : 'auto';
const target = args.find((a, idx) => !a.startsWith('--') && (modeIdx === -1 || idx !== modeIdx + 1));
if (!target) {
  console.error('Usage: node work-intel-gate.mjs --self-check | <sop-or-v2-plan.md> [--mode sop|v2|aeo]');
  process.exit(2);
}

const full = resolve(target);
if (!existsSync(full)) {
  console.error(`FAIL: File not found: ${full}`);
  process.exit(1);
}

const res = validateWorkIntelDoc(readFileSync(full, 'utf8'), explicitMode);
if (!res.ok) {
  for (const err of res.issues) console.error(`FAIL [${res.mode}]: ${err}`);
  process.exit(1);
}
console.log(`PASS: ${target} passed work-intel-gate (${res.mode} mode).`);
