---
name: grill
description: Interview the user relentlessly to resolve ambiguous requirements, lock shared vocabulary, and expose hidden edge cases.
user-invocable: true
disable-model-invocation: true
argument-hint: "<idea, feature, or problem>"
---

# `/grill` — Socratic Alignment & Domain Glossary

Use before writing a spec or plan whenever requirements are fuzzy, high-stakes, or cross-domain.

## Steps
1. **Look before asking**: Inspect the existing codebase, `README.md`, and `GLOSSARY.md` (if present) so you never ask questions the repo already answers.
2. **Challenge scope & goal**: Clarify whether this is commercial/production vs learning/experiment, who the user is, and what the narrowest valuable wedge looks like.
3. **Walk the decision tree**: Ask concise, focused questions (1–3 per turn) resolving each branch: data model, failure modes, auth/permissions, non-goals, and trade-offs. Provide a recommended default for every question.
4. **Lock shared language**: When domain terms or key decisions stabilize, update `docs/GLOSSARY.md` (crisp 1-line definitions) and record non-obvious architectural choices as short ADRs in `docs/adr/`.

## Done means
- Zero major ambiguities remain on goal, scope, non-goals, or critical edge cases.
- Ready to run `/plan` with a crisp 1-paragraph problem & scope summary.
