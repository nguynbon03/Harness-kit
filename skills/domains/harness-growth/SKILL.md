---
name: harness:growth
description: Use for SEO/AEO, Copywriting, CRO funnels, English Humanizer (blader/humanizer), Vietnamese Humanizer (78 voices), or monetization (SEO, viết bài, copywriting, bán hàng, humanizer).
user-invocable: true
argument-hint: "<landing page, SEO audit, or copy task>"
---

# `/harness:growth` — Growth, SEO/AEO, CRO & Humanized Copy

Invoke for conversion copywriting, SEO/AEO audits, e-commerce CRO, solopreneur monetization, and natural EN/VI rewriting.

## Verbatim Sub-Skills & Playbooks
- **Humanizers & Anti-Slop Text (EN + VI)**: [`references/humanizer/SKILL.md`](references/humanizer/SKILL.md) | [`references/humanizer-tieng-viet/SKILL.md`](references/humanizer-tieng-viet/SKILL.md) | [`references/unslop-text/SKILL.md`](references/unslop-text/SKILL.md) (`scripts/unslop.mjs`)
- **Copywriting, Brand Voice, SEO & CRO**: [`references/copywriting/SKILL.md`](references/copywriting/SKILL.md) | [`references/blog-draft/SKILL.md`](references/blog-draft/SKILL.md) | [`references/brand-voice/SKILL.md`](references/brand-voice/SKILL.md) | [`references/growth-seo-cro/SKILL.md`](references/growth-seo-cro/SKILL.md) | [`references/cro-playbook/SKILL.md`](references/cro-playbook/SKILL.md) | `references/matt-writing/`
- **Solopreneur Intel**: [`references/solopreneur-work-intel/SKILL.md`](references/solopreneur-work-intel/SKILL.md)
- **Executable Scripts & Gates**: `references/growth-seo-cro/scripts/{seo-audit-check,vn-humanizer-check}.mjs`, `references/unslop-text/scripts/unslop.mjs`, `references/solopreneur-work-intel/scripts/work-intel-gate.mjs`, `references/copywriting/scripts/extract-writing-styles.py`

## Specialist & Gate
- Pair with `growth-strategist`; execute `seo-audit-check.mjs` / `vn-humanizer-check.mjs` / `work-intel-gate.mjs` and verify clickable market URLs + natural zero-slop voice.
