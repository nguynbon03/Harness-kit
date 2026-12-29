---
name: harness:init
description: Initialize any project (company app, SaaS, MMO, reverse) with LAW.md, ARCHITECTURE.md (Mermaid), WBS.md, OPENAPI_V1.md, GLOSSARY.md, _ai/ handoff state, and harness validation.
user-invocable: true
disable-model-invocation: true
argument-hint: "[project-type: saas|company|mmo|reverse]"
---

# `/harness:init` — Full Project Governance & Progress Scaffold

Use at the start of any project so every future session immediately sees the architecture, laws, API contracts, WBS progress, and dated execution plan.

## Bundled Verifier & Scaffold Scripts (`walkinglabs/learn-harness-engineering`)
- **Structural harness auditor & generator**: `node workflows/harness-init/scripts/validate-harness.mjs <repo-dir>`, `create-harness.mjs`, `run-benchmark.mjs`, `render-assessment-html.mjs`, `audit-harness.sh` + templates in `templates/harness-creator/`.

## Steps
1. **Scan Existing Repo First**: Inspect directory tree, `package.json`/`pyproject.toml`/`Cargo.toml`, git remotes, routes, and schemas (use `graphify` + `serena` if large). Never overwrite existing project files without confirming.
2. **Scaffold Governance & Living Docs** (from `templates/project-starter/`):
   - `docs/LAW.md` — non-negotiable engineering, security, and domain invariants.
   - `docs/ARCHITECTURE.md` — system boundaries + Dark-Mode-safe Mermaid architecture & data-flow diagrams.
   - `docs/WBS.md` — dated Work Breakdown Structure with status checkboxes (`[ ]` / `[x]`) so every session sees exact progress.
   - `docs/api/OPENAPI_V1.md` — API endpoints, request/response schemas, authz rules, and error codes.
   - `docs/GLOSSARY.md` — shared domain terms.
   - `_ai/TASKS.md`, `_ai/DECISIONS.md`, `_ai/HANDOFF.md` — live session continuity state.
3. **Create Dated Initial Plan & Validate**: Write `docs/plans/YYYY-MM-DD-init/plan.md` with 5-angle scope, vertical slices, and `Verify:` commands; run `validate-harness.mjs` when auditing repo harness completeness.
4. **Activate Matching Industry Domains**: All 9 first-class domains (`/harness:fe`..`/harness:ai`) are `[ON]` by default; toggle with `harness domain enable|disable <name>` if needed.

## Done means
- All governance docs, Mermaid architecture diagram, WBS progress tracker, API contract, and dated plan exist on disk and match real repo state.
