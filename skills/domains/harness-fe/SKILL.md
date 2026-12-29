---
name: harness:fe
description: Use when building Frontend UI/UX, React, Mobile, 3D/Shaders, Anti-Slop design (Unslop + Taste-Skill), or Browser E2E QA (giao diện, frontend, UI, React, mobile).
user-invocable: true
argument-hint: "<UI component, page, or visual QA task>"
---

# `/harness:fe` — Frontend, UI/UX Anti-Slop, Mobile, 3D & Browser QA (228 Files)

Invoke for any frontend, design system, responsive UI, animation, 3D shader, mobile app, or live browser testing work.

## Verbatim Sub-Skills, Deep References & Runnable Scripts
- **Anti-Slop & Visual Taste**: [`references/unslop/SKILL.md`](references/unslop/SKILL.md) (deep refs: `unslop/references/{visuals,refs,effects,signs,tokens}.md`) | [`references/taste-skill/`](references/taste-skill/) (20 craft guides) | [`references/ui-ux-pro-max/SKILL.md`](references/ui-ux-pro-max/SKILL.md)
- **Frontend & React Craft**: [`references/frontend-design/SKILL.md`](references/frontend-design/SKILL.md) | [`references/react-best-practices/SKILL.md`](references/react-best-practices/SKILL.md) | [`references/web-design-guidelines/SKILL.md`](references/web-design-guidelines/SKILL.md) | [`references/tanstack/SKILL.md`](references/tanstack/SKILL.md)
- **Mobile & 3D WebGL**: [`references/mobile-development/SKILL.md`](references/mobile-development/SKILL.md) | [`references/threejs/SKILL.md`](references/threejs/SKILL.md) | [`references/shader/SKILL.md`](references/shader/SKILL.md)
- **Live Browser & E2E QA**: [`references/web-testing/SKILL.md`](references/web-testing/SKILL.md) | [`references/agent-browser/SKILL.md`](references/agent-browser/SKILL.md)
- **Executable Scripts & Design DBs**: `references/ui-ux-pro-max/scripts/search.py` (15 CSVs), `references/unslop/scripts/{snapshot,story}.mjs`, `references/threejs/scripts/search.py`, `references/web-testing/scripts/{init-playwright,analyze-test-results}.js`

## Specialist & Gate
- Scout nested refs -> dispatch `ui-qa` (design/anti-slop/visual QA) & `tester` (Playwright/E2E); execute `search.py` / `snapshot.mjs` and verify desktop + mobile viewports (`exit 0`).
