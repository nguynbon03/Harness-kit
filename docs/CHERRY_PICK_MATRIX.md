# Complete 50-Repository Audit & Cherry-Pick Matrix (`Harness Kit v4.3.0`)

## A. KEEP — Verbatim Cherry-Picked into `Harness-kit`

| Repository | Where Placed in `Harness-kit` (`v4.2.0`) |
|---|---|
| [`obra/superpowers`](https://github.com/obra/superpowers) | `workflows/harness-{spec,plan,build,fix,review,ship}/references/` + `skills/core/{using-harness,tdd,systematic-debugging,verification-gate,writing-for-agents,git-worktree}/references/` (including `code-reviewer.md` & 6 `writing-skills/references/*` companions) |
| [`mattpocock/skills`](https://github.com/mattpocock/skills) | `workflows/harness-{research,grill,spec,plan,build,fix,review,ship,retro}/references/` + `skills/core/{tdd,domain-modeling,writing-for-agents}/references/` (including `tests.md`, `mocking.md`, `GLOSSARY-FORMAT.md`, `ADR-FORMAT.md`, `DEEPENING.md`, `DESIGN-IT-TWICE.md`) |
| [`garrytan/gstack`](https://github.com/garrytan/gstack) | `workflows/harness-{grill,plan,review,ship,retro}/references/` + `vendor/gstack/` (32 verbatim section docs + 32 unified executable `bin/gstack-*` wrappers bridged to Auto-Memory via `gstack-bridge.cjs`) |
| `~/claude-kit` (`claudekit-engineer` v2.19.1) | `orchestration-protocol.md`, `review-audit-self-decision.md`, `set-active-plan.cjs`, `skills/domains/harness-devops/scripts/resolve_env.py`, 14 Staff agent templates (`agents/*.md`) |
| [`heydamir/unslop`](https://github.com/heydamir/unslop) | `skills/domains/harness-fe/references/unslop/` (full `SKILL.md`, 7 references, `snapshot.mjs` & `story.mjs`) |
| [`Leonxlnx/taste-skill`](https://github.com/Leonxlnx/taste-skill) | `skills/domains/harness-fe/references/taste-skill/` |
| [`blader/humanizer`](https://github.com/blader/humanizer) | `skills/domains/harness-growth/references/humanizer/SKILL.md` (paired with `humanizer-tieng-viet`) |
| [`cloudflare/security-audit-skill`](https://github.com/cloudflare/security-audit-skill) | `skills/domains/harness-security/references/cloudflare-audit/` |
| [`SnailSploit/Claude-Red`](https://github.com/SnailSploit/Claude-Red) | `skills/domains/harness-security/references/claude-red/` |
| [`DeadInternetStudios/100x-engineer-skill`](https://github.com/DeadInternetStudios/100x-engineer-skill) | `skills/core/verification-gate/references/100x-engineer-verification.md` + HMAC-SHA256 receipt ledger (`hooks/lib/receipts.cjs`) |
| [`DietrichGebert/ponytail`](https://github.com/DietrichGebert/ponytail) | `skills/core/ponytail/SKILL.md` (6-step YAGNI ladder) |
| [`JuliusBrussee/caveman`](https://github.com/JuliusBrussee/caveman) | `skills/core/caveman/SKILL.md` (opt-in terse output) |
| [`alibaba/open-code-review`](https://github.com/alibaba/open-code-review) | `workflows/harness-review/references/open-code-review/` |
| [`JetBrains/thinkrail`](https://github.com/JetBrains/thinkrail) | `workflows/harness-spec/references/thinkrail/README.md` |
| [`obsidianmd/obsidian-skills`](https://github.com/obsidianmd/obsidian-skills) | `skills/domains/harness-data/references/obsidian-skills/` |
| [`googlecolab/google-colab-cli`](https://github.com/googlecolab/google-colab-cli) | `skills/domains/harness-data/references/colab-operator/SKILL.md` |
| [`rohitg00/agentmemory`](https://github.com/rohitg00/agentmemory) | `skills/core/video-and-memory/references/agentmemory/{memory-discipline,lesson,handoff,recall}.md` + live runtime engine (`scripts/memory-engine.cjs`) |
| [`akitaonrails/ai-memory`](https://github.com/akitaonrails/ai-memory) | Local-first Markdown/JSONL cross-harness handoff architecture adapted into `scripts/memory-engine.cjs` & `hooks/stop-handoff.cjs` |
| [`thedotmack/claude-mem`](https://github.com/thedotmack/claude-mem) | Lifecycle auto-capture (`SessionStart` / `PostToolUse` Failure DNA / `Stop` handoff) + 3-layer progressive recall (`harness memory recall`) |
| [`centminmod/my-claude-code-setup`](https://github.com/centminmod/my-claude-code-setup) | `skills/core/writing-for-agents/references/centminmod-core-rules.md` + `skills/core/power-tools/references/audit-session-metrics/` |
| [`luongnv89/claude-howto`](https://github.com/luongnv89/claude-howto) | `skills/core/writing-for-agents/references/claude-howto-claude-md.md` + `workflows/harness-build/references/refactor/` + `workflows/harness-review/references/claude-howto-review/` |
| [`D4Vinci/Scrapling`](https://github.com/D4Vinci/Scrapling) | `skills/domains/harness-mmo/references/scrapling/` (`SKILL.md`, `references/`, `examples/`) |
| [`JCodesMore/ai-website-cloner-template`](https://github.com/JCodesMore/ai-website-cloner-template) | `skills/domains/harness-mmo/references/ai-website-cloner/` |
| [`HKUDS/CLI-Anything`](https://github.com/HKUDS/CLI-Anything) | `skills/domains/harness-mmo/references/cli-anything/` (`HARNESS.md`, `guides/`, `commands/`, Python helpers) |
| [`karpathy/autoresearch`](https://github.com/karpathy/autoresearch) | `skills/domains/harness-ai/references/autoresearch/program.md` |

## B. INTEGRATED — Bound via CLI / MCP / First-Class Industry Domains (Do Not Copy Heavy Source)

| Repository | Integration Layer |
|---|---|
| [`nguynbon03/lesson-everyday`](https://github.com/nguynbon03/lesson-everyday) | Live Vault Connector (`scripts/lesson-vault.cjs` + `~/.harness-kit/lesson-vault` symlink) indexing 317 canon lessons (273 YouTube + 38 GitHub), 211 instincts & 249 experiences directly into `SessionStart`, `harness memory recall`, and `harness vault search` |
| [`Panniantong/Agent-Reach`](https://github.com/Panniantong/Agent-Reach) | Installed CLI `~/.local/bin/agent-reach` (`v1.6.3`), bound into `/harness:research`, `web-research-cited`, `video-and-memory`, `/harness:mmo` |
| [`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify) | Installed CLI `~/.local/bin/graphify` + MCP `graphify` via `power-tools` & `/harness:ai` |
| [`mksglu/context-mode`](https://github.com/mksglu/context-mode) | Installed CLI `~/.local/bin/context-mode` + MCP `context-mode` via `power-tools` |
| [`rtk-ai/rtk`](https://github.com/rtk-ai/rtk) | Installed CLI `~/.local/bin/rtk` via `power-tools` |
| [`topoteretes/cognee`](https://github.com/topoteretes/cognee) | Installed CLI `~/.local/bin/cognee` + MCP `cognee` via `power-tools`, `video-and-memory`, `/harness:ai` |
| [`oraios/serena`](https://github.com/oraios/serena) | Active MCP server `serena` (`mcp/mcp-profiles.json`) |
| [`github/github-mcp-server`](https://github.com/github/github-mcp-server) | Active MCP server `github` via `/harness:research` & `web-research-cited` |
| [`browser-use/browser-use`](https://github.com/browser-use/browser-use), [`puppeteer/puppeteer`](https://github.com/puppeteer/puppeteer) | Installed CLI `browser-use` + `/harness:mmo` & `/harness:fe` |
| [`abhigyanpatwari/GitNexus`](https://github.com/abhigyanpatwari/GitNexus) | Referenced in `/harness:ai` & `/harness:mmo` |
| [`openai/plugins`](https://github.com/openai/plugins) | Architectural patterns adopted (4-bucket token accounting, Layer-1 `<= 8000c` budget, progressive disclosure) |
| [`volcengine/OpenViking`](https://github.com/volcengine/OpenViking) | Reference architecture for self-evolving context DBs paired with local `scripts/memory-engine.cjs` |

## C. DROP — Standalone Apps, CMSs, Heavy Proxies, or Duplicate Harnesses

- **Standalone Products / CMSs / Engines** (use externally per project, never merge into an AI kit): [`toeverything/AFFiNE`](https://github.com/toeverything/AFFiNE), [`TryGhost/Ghost`](https://github.com/TryGhost/Ghost), [`strapi/strapi`](https://github.com/strapi/strapi), [`gohugoio/hugo`](https://github.com/gohugoio/hugo), [`windmill-labs/windmill`](https://github.com/windmill-labs/windmill), [`ParadevAI/Paradev`](https://github.com/ParadevAI/Paradev), [`paperclipai/paperclip`](https://github.com/paperclipai/paperclip).
- **Separate / Overlapping Harnesses or Heavy Proxies**: [`can1357/oh-my-pi`](https://github.com/can1357/oh-my-pi) (already installed as `omp` in Orca), [`google-research/harness2`](https://github.com/google-research/harness2), [`headroomlabs-ai/headroom`](https://github.com/headroomlabs-ai/headroom) (overlaps `context-mode` + `rtk`), [`ruvnet/ruflo`](https://github.com/ruvnet/ruflo), [`citrolabs/ego-lite`](https://github.com/citrolabs/ego-lite).
- **Courses, Awesome-Lists & Niche Catalogs** (reference reading, not runtime core): [`walkinglabs/learn-harness-engineering`](https://github.com/walkinglabs/learn-harness-engineering), [`hesreallyhim/awesome-claude-code`](https://github.com/hesreallyhim/awesome-claude-code), [`datawhalechina/easy-vibe`](https://github.com/datawhalechina/easy-vibe), [`msitarzewski/agency-agents`](https://github.com/msitarzewski/agency-agents) (bloat risk — we keep 14 focused Staff agents across all domains), [`K-Dense-AI/scientific-agent-skills`](https://github.com/K-Dense-AI/scientific-agent-skills) (scientific-only niche).
