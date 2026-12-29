# Domain Glossary (`GLOSSARY.md`) & Lightweight ADRs (`docs/adr/`)

> Attribution: Adapted from `mattpocock/skills` (`domain-modeling`, `grill-with-docs`, MIT) & Eric Evans (DDD).

## 1. Create Lazily (Never Pre-Scaffold Empty Files)

- Create `docs/GLOSSARY.md` only when the first domain term is agreed.
- Create `docs/adr/NNNN-slug.md` only when the first qualifying architectural decision arises.

## 2. Ubiquitous Language Rules (`docs/GLOSSARY.md`)

- **Purpose**: Replace 20-word circumlocutions with 1 precise domain word across conversation, WBS, code symbols, and tests.
- **Zero implementation details**: keep file paths, frameworks, SQL types, `()`, and `*Service` / `*Controller` / `*Impl` / `*Repository` out of `GLOSSARY.md`.
- **Format per term**:
  - **Term**: clear 1–2 sentence business definition + invariants + `_Avoid_:` overloaded synonyms.
- **Challenge drift immediately**: if conversation or code mixes conflicting meanings (e.g. `Customer` vs `User`, partial vs full `Order` cancellation), clarify and update `GLOSSARY.md` inline.

## 3. 3-Condition Bar for ADRs (`docs/adr/NNNN-slug.md`)

Write an ADR only when **all three** hold:
1. **Hard to reverse**: changing mind later carries high migration cost.
2. **Surprising without context**: a future maintainer will ask "why did they choose this?".
3. **Real trade-off**: genuine alternatives existed and one was chosen for specific reasons.

Use sequential 4-digit prefixes (`0001-slug.md`, `0002-slug.md`, zero gaps/duplicates):
`## Context` (1–2 sentences) · `## Decision` (1–2 sentences) · `## Consequences` (trade-offs accepted).
