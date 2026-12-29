---
name: harness:fe
description: Use when building Frontend UI/UX, React, Mobile, 3D/Shaders, Anti-Slop design (Unslop + Taste-Skill), or Browser E2E QA (giao diện, frontend, UI, React, mobile).
user-invocable: true
argument-hint: "<UI component, page, or visual QA task>"
---

# `/harness:fe` — Frontend, UI/UX Anti-Slop, Design Systems, Mobile, 3D & Browser QA

Invoke for any frontend, design system, responsive UI, animation, 3D shader, mobile app, or live browser testing work.

## Verbatim Sub-Skills, Deep References & Runnable Scripts
- **Anti-Slop, Brand Specs & Visual Taste**: [`references/unslop/SKILL.md`](references/unslop/SKILL.md) | [`references/taste-skill/SKILL.md`](references/taste-skill/SKILL.md) (v4+ refs, 15 subskills, 13 JSON DBs, scripts/tools) | `references/design-md/` (84 brand `DESIGN.md` + `scripts/use-brand-design-md.cjs`) | `references/hallmark-themes/` (50 themes + `sloplint.mjs`) | [`references/ui-ux-pro-max/SKILL.md`](references/ui-ux-pro-max/SKILL.md)
- **Frontend, Styling & React Craft**: [`references/frontend-design/SKILL.md`](references/frontend-design/SKILL.md) | [`references/frontend-development/SKILL.md`](references/frontend-development/SKILL.md) | [`references/ui-styling/SKILL.md`](references/ui-styling/SKILL.md) | [`references/design/SKILL.md`](references/design/SKILL.md) | [`references/stitch/SKILL.md`](references/stitch/SKILL.md) | [`references/mintlify/SKILL.md`](references/mintlify/SKILL.md) | [`references/react-best-practices/SKILL.md`](references/react-best-practices/SKILL.md) | [`references/web-design-guidelines/SKILL.md`](references/web-design-guidelines/SKILL.md) | [`references/tanstack/SKILL.md`](references/tanstack/SKILL.md)
- **ECC Polyglot FE, WCAG 2.2, Slides & Mobile (`affaan-m/ECC`)**: [`references/ecc-fe/frontend-a11y/SKILL.md`](references/ecc-fe/frontend-a11y/SKILL.md) | [`references/ecc-fe/a11y-architect.md`](references/ecc-fe/a11y-architect.md) | [`references/ecc-fe/make-interfaces-feel-better/SKILL.md`](references/ecc-fe/make-interfaces-feel-better/SKILL.md) | [`references/ecc-fe/click-path-audit/SKILL.md`](references/ecc-fe/click-path-audit/SKILL.md) | [`references/ecc-fe/liquid-glass-design/SKILL.md`](references/ecc-fe/liquid-glass-design/SKILL.md) | [`references/ecc-fe/frontend-slides/SKILL.md`](references/ecc-fe/frontend-slides/SKILL.md) | `references/ecc-fe/{vue-patterns,nuxt4-patterns,react-testing,dart-flutter-patterns,flutter-dart-code-review,swift-*,swiftui-patterns,android-clean-architecture,compose-multiplatform-patterns,react-native-patterns}/SKILL.md`
- **Mobile, Motion & 3D WebGL**: [`references/mobile-development/SKILL.md`](references/mobile-development/SKILL.md) | [`references/threejs/SKILL.md`](references/threejs/SKILL.md) | [`references/shader/SKILL.md`](references/shader/SKILL.md) | `references/motion-3d/emilkowalski-motion-playbook.md`
- **Live Browser & E2E QA**: [`references/web-testing/SKILL.md`](references/web-testing/SKILL.md) | [`references/playwright-interactive/SKILL.md`](references/playwright-interactive/SKILL.md) | [`references/agent-browser/SKILL.md`](references/agent-browser/SKILL.md) | `references/impeccable/scripts/live-browser.js`
- **Executable Scripts & Design DBs**: `references/ui-ux-pro-max/scripts/search.py`, `references/unslop/scripts/{snapshot,story}.mjs`, `references/unslop/scripts-extra/gate-check.mjs`, `references/hallmark-themes/vendor/scripts/sloplint.mjs`, `references/ui-styling/scripts/{shadcn_add,tailwind_config_gen}.py`, `references/threejs/scripts/search.py`, `references/web-testing/scripts/{init-playwright,analyze-test-results}.js`

## Specialist & Gate
- Scout nested refs -> dispatch `frontend-engineer` (write-capable UI/design-system build), run `harness gate fe .` (`sloplint` + `motion-verify` + `design-md-verify`) & `harness script run ui-ux-search`, then hand off to read-only `ui-qa` (visual/a11y QA) & `tester` (Playwright/E2E) (`exit 0`).
