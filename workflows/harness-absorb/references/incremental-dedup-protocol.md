# Permanent Universal Verbatim Absorption Protocol (`v5.1`)

> Applies permanently whenever the user drops **ANY** GitHub/GitLab repository, X/Twitter post, Reddit thread, YouTube/Bilibili video, newsletter, blog article, or official documentation URL — across Antigravity (`PreInvocation` hook), Claude Code (`UserPromptSubmit` hook), Codex CLI (`UserPromptSubmit` hook), and Orca.

## Step 0 — Deterministic Deduplication Pre-Check (Mandatory Before Copying)
1. Run `harness absorb-check "<urls or prompt>"` (or read the automatic `[HarnessKit Universal Absorb Hook]` context injected on turn 0).
2. Inspect [`docs/CHERRY_PICK_MATRIX.md`](../../../docs/CHERRY_PICK_MATRIX.md) (Sections A–D), `workflows/`, `skills/{core,domains}/`, `agents/`, and `mcp/mcp-profiles.json`.
3. Never judge a source by its title or root `README.md` alone:
   - **Git repos**: `git clone --depth 1` into `/tmp/hk-absorb-<slug>` and walk the FULL tree (including hidden `.claude/`, `.agents/`, `.omp/`, `skills/`, `scripts/`, `hooks/`, `references/`, `assets/`).
   - **Social posts / videos / articles**: Run `agent-reach read <url>` (for X/Twitter, Reddit, YouTube, Bilibili, Xiaohongshu, LinkedIn, V2EX, podcasts) or live web fetch for official docs/blogs.

## Origin-Verbatim Integrity Law (Zero Thin Summaries)
- **Never condense an author's working skill/playbook/script into a 15-line summary** when the real upstream files exist.
- Keep Harness Kit's Layer-1 `SKILL.md` strictly `<= 80` lines as a clean router, and place the author's **complete verbatim** files (all modes, sub-skills, references, scripts, schemas, templates, golden assets) inside `references/<slug>/` so execution matches the original author's origin 1-to-1.
- Strip ONLY non-operational noise (`CONTRIBUTING*`, `LICENSE*`, `.github/`, `bench/`, `node_modules/`, `__pycache__/`, `.DS_Store`, unrelated marketing images).
- Fix any broken relative links inside copied markdown to point to resolved local files or canonical upstream GitHub URLs so `node scripts/verify-refs.cjs` ALWAYS exits `0`.

## 5-Bucket Classification Matrix

| Verdict | Criteria | Required Action |
|---|---|---|
| **`NEW`** | Unique capability, runnable script, verifier gate, hook, or non-overlapping workflow absent from Harness Kit. | Execute full **7-Layer Verbatim Absorption** into `workflows/` or `skills/core/` + wire owning specialist `agents/<role>.md` + `docs/CHERRY_PICK_MATRIX.md` (Section A/B). |
| **`MERGE-DOMAIN`** | Belongs inside one of the 9 existing industry domains (`/harness:fe`..`/harness:ai`) and strengthens it with net-new skills/scripts/playbooks. | Merge verbatim directly under `skills/domains/harness-<domain>/references/<slug>/`, link in `skills/domains/harness-<domain>/SKILL.md`, wire into the owning specialist `agents/<role>.md` & `deep-fanout-dispatch.md`, log in Section A/B. |
| **`DELTA`** | Overlaps an existing absorbed repo/skill, but adds new modes, bugfixes, edge-case checks, or runnable scripts. | Merge ONLY the net-new verbatim files/delta into the existing single-source-of-truth folder; keep `0` duplicate copies. |
| **`MEMORY-ONLY`** | High-signal lesson, architecture scar, prompt trick, or workflow insight from a post/video/article that does not warrant a full skill folder. | Persist via `harness memory learn "<trigger>" "<rule>"` (Auto-Memory) and/or `~/.harness-kit/lesson-vault/canon/<topic>/` (Lesson Vault) + log in Section D. |
| **`SKIP-DUP`** | Duplicates existing Harness Kit capabilities OR is a standalone app/CMS/binary product (`Ghost`, `Strapi`, `AFFiNE`, etc.) or non-commercial/out-of-scope content. | **Explicitly skip** and log the exact overlap/reason in `docs/CHERRY_PICK_MATRIX.md` Section C so future turns never waste time re-auditing it. |

