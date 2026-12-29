---
name: harness:init
description: Initialize any project (company app, SaaS, MMO, reverse) with LAW.md, ARCHITECTURE.md (Mermaid), WBS.md, OPENAPI_V1.md, GLOSSARY.md, _ai/ handoff state, and dated plan.
user-invocable: true
disable-model-invocation: true
argument-hint: "[project-type: saas|company|mmo|reverse]"
---

# `/harness:init` — Full Project Governance & Progress Scaffold

Use at the start of any project so every future session immediately sees the architecture, laws, API contracts, WBS progress, and dated execution plan.

## Steps
1. **Scan Existing Repo First**: Inspect directory tree, `package.json`/`pyproject.toml`/`Cargo.toml`, git remotes, routes, and schemas (use `graphify` if large). Never overwrite existing project files without confirming.
2. **Scaffold Governance & Living Docs** (from `templates/project-starter/`):
   - `docs/LAW.md` — non-negotiable engineering, security, and domain invariants.
   - `docs/ARCHITECTURE.md` — system boundaries + Dark-Mode-safe Mermaid architecture & data-flow diagrams.
   - `docs/WBS.md` — dated Work Breakdown Structure with status checkboxes (`[ ]` / `[x]`) so every session sees exact progress.
   - `docs/api/OPENAPI_V1.md` — API endpoints, request/response schemas, authz rules, and error codes.
   - `docs/GLOSSARY.md` — shared domain terms.
   - `_ai/TASKS.md`, `_ai/DECISIONS.md`, `_ai/HANDOFF.md` — live session continuity state.
3. **Create Dated Initial Plan**: Write `docs/plans/YYYY-MM-DD-init/plan.md` with Goal, Non-Goals, vertical slices, and `Verify:` commands.
4. **Activate Matching Industry Domains**: All 9 first-class domains (`/harness:fe`, `/harness:be`, `/harness:db`, `/harness:devops`, `/harness:security`, `/harness:mmo`, `/harness:growth`, `/harness:data`, `/harness:ai`) are `[ON]` by default; toggle with `harness domain enable|disable <name>` if needed.

## Done means
- All governance docs, Mermaid architecture diagram, WBS progress tracker, API contract, and dated plan exist on disk and match real repo state.
