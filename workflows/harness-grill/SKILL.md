---
name: harness:grill
description: 5-angle product consultant (End-User UX, Business, Ops, Tech/4-Flow, Security) using live benchmark sites, proactive missing-feature defaults, and domain glossary + ADR framing.
user-invocable: true
argument-hint: "<idea, feature, or problem>"
---

# `/harness:grill` — 5-Angle Product Consultant, Benchmark Parity & Domain Glossary

Use before `/harness:spec` and `/harness:plan` whenever requirements are ambiguous, high-stakes, cross-domain, or when the user gives a brief request and needs proactive domain guidance.

## Verbatim Playbooks (Read Matching Branch)
- **5-Angle Consultant & Benchmark Parity**: [`references/multi-angle-consultant.md`](references/multi-angle-consultant.md)
- **Design-Tree Frontier Interview (core `grilling` engine)**: [`references/matt-grilling.md`](references/matt-grilling.md)
- **Code & domain modeling**: [`references/matt-grill-with-docs.md`](references/matt-grill-with-docs.md) (updates `GLOSSARY.md` & ADRs inline)
- **Non-code / general grilling & questionnaires**: [`references/matt-grill-me.md`](references/matt-grill-me.md) | [`references/matt-to-questionnaire.md`](references/matt-to-questionnaire.md) | [`references/matt-ask/SKILL.md`](references/matt-ask/SKILL.md) ([`PHASE-BOUNDARIES.md`](references/matt-ask/PHASE-BOUNDARIES.md))
- **Startup / monetization product framing**: [`references/gstack-office-hours.md`](references/gstack-office-hours.md)
- **Pre-code intent alignment & prompt deepening (`cursor/plugins` `pstack`)**: [`references/pstack/in-your-own-words/SKILL.md`](references/pstack/in-your-own-words/SKILL.md) | [`references/pstack/reframe/SKILL.md`](references/pstack/reframe/SKILL.md) | [`references/pstack/sharpen/SKILL.md`](references/pstack/sharpen/SKILL.md)

## Steps
1. **Scout before asking**: Inspect repo files, `README.md`, `docs/GLOSSARY.md`, `harness vault search`, and live benchmark teardowns from `/harness:research` first so you never ask what disk or real sites already answer.
2. **Examine all 5 Angles**:
   - **(1) End-User UX & Flows** · **(2) Business & Monetization** · **(3) Operations & Admin** · **(4) Technical & 4 Edge Flows** · **(5) Security, Trust & Compliance**.
3. **Proactively Suggest Missing Features & Sensible Defaults**: When the user has less domain experience or omitted standard category features seen on live benchmark sites, present a concise Missing Features table (`MVP` vs `Phase 2`) with 1 concrete **(Recommended)** default per decision.
4. **Walk remaining ambiguities & lock language**: Ask only 2–4 high-leverage questions per turn until zero major ambiguities remain; record 1-line definitions in `docs/GLOSSARY.md` and key trade-offs in `docs/adr/`.

## Done means
- All 5 angles, benchmark parity suggestions, Goal, Non-Goals, and critical trade-offs are locked with zero remaining ambiguity; ready for `/harness:spec`.