## 9-Domain Auto-Merge Routing Map (Apply Across Every Domain)

| Target Domain / Layer | Auto-Merge When Source Covers | Destination Path | Owning Staff Agent |
|---|---|---|---|
| **`/harness:fe`** | React, Next.js, Tailwind, UI/UX, design systems, animations, Three.js/shaders, Mobile, Playwright/UI QA, anti-slop | `skills/domains/harness-fe/references/<slug>/` | `ui-qa` / `tester` |
| **`/harness:be`** | Clean Architecture APIs, Auth (Better-Auth/OAuth/JWT), Stripe/VietQR payments, Shopify/e-commerce, webhooks, queues | `skills/domains/harness-be/references/<slug>/` | `backend-architect` |
| **`/harness:db`** | SQL/Postgres/MySQL/SQLite/D1 schemas, ESR indexing, `EXPLAIN ANALYZE`, zero-downtime migrations, locks | `skills/domains/harness-db/references/<slug>/` | `database-optimizer` |
| **`/harness:devops`** | Cloudflare Workers/D1/KV/R2/DO, Docker, Kubernetes, GitHub Actions CI/CD, IaC, env/deploy automation | `skills/domains/harness-devops/references/<slug>/` | `devops-automator` |
| **`/harness:security`** | AppSec, OWASP, Red-Team playbooks, IDOR/SSRF/SQLi, SAST/SCA, threat models, prompt-injection guards | `skills/domains/harness-security/references/<slug>/` | `security-auditor` |
| **`/harness:mmo`** | Stealth scraping, Scrapling, web cloning, browser automation, Chrome profiles, CLI-Anything, reverse engineering | `skills/domains/harness-mmo/references/<slug>/` | `backend-architect` / `debugger` |
| **`/harness:growth`** | SEO/AEO, CRO funnels, copywriting, humanizers (EN/VI), monetization, positioning, growth analytics | `skills/domains/harness-growth/references/<slug>/` | `growth-strategist` |
| **`/harness:data`** | Polars ETL, FFmpeg/video, Remotion, Office docs (`docx`/`pptx`/`xlsx`/`pdf`), Obsidian, Colab GPU, diagrams | `skills/domains/harness-data/references/<slug>/` | `media-producer` / `database-optimizer` |
| **`/harness:ai`** | MCP servers, CodeMode, Context Engineering, GraphRAG/Cognee, AST/Call Graphs (`graphify`/`gitnexus`), evals, autoresearch | `skills/domains/harness-ai/references/<slug>/` | `backend-architect` / `researcher` |
| **Workflows / Core** | Cross-cutting planning, grilling, spec, TDD, debugging, code review, git/PR, retro, token/prompt craft, memory | `workflows/harness-*/references/` or `skills/core/*/references/` | Matching workflow owner |

## Mandatory Output Audit Report Table (Required on Every Run)

Always present one transparent audit table covering EVERY submitted URL before/after executing the absorption:

```markdown
| Source URL | Type | Verdict (`NEW` / `MERGE-DOMAIN` / `DELTA` / `MEMORY-ONLY` / `SKIP-DUP`) | Target Domain & Owner Agent | 7-Layer Verbatim Artifacts Absorbed OR Exact Existing Equivalent |
|---|---|---|---|---|
```

## Verification Gate (Mandatory `exit 0` Before Claiming Done)
1. Update `docs/CHERRY_PICK_MATRIX.md` AND register every KEEP repo's `localTargets`, `requiredFiles` (with `minLines`), and justified `excludedPatterns` in `docs/ABSORB_MANIFEST.json`.
2. **Mandatory Live Upstream Diff Gate (BEFORE deleting temp clone)**: Run `harness absorb-audit --upstream /tmp/hk-absorb-<slug> --repo <owner/repo>` and observe `exit 0` (0 missing files, 0 truncated files < 75% lines). Any intentionally excluded upstream path MUST have an explicit `excludedPatterns[].reason` in `docs/ABSORB_MANIFEST.json`.
3. Clean temporary clones: `rm -rf /tmp/hk-absorb-*`
4. Syntax-check any newly added scripts (`node --check`, `python3 -I -B -c "import ast..."`, `bash -n`) and test-run runnable helpers.
5. Run full Harness Kit verification gate:
   `harness absorb-audit && node scripts/verify-refs.cjs && npm test && harness install && harness doctor`
6. Commit atomically (push only when requested).
