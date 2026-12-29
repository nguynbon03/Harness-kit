# Complete 46-Repository Audit & Cherry-Pick Matrix (`Harness Kit v2.1`)

## A. KEEP — Verbatim Cherry-Picked into `Harness-kit`

| Repository | Where Placed in `Harness-kit` |
|---|---|
| [`obra/superpowers`](https://github.com/obra/superpowers) | `workflows/{spec,plan,build,fix,review,ship}/references/` + `skills/core/{using-harness,tdd,systematic-debugging,verification-gate,writing-for-agents,git-worktree}/references/` |
| [`mattpocock/skills`](https://github.com/mattpocock/skills) | `workflows/{research,grill,spec,plan,build,fix,review,ship,retro}/references/` + `skills/core/{tdd,domain-modeling,writing-for-agents}/references/` |
| [`garrytan/gstack`](https://github.com/garrytan/gstack) | `workflows/{grill,plan,review,ship,retro}/references/` + `skills/packs/packs.json` opt-in pack model |
| `~/claude-kit` (`claudekit-engineer` v2.19.1) | `orchestration-protocol.md`, `review-audit-self-decision.md`, `set-active-plan.cjs`, `resolve_env.py` |
| [`heydamir/unslop`](https://github.com/heydamir/unslop) | `skills/packs/web-saas/references/unslop/` (full `SKILL.md`, 7 references, `snapshot.mjs` & `story.mjs`) |
| [`Leonxlnx/taste-skill`](https://github.com/Leonxlnx/taste-skill) | `skills/packs/web-saas/references/taste-skill/` |
| [`blader/humanizer`](https://github.com/blader/humanizer) | `skills/packs/growth-content/references/humanizer/SKILL.md` (paired with `humanizer-tieng-viet`) |
| [`cloudflare/security-audit-skill`](https://github.com/cloudflare/security-audit-skill) | `skills/packs/security-redteam/references/cloudflare-audit/` |
| [`SnailSploit/Claude-Red`](https://github.com/SnailSploit/Claude-Red) | `skills/packs/security-redteam/references/claude-red/` |
| [`DeadInternetStudios/100x-engineer-skill`](https://github.com/DeadInternetStudios/100x-engineer-skill) | `skills/core/verification-gate/references/100x-engineer-verification.md` + HMAC receipt ledger |
| [`DietrichGebert/ponytail`](https://github.com/DietrichGebert/ponytail) | `skills/core/ponytail/SKILL.md` (6-step YAGNI ladder) |
| [`JuliusBrussee/caveman`](https://github.com/JuliusBrussee/caveman) | `skills/core/caveman/SKILL.md` (opt-in terse output) |
| [`alibaba/open-code-review`](https://github.com/alibaba/open-code-review) | `workflows/review/references/open-code-review/` |
| [`JetBrains/thinkrail`](https://github.com/JetBrains/thinkrail) | `workflows/spec/references/thinkrail/README.md` |
| [`obsidianmd/obsidian-skills`](https://github.com/obsidianmd/obsidian-skills) | `skills/packs/data-media/references/obsidian-skills/` |
| [`googlecolab/google-colab-cli`](https://github.com/googlecolab/google-colab-cli) | `skills/packs/data-media/references/colab-operator/SKILL.md` (CPU/GPU/TPU sessions, ADC scopes, ephemeral `colab run`, cost safety; dropped `src/`, `tests/`, demos, `LICENSE`, `CONTRIBUTING.md`) |
| [`rohitg00/agentmemory`](https://github.com/rohitg00/agentmemory) | `skills/core/video-and-memory/references/agentmemory/{memory-discipline,lesson,handoff,recall}.md` (dropped `website/`, `assets/`, `bench/`, `src/`, `eval/`, daemon docs) |
| [`centminmod/my-claude-code-setup`](https://github.com/centminmod/my-claude-code-setup) | `skills/core/writing-for-agents/references/centminmod-core-rules.md` + `skills/core/power-tools/references/audit-session-metrics/{audit-session-metrics,quick-audit}.md` (dropped `CLAUDE-*.md` templates, `README-v*.md`, `secure-prompts.md` fluff, 20+ JSONL chart scripts) |
| [`luongnv89/claude-howto`](https://github.com/luongnv89/claude-howto) | `skills/core/writing-for-agents/references/claude-howto-claude-md.md` + `workflows/build/references/refactor/{SKILL,code-smells,refactoring-catalog}.md` + `workflows/review/references/claude-howto-review/{review-checklist,finding-template}.md` (dropped `vi/`/`zh/` duplicates, `.github/`, PNGs, `04-subagents/`, generic `blog-draft`/`brand-voice`, `CONTRIBUTING*`/`LICENSE*`) |
| [`D4Vinci/Scrapling`](https://github.com/D4Vinci/Scrapling) | `skills/packs/mmo-scraping/references/scrapling/` (`SKILL.md`, `references/`, `examples/` — dropped Python pkg source, `tests/`, `docs/locales/`, `LICENSE*`) |
| [`JCodesMore/ai-website-cloner-template`](https://github.com/JCodesMore/ai-website-cloner-template) | `skills/packs/mmo-scraping/references/ai-website-cloner/` (`SKILL.md`, `references/{inspection-guide,framer-and-motion}.md` — dropped Next.js app boilerplate & `LICENSE*`) |
| [`HKUDS/CLI-Anything`](https://github.com/HKUDS/CLI-Anything) | `skills/packs/reverse-cli/references/cli-anything/` (`HARNESS.md`, `guides/`, `commands/`, `repl_skin.py`, `skill_generator.py`, `preview_bundle.py` — dropped app-specific `agent-harness/` bloat & `cli-hub/`) |
| [`karpathy/autoresearch`](https://github.com/karpathy/autoresearch) | `skills/packs/reverse-cli/references/autoresearch/program.md` (dropped GPT GPU `train.py`, `prepare.py`, `uv.lock`) |

## B. INTEGRATED — Bound via CLI / MCP / Domain Pack (Do Not Copy Heavy Source)

| Repository | Integration Layer |
|---|---|
| [`Panniantong/Agent-Reach`](https://github.com/Panniantong/Agent-Reach) | Bound into `workflows/research`, `skills/core/web-research-cited`, `skills/core/video-and-memory`, `skills/packs/mmo-scraping` |
| [`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify) | Local binary `~/.local/bin/graphify` + MCP `graphify` via `skills/core/power-tools` |
| [`mksglu/context-mode`](https://github.com/mksglu/context-mode) | Local binary `~/.local/bin/context-mode` via `skills/core/power-tools` |
| [`rtk-ai/rtk`](https://github.com/rtk-ai/rtk) | Local binary `~/.local/bin/rtk` via `skills/core/power-tools` |
| [`topoteretes/cognee`](https://github.com/topoteretes/cognee) | Local binary `~/.local/bin/cognee` via `skills/core/power-tools` + `video-and-memory` |
| [`oraios/serena`](https://github.com/oraios/serena) | Active MCP server `serena` via `skills/packs/reverse-cli` |
| [`github/github-mcp-server`](https://github.com/github/github-mcp-server) | Active MCP server `github` via `workflows/research` & `web-research-cited` |
| [`browser-use/browser-use`](https://github.com/browser-use/browser-use), [`puppeteer/puppeteer`](https://github.com/puppeteer/puppeteer) | `skills/packs/mmo-scraping/SKILL.md` |
| [`abhigyanpatwari/GitNexus`](https://github.com/abhigyanpatwari/GitNexus) | `skills/packs/reverse-cli/SKILL.md` |
| [`openai/plugins`](https://github.com/openai/plugins) | Architectural patterns adopted (4-bucket token accounting, progressive disclosure) |

## C. DROP — Standalone Apps, CMSs, Heavy Proxies, or Duplicate Harnesses

- **Standalone Products / CMSs / Engines** (use externally per project, never merge into an AI kit): [`toeverything/AFFiNE`](https://github.com/toeverything/AFFiNE), [`TryGhost/Ghost`](https://github.com/TryGhost/Ghost), [`strapi/strapi`](https://github.com/strapi/strapi), [`gohugoio/hugo`](https://github.com/gohugoio/hugo), [`windmill-labs/windmill`](https://github.com/windmill-labs/windmill), [`ParadevAI/Paradev`](https://github.com/ParadevAI/Paradev), [`paperclipai/paperclip`](https://github.com/paperclipai/paperclip).
- **Separate / Overlapping Harnesses or Heavy Proxies**: [`can1357/oh-my-pi`](https://github.com/can1357/oh-my-pi) (already installed as `omp` in Orca), [`google-research/harness2`](https://github.com/google-research/harness2), [`headroomlabs-ai/headroom`](https://github.com/headroomlabs-ai/headroom) (overlaps `context-mode` + `rtk`), [`ruvnet/ruflo`](https://github.com/ruvnet/ruflo), [`citrolabs/ego-lite`](https://github.com/citrolabs/ego-lite).
- **Courses, Awesome-Lists & Niche Catalogs** (reference reading, not runtime core): [`walkinglabs/learn-harness-engineering`](https://github.com/walkinglabs/learn-harness-engineering), [`hesreallyhim/awesome-claude-code`](https://github.com/hesreallyhim/awesome-claude-code), [`datawhalechina/easy-vibe`](https://github.com/datawhalechina/easy-vibe), [`msitarzewski/agency-agents`](https://github.com/msitarzewski/agency-agents) (bloat risk — we keep 6 focused agents), [`K-Dense-AI/scientific-agent-skills`](https://github.com/K-Dense-AI/scientific-agent-skills) (scientific-only niche).
