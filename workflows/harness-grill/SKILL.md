---
name: harness:grill
description: Relentless Socratic alignment, product framing (gstack office-hours), and shared domain glossary + ADR creation (Matt Pocock grill-with-docs).
user-invocable: true
disable-model-invocation: true
argument-hint: "<idea, feature, or problem>"
---

# `/harness:grill` — Socratic Alignment, Product Framing & Domain Glossary

Use before `/harness:spec` and `/harness:plan` whenever requirements are ambiguous, high-stakes, or cross-domain.

## Verbatim Playbooks (Read Matching Branch)
- **Code & domain modeling**: [`references/matt-grill-with-docs.md`](references/matt-grill-with-docs.md) (updates `GLOSSARY.md` & ADRs inline)
- **Non-code / general grilling**: [`references/matt-grill-me.md`](references/matt-grill-me.md)
- **Startup / monetization product framing**: [`references/gstack-office-hours.md`](references/gstack-office-hours.md)

## Steps
1. **Scout before asking**: Inspect repo files, `README.md`, and `docs/GLOSSARY.md` first so you never ask what disk already answers.
2. **Pressure-test premise**: Clarify commercial vs learning goal, target user pain, narrowest valuable wedge, and explicit Non-Goals.
3. **Walk every decision branch**: Ask 1–3 focused questions per turn with a concrete recommended default until zero major ambiguities remain.
4. **Lock shared language**: Record crisp 1-line definitions in `docs/GLOSSARY.md` and non-obvious decisions in `docs/adr/`.

## Done means
- Goal, user outcome, Non-Goals, and critical trade-offs are locked with zero remaining ambiguity; ready for `/harness:spec`.
