---
name: web-cloner-4stage
description: 4-stage website inspection and recreation workflow (Map -> Observe -> Build -> Compare) with Framer motion breakdown. Use when cloning reference layouts. Not for SQL queries.
layer: skill
kit: fe-kit
trigger_keywords: clone-website, website-cloner, framer-breakdown, recreate-ui, nhân bản web
user-invocable: false
---

# `web-cloner-4stage`

> Department: `fe-kit` | Fail-closed 4-stage website inspection & recreation (`Map -> Observe -> Build -> Compare`), real `evidence/` capture, Framer choreography extraction, and dual clone + anti-slop verification.

## Inputs
- Reference live URL or authorized local HTML/screenshots, target frontend directory `<target-dir>` (React/Next/Vue/HTML), and task brief from `_ai/tasks/TASK-XX/spec.md` and `_ai/HANDOFF.md`.

## References
| Reference | When to read |
| :--- | :--- |
| [4-Stage Fail-Closed Inspection Guide](references/inspection-guide.md) | Running sequential `Map -> Observe -> Build -> Compare`, saving `evidence/` screenshots, and enforcing fail-closed stops on login/CAPTCHA blocks. |
| [Framer & Motion Choreography Breakdown](references/framer-and-motion.md) | Extracting visible breakpoint variants (`data-framer-name`), scroll-reveal states, AVIF/font byte formats, and standalone animated SVG defs. |

## Procedure
1. Look: Recall prior UI recreation lessons via `mykit memory recall "web cloner framer"` and `~/.mykit/brain/canon/`, and read [4-Stage Fail-Closed Inspection Guide](references/inspection-guide.md) (plus [Framer & Motion Choreography Breakdown](references/framer-and-motion.md) on animated or Framer-built pages).
2. Stage 1 & 2 — Map & Observe live evidence (Fail-Closed): Navigate with `playwright` (`browser_navigate`, `browser_snapshot`, `browser_take_screenshot`) and `chrome-devtools` (`get_css_styles`, `list_console_messages`); scroll below the fold at desktop (`1440px`) and mobile (`375px`) viewports, save real screenshots + computed token specs into `<target-dir>/evidence/`, and halt immediately with an honest blocker report if the URL hits a Login wall, CAPTCHA, or Turnstile gate.
3. Stage 3 — Build from observed tokens & motion: Implement semantic components matching observed grid ratios, font weights (`@font-face` verified against actual font bytes), `currentSrc` image formats, standalone SVG namespaces/defs, sticky-scroll choreography, `/* Hallmark */` CSS header, and `html, body { overflow-x: clip; }`.
4. Stage 4 — Compare side-by-side & separate review (`Hunter != Verifier`): `frontend-developer` opens the local build in `playwright` alongside `evidence/` screenshots to reconcile spacing, contrast, and responsive breakpoints; `ui-finish-gate-reviewer` independently audits visual fidelity, console cleanliness, and WCAG contrast.
5. Verify: Run `node "$HOME/.mykit/skills/web-cloner-4stage/scripts/clone-check.mjs" <target-dir>` AND `node "$HOME/.mykit/skills/fe-anti-slop/scripts/fe-gate.mjs" <target-dir> --app`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| :--- | :--- |
| Fabricating a guessed layout from memory when a URL hits CAPTCHA or login wall | Violates anti-fabrication integrity; always fail closed immediately and ask the user for unlocked screenshots or authenticated session access. |
| Copying hidden Framer duplicate DOM nodes or generated hash classnames | Bloats markup and breaks responsive breakpoints; instead inspect *visible* computed styles per viewport and group by semantic sections. |
| Taking a single top-of-page screenshot without scrolling through reveal triggers | Leaves below-the-fold scroll animations invisible; always scroll full page height and capture initial + revealed states into `evidence/`. |
| Declaring clone completion without running both `clone-check.mjs` and `fe-gate.mjs` | Ships missing assets, horizontal overflow, or generic AI-slop defaults; always pass both deterministic gates and live browser comparison. |

## Done means
- [ ] Real captured reference screenshots and computed style observations exist in `<target-dir>/evidence/` across desktop and mobile viewports.
- [ ] Rebuilt UI matches observed layout proportions, verified font weights/SVG defs, and motion curves with `0` browser console errors or horizontal overflow.
- [ ] Independent `ui-finish-gate-reviewer` confirmed side-by-side visual parity against `evidence/`.
- [ ] `node "$HOME/.mykit/skills/web-cloner-4stage/scripts/clone-check.mjs" <target-dir>` and `node "$HOME/.mykit/skills/fe-anti-slop/scripts/fe-gate.mjs" <target-dir> --app` both exited `0` after the final edit.

## Guard
- Alone: Captures read-only screenshots/CSS styles on public URLs into `evidence/`, builds local frontend components, and runs `scripts/clone-check.mjs` + `fe-gate.mjs`.
- Asks first: Before cloning proprietary third-party brand trademarks verbatim into commercial deliverables or modifying shared design-system tokens.
- Never: Solve/bypass CAPTCHA or login walls, fabricate UI when live inspection fails, or claim verified before `scripts/clone-check.mjs` exits `0`.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/web-cloner-4stage/...` execution paths.
- 2026-11-17 v3.2.0: Added fail-closed anti-fabrication guard requiring real DOM/screenshot evidence.
- 2026-11-17 v3.1.0: Integrated upstream skill assets into modular `skills/web-cloner-4stage`.
