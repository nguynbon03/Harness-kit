---
name: domain-modeling
description: Shared project glossary, lightweight ADRs, and deep-module design with small interfaces and clean seams.
---

# Domain Modeling & Deep Modules

Use when designing new modules, refactoring messy boundaries, or aligning domain terminology.

## Steps
1. **Name concepts once**: Record crisp 1-line definitions in `docs/GLOSSARY.md` when domain terms recur across code and specs.
2. **Design deep modules**: Prefer modules with small, stable public interfaces that hide complex internals over fragmented pass-through wrappers.
3. **Record non-obvious decisions**: Create a short `docs/adr/NNNN-<slug>.md` (Context, Decision, Consequences) only when a choice is hard to reverse or contradicts defaults.

## Deep Playbook References
- [`references/matt-domain-modeling.md`](references/matt-domain-modeling.md), [`references/matt-codebase-design.md`](references/matt-codebase-design.md), [`references/improve-codebase-architecture/SKILL.md`](references/improve-codebase-architecture/SKILL.md) ([`HTML-REPORT.md`](references/improve-codebase-architecture/HTML-REPORT.md))

## Done means
- Public interfaces are small, testable through their boundary, and consistent with the project glossary.
