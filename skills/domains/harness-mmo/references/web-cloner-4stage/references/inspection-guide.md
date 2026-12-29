# 4-Stage Fail-Closed Website Inspection & Recreation Guide

> Prevents fabricated layouts, invented CSS tokens, and unverified visual clones.

## 1. Mandatory 4-Stage Workflow (`Map -> Observe -> Build -> Compare`)
1. **Stage 1 — Map (Structure & Sections)**: Capture live page structure via Playwright (`browser_navigate`, `browser_snapshot`) or `defuddle`/`firecrawl` without guessing hidden routes.
   - **Fail-Closed Rule**: If target URL hits Login wall, CAPTCHA/Turnstile, or HTTP block, **STOP immediately** and report the exact blocker. Never invent fallback mock HTML pretending to be the target site.
2. **Stage 2 — Observe (Real Tokens, Typography, Motion & Evidence)**:
   - Record real viewport dimensions, computed CSS colors/fonts (`get_css_styles`), layout spacing, and save real screenshots into `evidence/` (e.g., `evidence/desktop.png`, `evidence/mobile.png`).
   - Extract real Framer/CSS animation curves (`references/framer-and-motion.md`) rather than guessing generic fade transitions.
3. **Stage 3 — Build (Surgical Implementation)**:
   - Build semantic HTML/CSS/React matching observed proportions, responsive grids, and accessibility contrast.
   - Include `/* Hallmark */` CSS header and keep `html, body { overflow-x: clip; }`.
4. **Stage 4 — Compare & Dual-Gate Verification**:
   - Re-open rendered page in live browser, compare side-by-side against `evidence/`, and run:
     - `node skills/web-cloner-4stage/scripts/clone-check.mjs <dir>` (verifies `index.html` + `evidence/*.png`)
     - `node skills/fe-anti-slop/scripts/fe-gate.mjs <target>` (verifies `taste-skill`, `hallmark`, and `impeccable` if installed)
