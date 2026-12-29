# Complete 58-Repository Session Audit & Universal Cherry-Pick Matrix (`Harness Kit v5.1`)

> **Permanent Universal Deduplication & Verbatim Pre-Check Law (`/harness:absorb`, auto-enforced by `PreInvocation`/`UserPromptSubmit` hook & `harness absorb-check`)**: Before absorbing ANY submitted repository, X/Reddit post, YouTube video, or technical article, inspect this matrix + `workflows/`, `skills/{core,domains}/`, and `agents/`. Copy **complete verbatim author originals** (never thin summaries) across all 7 layers, auto-merge into existing `/harness:{fe,be,db,devops,security,mmo,growth,data,ai}` + Staff specialist `agents/<role>.md`, and explicitly skip duplicates/standalone products (`SKIP-DUP`) with rationale.

## A. KEEP — Verbatim & Surgical Cherry-Picked into `Harness-kit` (30 Repositories)

| # | Repository | Where Placed in `Harness-kit` (`v4.5.0`) & Owning Specialist |
|---:|---|---|
| 1 | [`obra/superpowers`](https://github.com/obra/superpowers) | `workflows/harness-{spec,plan,build,fix,review,ship}/references/` + `skills/core/{using-harness,tdd,systematic-debugging,verification-gate,writing-for-agents,git-worktree}/references/` (incl. `superpowers-sdd/scripts/*`, `superpowers-brainstorming/scripts/*`) -> `planner`, `backend-architect`, `debugger`, `tester`, `code-reviewer` |
| 2 | [`mattpocock/skills`](https://github.com/mattpocock/skills) | Complete verbatim skills across `workflows/harness-{research,grill,spec,plan,build,fix,review,ship,retro}/references/` + `skills/core/{tdd,domain-modeling,video-and-memory,writing-for-agents}/references/` (incl. `matt-grilling`, `matt-wayfinder`, `matt-triage/*`, `matt-prototype/*`, `matt-ask/*`, `matt-to-questionnaire`, `matt-handoff`, `improve-codebase-architecture/*`, `hitl-loop.template.sh`, `tests.md`, `mocking.md`, `GLOSSARY-FORMAT.md`, `ADR-FORMAT.md`, `DEEPENING.md`, `DESIGN-IT-TWICE.md`) -> `planner`, `tester`, `debugger` |
| 3 | [`garrytan/gstack`](https://github.com/garrytan/gstack) | `workflows/harness-{grill,plan,review,ship,retro}/references/` + `vendor/gstack/` (32 verbatim section docs + 32 unified executable `bin/gstack-*` shims bridged to Auto-Memory) -> `planner`, `code-reviewer`, `git-manager` |
| 4 | `~/claude-kit` (`claudekit-engineer` v2.19.1) | `orchestration-protocol.md`, `review-audit-self-decision.md`, `workflows/harness-plan/scripts/set-active-plan.cjs`, `skills/domains/harness-devops/scripts/resolve_env.py`, 14 Staff agent templates (`agents/*.md`), domain skills (`harness-fe`/`be`/`db`/`devops`/`data`/`ai`) -> all 14 specialists |
| 5 | `~/MyKit` (legacy personal kit) | Deterministic domain verifier gates (`payment-check.mjs`, `db-gate.mjs`, `devops-gate.mjs`, `security-gate.mjs`, `seo-audit-check.mjs`, `vn-humanizer-check.mjs`, `work-intel-gate.mjs`, `qa-mmo-gate.mjs`, `clone-check.mjs`, `rea-reverse-gate.mjs`, `polars-check.mjs`, `media-memory-gate.mjs`, `codemode-mcp-gate.mjs`, `cognee-check.mjs`) + `/harness:init` governance templates (`LAW.md`, `ARCHITECTURE.md`, `WBS.md`, `OPENAPI_V1.md`) |
| 6 | [`heydamir/unslop`](https://github.com/heydamir/unslop) | `skills/domains/harness-fe/references/unslop/` (full `SKILL.md`, 7 nested `references/*.md`, 5 `.webp` golden benchmarks, `scripts/{snapshot,story}.mjs`) -> `ui-qa` |
| 7 | [`Leonxlnx/taste-skill`](https://github.com/Leonxlnx/taste-skill) | `skills/domains/harness-fe/references/taste-skill/` (20 craft guides) -> `ui-qa` |
| 8 | [`blader/humanizer`](https://github.com/blader/humanizer) | `skills/domains/harness-growth/references/humanizer/SKILL.md` (paired with `humanizer-tieng-viet` 78 voices) -> `growth-strategist` |
| 9 | [`cloudflare/security-audit-skill`](https://github.com/cloudflare/security-audit-skill) | `skills/domains/harness-security/references/cloudflare-audit/` (22 playbooks, diff/unit review CLIs, 555 passing unit tests) -> `security-auditor` |
| 10 | [`SnailSploit/Claude-Red`](https://github.com/SnailSploit/Claude-Red) | `skills/domains/harness-security/references/claude-red/` (`README.md`, `MINDMAP.md`, + **33 verbatim software AppSec/API/Auth/AI/CI-CD/Cloud/Container/Crypto/Mobile/Supply-Chain/Web `skills/*/*.md` playbooks**; wireless RF/hardware/phishing intentionally excluded) -> `security-auditor` |
| 11 | [`DeadInternetStudios/100x-engineer-skill`](https://github.com/DeadInternetStudios/100x-engineer-skill) | `skills/core/verification-gate/references/100x-engineer-verification.md` + HMAC-SHA256 receipt ledger (`hooks/lib/receipts.cjs`) -> `tester` |
| 12 | [`DietrichGebert/ponytail`](https://github.com/DietrichGebert/ponytail) | `skills/core/ponytail/SKILL.md` + **all 7 verbatim skills** (`references/ponytail-{full,audit,debt,gain,help,review,task-to-pr}.md`) -> `backend-architect`, `git-manager` |
| 13 | [`JuliusBrussee/caveman`](https://github.com/JuliusBrussee/caveman) | `skills/core/caveman/SKILL.md` + **complete verbatim modes & runnable compressor** (`references/{caveman-full,caveman-commit,caveman-review,caveman-help,ultracave,megacave}.md`, `references/modes/*.md`, `references/caveman-compress/{SKILL.md,SECURITY.md,scripts/*.py}`) -> `docs-manager`, `git-manager` |
| 14 | [`alibaba/open-code-review`](https://github.com/alibaba/open-code-review) | `workflows/harness-review/references/open-code-review/` (`SKILL.md`, `ASSURANCE_CASE.md`) -> `code-reviewer` |
| 15 | [`JetBrains/thinkrail`](https://github.com/JetBrains/thinkrail) | `workflows/harness-spec/references/thinkrail/` (`README.md`, `AGENTS.md`, `goal-and-requirements.md`, `upgrading-core-dependencies/{SKILL.md,playbooks/*.md}`) -> `planner` |
| 16 | [`obsidianmd/obsidian-skills`](https://github.com/obsidianmd/obsidian-skills) | `skills/domains/harness-data/references/obsidian-skills/` (7 official Obsidian skills: `defuddle`, `json-canvas`, `knap`, `obsidian-bases`, `obsidian-cli`, `obsidian-headless`, `obsidian-markdown`) -> `docs-manager`, `media-producer` |
| 17 | [`googlecolab/google-colab-cli`](https://github.com/googlecolab/google-colab-cli) | `skills/domains/harness-data/references/colab-operator/SKILL.md` + installed `colab` CLI -> `database-optimizer` |
| 18 | [`rohitg00/agentmemory`](https://github.com/rohitg00/agentmemory) | `skills/core/video-and-memory/references/agentmemory/{memory-discipline,lesson,handoff,recall}.md` + live engine (`scripts/memory-engine.cjs`) -> `researcher` |
| 19 | [`akitaonrails/ai-memory`](https://github.com/akitaonrails/ai-memory) | Local-first Markdown/JSONL cross-harness handoff architecture adapted into `scripts/memory-engine.cjs` & `hooks/stop-handoff.cjs` |
| 20 | [`thedotmack/claude-mem`](https://github.com/thedotmack/claude-mem) | Lifecycle auto-capture (`SessionStart` / `PostToolUse` Failure DNA / `Stop` handoff) + 3-layer progressive recall (`harness memory recall`) |
| 21 | [`centminmod/my-claude-code-setup`](https://github.com/centminmod/my-claude-code-setup) | `skills/core/writing-for-agents/references/centminmod-core-rules.md` + `skills/core/power-tools/references/audit-session-metrics/` (all 5 reference docs + `scripts/audit-extract.py`) -> `researcher` |
| 22 | [`luongnv89/claude-howto`](https://github.com/luongnv89/claude-howto) | `skills/core/writing-for-agents/references/claude-howto-claude-md.md` + `workflows/harness-build/references/refactor/` + `workflows/harness-review/references/claude-howto-review/` -> `code-reviewer`, `backend-architect` |
| 23 | [`D4Vinci/Scrapling`](https://github.com/D4Vinci/Scrapling) | `skills/domains/harness-mmo/references/scrapling/` (`SKILL.md`, `references/`, 4 runnable `examples/*.py`) -> `backend-architect` |
| 24 | [`JCodesMore/ai-website-cloner-template`](https://github.com/JCodesMore/ai-website-cloner-template) | `skills/domains/harness-mmo/references/ai-website-cloner/` -> `ui-qa` |
| 25 | [`HKUDS/CLI-Anything`](https://github.com/HKUDS/CLI-Anything) | `skills/domains/harness-mmo/references/cli-anything/` (`HARNESS.md`, `guides/`, `commands/`, Python helpers) -> `backend-architect` |
| 26 | [`karpathy/autoresearch`](https://github.com/karpathy/autoresearch) | `skills/domains/harness-ai/references/autoresearch/program.md` -> `researcher` |
| 27 | [`openai/skills`](https://github.com/openai/skills) *(NEW v4.5)* | 4 surgical skills not migrated to `openai/plugins`: `gh-fix-ci` (`inspect_pr_checks.py` -> `harness-devops` / `devops-automator`), `gh-address-comments` (`fetch_comments.py` -> `harness-review` / `code-reviewer`), `security-ownership-map` (`scripts/*.py` -> `harness-security` / `security-auditor`), `security-threat-model` (`references/*.md` -> `harness-security` / `security-auditor`) |
| 28 | [`can1357/oh-my-pi`](https://github.com/can1357/oh-my-pi) *(NEW v4.5)* | 4 hidden `.omp/skills/` prompt-engineering docs (`system-prompts.md`, `small-models.md`, `semantic-compression.md`, `tool-prompt-optimization.md` -> `skills/core/writing-for-agents/references/omp-prompt-engineering/` -> `docs-manager`, `backend-architect`); `omp` binary also active in Orca |
| 29 | [`walkinglabs/learn-harness-engineering`](https://github.com/walkinglabs/learn-harness-engineering) *(NEW v4.5)* | `gotchas.md`, `tool-registry-pattern.md`, `lifecycle-bootstrap-pattern.md` -> `skills/core/writing-for-agents/references/harness-runtime-gotchas/` + zero-dep 5-subsystem auditor `workflows/harness-init/scripts/validate-harness.mjs` -> `planner`, `docs-manager` |
| 30 | [`google-research/harness2`](https://github.com/google-research/harness2) *(NEW v4.5, verbatim v5.1)* | Distilled contrastive refinement protocol (`workflows/harness-retro/references/harness2-refinement.md`) + **verbatim author `prompts.py` & `EXPERIMENTS/SETUP/BENCHMARKS.md`** (`workflows/harness-retro/references/harness2/`) -> `planner` |

## B. INTEGRATED — Bound via Auto-Enabled MCPs, CLIs & Live Vaults (13 Repositories)

| # | Repository | Live Integration Layer & Auto-Sync |
|---:|---|---|
| 31 | [`nguynbon03/lesson-everyday`](https://github.com/nguynbon03/lesson-everyday) | Live Vault Connector (`scripts/lesson-vault.cjs` + `~/.harness-kit/lesson-vault` symlink) indexing 317 canon lessons (273 YouTube + 38 GitHub), 158 deduplicated instincts & 249 experiences directly into `SessionStart`, `harness memory recall`, `harness vault search`, and `harness update` |
| 32 | [`Panniantong/Agent-Reach`](https://github.com/Panniantong/Agent-Reach) | Installed CLI `~/.local/bin/agent-reach` (`v1.6.3`), auto-upgraded via `harness update --tools`, bound into `/harness:research`, `web-research-cited`, `video-and-memory`, `/harness:mmo` |
| 33 | [`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify) | Installed CLI `graphify` + `graphify-mcp`, auto-wired into AGY/Claude/Codex via `scripts/mcp-sync.cjs`, auto-upgraded via `harness update --tools` |
| 34 | [`mksglu/context-mode`](https://github.com/mksglu/context-mode) | Installed CLI + MCP `context-mode`, auto-wired into AGY/Claude/Codex via `scripts/mcp-sync.cjs`, auto-upgraded via `harness update --tools` |
| 35 | [`oraios/serena`](https://github.com/oraios/serena) | Installed CLI + MCP `serena` (`serena-agent`), auto-wired with exact `--context` into AGY/Claude/Codex via `scripts/mcp-sync.cjs`, auto-upgraded via `harness update --tools` |
| 36 | [`rtk-ai/rtk`](https://github.com/rtk-ai/rtk) | Installed CLI `~/.local/bin/rtk`, bound into `power-tools` & `SessionStart` |
| 37 | [`topoteretes/cognee`](https://github.com/topoteretes/cognee) | Installed CLI `~/.local/bin/cognee` + `cognee-graphrag` (`cognee-check.mjs`), bound into `power-tools`, `video-and-memory`, `/harness:ai` |
| 38 | [`github/github-mcp-server`](https://github.com/github/github-mcp-server) | Active MCP server `github` bound into `/harness:research` & `web-research-cited` |
| 39 | [`browser-use/browser-use`](https://github.com/browser-use/browser-use) | Installed CLI `browser-use`, bound into `/harness:mmo` & `harness doctor` |
| 40 | [`puppeteer/puppeteer`](https://github.com/puppeteer/puppeteer) | Browser automation engine paired with Playwright MCP & `agent-browser` inside `/harness:fe` & `/harness:mmo` |
| 41 | [`abhigyanpatwari/GitNexus`](https://github.com/abhigyanpatwari/GitNexus) | Installed global CLI `gitnexus` (`v1.6.4`), monitored by `scripts/check-clis.cjs` / `harness doctor`, wired into `power-tools`, `/harness:ai`, `researcher`, & `deep-fanout-dispatch.md` (`gitnexus analyze`) |
| 42 | [`openai/plugins`](https://github.com/openai/plugins) | Architectural patterns adopted (4-bucket token accounting, Layer-1 `<= 8000c` budget, progressive disclosure) |
| 43 | [`volcengine/OpenViking`](https://github.com/volcengine/OpenViking) | Reference architecture for self-evolving context DBs paired with local `scripts/memory-engine.cjs` |

## C. SKIP / DEDUPLICATED — Verified Live via GitHub MCP (15 Repositories)

| # | Repository | Exact Verified Reason Skipped (No Duplicate / No Standalone Bloat) |
|---:|---|---|
| 44 | [`toeverything/AFFiNE`](https://github.com/toeverything/AFFiNE) | Standalone local-first Notion+Miro desktop/web product; zero agent skills or harness artifacts. |
| 45 | [`TryGhost/Ghost`](https://github.com/TryGhost/Ghost) | Standalone publishing CMS; internal `.claude/skills/` are 100% coupled to Ghost admin APIs & Shade UI. |
| 46 | [`strapi/strapi`](https://github.com/strapi/strapi) | Standalone headless CMS; internal `.ai/skills/` are Strapi contributor docs; LikeC4 overlaps Mermaid v11 + Excalidraw. |
| 47 | [`gohugoio/hugo`](https://github.com/gohugoio/hugo) | Standalone Go SSG; only has a 2.3KB Go contributor `AGENTS.md`, zero reusable skills. |
| 48 | [`windmill-labs/windmill`](https://github.com/windmill-labs/windmill) | Standalone Rust+Svelte workflow server; `system_prompts/` are Windmill DSL schemas; `REVIEW.md` duplicates `/harness:review`. |
| 49 | [`ParadevAI/Paradev`](https://github.com/ParadevAI/Paradev) | Standalone Electron parallel-agent workspace competing with Orca; skills bind Paradev panes or duplicate `gh-fix-ci`/Stripe. |
| 50 | [`paperclipai/paperclip`](https://github.com/paperclipai/paperclip) | Standalone Node+React AI company dashboard; skills call Paperclip HTTP APIs; `para-memory-files` duplicates Auto-Memory + `obsidian-skills` + `cognee`. |
| 51 | [`headroomlabs-ai/headroom`](https://github.com/headroomlabs-ai/headroom) | Heavy LLM compression proxy directly duplicating `context-mode` (FTS5) + `rtk` + `caveman` + Auto-Memory. |
| 52 | [`ruvnet/ruflo`](https://github.com/ruvnet/ruflo) | Monolithic competing orchestration platform (`npx ruflo` wrappers); overlaps Orca + Auto-Memory + `cognee` + 9 domains. |
| 53 | [`citrolabs/ego-lite`](https://github.com/citrolabs/ego-lite) | Closed-binary desktop browser; duplicates Playwright MCP, Chrome DevTools MCP, `browser-use`, `Scrapling`, `chrome-profile`. |
| 54 | [`msitarzewski/agency-agents`](https://github.com/msitarzewski/agency-agents) | 18-division persona bloat referencing nonexistent scripts; superseded by our 14 verified Staff agents (`agents/*.md`). |
| 55 | [`datawhalechina/easy-vibe`](https://github.com/datawhalechina/easy-vibe) | Beginner VitePress tutorial site under CC-BY-NC-SA 4.0 (non-commercial); zero reusable AI engineering skills. |
| 56 | [`K-Dense-AI/scientific-agent-skills`](https://github.com/K-Dense-AI/scientific-agent-skills) | 98% wet-lab bio/chem/quantum niche; general analytics overlaps `polars-analytics`; `autoskill` couples to Screenpipe daemon. |
| 57 | [`hesreallyhim/awesome-claude-code`](https://github.com/hesreallyhim/awesome-claude-code) | Pure curated link catalog (`README.md` + CSV); reference-only during `/harness:research`, zero runtime skills. |
| 58 | [`manhit96/claude-code-vietnamese-fix`](https://github.com/manhit96/claude-code-vietnamese-fix) | Fragile npm-only minified `cli.js` regex patch superseded by Anthropic's native Vietnamese IME fix in Claude Code `v2.1.108+`. |

## D. POST-ABSORBED — Curated Posts, Videos & Technical Articles (Universal Absorb Log)

| # | Source URL | Type & Target Layer (`Skill/Ref` · `Script` · `Hook` · `Auto-Memory` · `Lesson Vault`) |
|---:|---|---|
| — | *(Auto-populated by `/harness:absorb` whenever non-repo posts, threads, videos, or blogs are absorbed)* | Tracked for deduplication alongside `~/.harness-kit/lesson-vault` (317+ YouTube/GitHub lessons). |
