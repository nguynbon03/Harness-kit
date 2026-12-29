# Deep-Reference Fan-Out & Role-Matched Specialist Dispatch Protocol (`v4.5`)

> Core principle (verified across Harness Kit's 1,400+ files & `harness2` subagent economics): **Never let one monolithic context skim 200+ nested references or skip runnable scripts.** Delegate large-input scouting to parallel read-only scouts, distill a compact **Case Brief**, and dispatch the **exact right specialist agent** with focused context who actually executes bundled scripts/assets.

## Step 1 — Parallel Deep-Reference & Site Scout Fan-Out
Before complex planning or execution (`>= 3` files, unfamiliar domain, or >15 reference docs), fan out parallel read-only `researcher` scouts across independent slices:
1. **Nested Domain References & Scripts**: Read ALL relevant nested files under `skills/domains/harness-*/references/` (e.g. `unslop/references/{visuals,refs,effects}.md`, `taste-skill/*.md`, `scrapling/examples/*`, `cloudflare-audit/skills/security-audit/*.md`), NOT just the top `SKILL.md`.
2. **Live Benchmark Sites & Public Patterns**: Extract real UX/API/pricing/edge patterns from 3–5 category leaders with clickable URLs.
3. **Lesson-Everyday YouTube Vault & Auto-Memory**: Run `harness vault search "<topic>"` + `harness memory recall "<topic>"` to pull curated production scars & Failure DNA.

## Step 2 — Distill a Scoped Case Brief (Max ~40 Lines per Workstream)
Each specialist receives ONLY its focused **Case Brief** (never a raw 200-file dump):
- **Workstream & Assigned Role**: Exact 1 of 15 agents + disjoint owned files.
- **5-Angle & Benchmark Constraints**: Exact user-facing, business, ops, 4-flow edge cases, and security requirements.
- **Exact Deep References to Follow**: Concrete `file:line` paths distilled by scouts.
- **Mandatory Bundled Scripts / Assets to Execute**: Exact commands to run & verify (`exit 0`).
- **Verify Command**: Exact binary pass/fail command proving completion.

## Step 3 — Mandatory Script Execution & Read-Only Sandbox Contract
- Whenever a skill ships deterministic verifier gates (`*-gate.mjs`, `*-check.mjs`), CLI helpers (`*.py`, `*.cjs`), or sample assets, the assigned specialist **MUST execute them** and attach real stdout + `exit 0` (never paraphrase a script without running it).
- **Read-Only Verifier Boundary (`Hunter != Verifier`)**: `researcher`, `code-reviewer`, `security-auditor`, and `ui-qa` keep `read_only: true`. When running in a read-only tool sandbox (e.g., Claude Code `Read, Grep, Glob`), the coordinator or execution specialist runs mutating/browser scripts and passes observed stdout/screenshots into the verifier's Case Brief.

## 15-Specialist Role -> Domain -> Verified Runnable Scripts Matrix

| Specialist Agent | Mode | Primary Domains / Workflows | Verified Bundled Scripts & Gates to Execute |
|---|---|---|---|
| **`planner`** | RW | `/harness:{init,grill,spec,plan,retro}`, `domain-modeling`, `architecture-diagrams` | `workflows/harness-plan/scripts/set-active-plan.cjs`, `workflows/harness-init/scripts/validate-harness.mjs` |
| **`researcher`** | RO | `/harness:{research,absorb}`, `power-tools`, `video-and-memory`, `agent-reach`, `autoresearch`, `graphify`, `gitnexus`, `repomix` | `harness absorb-check`, `harness vault search`, `agent-reach`, `gitnexus analyze`, `skills/core/power-tools/references/audit-session-metrics/scripts/audit-extract.py`, `skills/domains/harness-mmo/references/agent-reach/scripts/agent-reach-verify.cjs` |
| **`docs-manager`** | RW | `/harness:init`, `writing-for-agents`, `mermaidjs-v11`, `excalidraw`, `llms`, ECC docs-governance | `harness script run ecc-docs-audit`, `skills/domains/harness-data/references/excalidraw/references/render_excalidraw.py`, `skills/domains/harness-ai/references/llms/scripts/generate-llms-txt.py`, `workflows/harness-init/scripts/validate-harness.mjs` |
| **`frontend-engineer`** | RW | `/harness:fe` UI/Design-System build (`design-md`, `hallmark-themes`, `unslop`, `taste-skill`, `ui-ux-pro-max`, `react-best-practices`, `tanstack`, `motion-3d`, `threejs`, `mobile`) | `harness gate fe .` (`sloplint.mjs` + `motion-verify.cjs` + `use-brand-design-md.cjs --verify`), `harness script run ui-ux-search`, `harness script run design-md-presets -- --list`, `harness script run threejs-search` |
| **`ui-qa`** | RO* | `/harness:fe` Visual/A11y/Anti-Slop QA (`unslop`, `taste-skill`, WCAG 2.1 AA, responsive browser verification), `web-cloner-4stage` | `harness gate fe .`, `skills/domains/harness-fe/references/unslop/scripts/{snapshot,story}.mjs`, `skills/domains/harness-mmo/references/web-cloner-4stage/scripts/clone-check.mjs` |
| **`backend-architect`** | RW | `/harness:be`, `/harness:build`, `/harness:ai` (MCP/ADK/GraphRAG), `/harness:mmo` (Scrapling/CLI-Anything) | `skills/domains/harness-be/references/payment-vietqr-stripe/scripts/payment-check.mjs`, `payment-integration/scripts/{checkout-helper,sepay-webhook-verify,polar-webhook-verify}.js`, `better-auth/scripts/better_auth_init.py`, `shopify/scripts/shopify_init.py`, `skills/domains/harness-ai/references/codemode-mcp/scripts/{codemode-mcp-gate,vault-exec}.mjs`, `cognee-graphrag/scripts/cognee-check.mjs` |
| **`database-optimizer`** | RW | `/harness:db`, `polars-analytics`, `colab-operator` | `skills/domains/harness-db/references/db-sql-tuning/scripts/db-gate.mjs`, `databases/scripts/{db_performance_check,db_migrate,db_backup}.py`, `skills/domains/harness-data/references/polars-analytics/scripts/polars-check.mjs` |
| **`devops-automator`** | RW | `/harness:devops` (Workers/Docker/CI-CD/gh-fix-ci/Terraform/K8s) | `harness gate devops .` (`devops-gate.mjs` + `validate-workflow-security.js`), `skills/domains/harness-devops/scripts/resolve_env.py`, `references/devops/scripts/{cloudflare_deploy,docker_optimize}.py`, `references/gh-fix-ci/scripts/inspect_pr_checks.py` |
| **`security-auditor`** | RO | `/harness:security`, `security-floor`, `security-ownership-map`, `security-threat-model`, ECC Agentic/Supply-Chain Security | `harness gate security .` (`gitleaks`+`ast-grep`+`osv-scanner`+`security-gate.mjs`+`scan-supply-chain-iocs.js`), `cloudflare-audit/skills/security-audit/{advise,validate-findings,validate-coverage-ledger,deps/scan-deps}.cjs`, `prompt-guard/scripts/vendor/{bridgeward-scan,bridgesecurity-scan}.sh`, `security-ownership-map/scripts/{run_ownership_map,query_ownership}.py` |
| **`growth-strategist`** | RW | `/harness:growth` (`blader/humanizer`, `humanizer-tieng-viet`, SEO/CRO/copy) | `skills/domains/harness-growth/references/growth-seo-cro/scripts/{seo-audit-check,vn-humanizer-check}.mjs`, `solopreneur-work-intel/scripts/work-intel-gate.mjs`, `copywriting/scripts/extract-writing-styles.py` |
| **`media-producer`** | RW | `/harness:data` (`media-processing`, `media-studio`, `remotion`, `office-docs`), `ai-multimodal`, `ai-artist` | `skills/domains/harness-data/references/media-processing/scripts/{video_optimize,media_convert,batch_resize}.py`, `media-studio/scripts/{media-memory-gate,capcut-hyperframes-guard}.mjs`, `office-docs/{docx/ooxml/scripts/validate,pptx/ooxml/scripts/validate,xlsx/recalc}.py`, `skills/domains/harness-ai/references/ai-artist/scripts/{search,generate}.py` |
| **`debugger`** | RW | `/harness:fix`, `systematic-debugging`, `rea-reverse` | `workflows/harness-fix/scripts/find-polluter.sh`, `skills/domains/harness-mmo/references/rea-reverse/scripts/rea-reverse-gate.mjs` |
| **`tester`** | RW | `tdd`, `verification-gate`, `web-testing`, `browser-stealth` QA | `skills/domains/harness-fe/references/web-testing/scripts/{init-playwright,analyze-test-results}.js`, `skills/domains/harness-mmo/references/browser-stealth/scripts/qa-mmo-gate.mjs` |
| **`code-reviewer`** | RO | `/harness:review`, `open-code-review`, `gh-address-comments`, `refactor`, ECC Santa & 6 review lenses (`silent-failure-hunter`, `pr-test-analyzer`, `type-design-analyzer`, `performance-optimizer`, `comment-analyzer`, `gan-evaluator`) | `workflows/harness-review/references/gh-address-comments/scripts/fetch_comments.py`, `vendor/gstack/bin/gstack-review-read` |
| **`git-manager`** | RW | `/harness:ship`, `git-worktree`, `gstack/ship` | `vendor/gstack/bin/{gstack-base-branch,gstack-slug,gstack-ship-release}` |

## Step 4 — Parallel Wave Execution & Workspace Isolation (AGY · Orca · Claude · Codex)

Parallelism multiplies wall-clock speed ONLY when work is genuinely independent; indiscriminate fan-out incurs a **7–15x token multiplier** (Anthropic multi-agent benchmark) and creates silent overwrites ("Shared File Trap"). Follow the **Wave Contract**:

| Wave | Mode | Max Agents | What Belongs Here | Isolation Mechanism |
|---|---|---:|---|---|
| **Wave 0 (Foundation)** | Sequential | 1 | Shared types, DB schema/migrations, `package.json`/lockfile, shared config/routes | Single owner in main checkout |
| **Wave 1..N (Disjoint Slices)** | **Parallel** | **2–4** | Independent vertical slices with strictly **disjoint owned files** & locked Wave-0 contracts | **AGY**: `invoke_subagent(..., Workspace: "share" \| "branch")` · **Orca**: `orca orchestration worker-start --worktree new-child` (1 shell batch `& p1=$! ... wait`) · **Claude**: `Agent(..., isolation: "worktree")` · **Codex**: `spawn_agent {fork_turns:"none"}` + `create_worktree` |
| **Wave Merge & Verify** | Sequential | 1 (Lead) | Merge wave branches/worktrees, update barrel/route indexes, run full test suite (`exit 0`) | Coordinator in primary checkout |
| **Wave Audit (`Builder != Breaker`)** | **Parallel** | **2–3** | Independent read-only `code-reviewer` + `security-auditor` (+ `ui-qa` when UI) | `Workspace: "inherit"` (zero disk writes, zero merge cost) |

- **When to Stay Single-Agent**: `<= 2` files, edits touching the same file, exploratory debugging where Step 2 depends on Step 1, or small same-shape mechanical edits (batch into 1 subagent per `superpowers-sdd/references/batching.md`).
- **Active Plan Isolation**: `workflows/harness-plan/scripts/set-active-plan.cjs` scopes active plans per canonical repo/worktree (`byScope[scope]`, query via `--get [cwd]`), preventing concurrent Orca/AGY worktrees from clobbering each other.
- **Zero-Poll Wakeup**: Never poll subagents or Orca workers in a shell loop; dispatch the wave in ONE turn and wait reactively for completion mail/notifications.
