---
name: harness:research
description: Maximum-power primary-source investigation using Agent-Reach (all social/video/forum channels), live web search, GitHub MCP, Graphify AST, and Context-Mode with mandatory clickable URLs.
user-invocable: true
argument-hint: "<question, market, repo, or URL>"
---

# `/harness:research` — Maximum-Power Primary-Source Investigation

Use before designing, choosing tools/repos, or validating a market/monetization idea. Never guess when live primary sources exist.

## Bound Toolbelt (Use Every Applicable Layer)
1. **Built-in Live Web Search & GitHub MCP**: Query official docs, GitHub repo trees (`get_repository_tree`, `get_file_contents`), issues, releases, npm/PyPI, Hacker News, Dev.to.
2. **Agent-Reach (`~/.local/bin/agent-reach`) — Multi-Platform Deep Extraction**:
   - Run `agent-reach channels` to see active channels.
   - Use `agent-reach read <url>` or `agent-reach <channel> search "<query>" --limit 10` for **YouTube transcripts/subtitles**, **Reddit threads & comments**, **Twitter/X posts**, **GitHub**, **Xiaohongshu**, **Bilibili**, **V2EX**, **LinkedIn/Boss Zhipin jobs**, **Xueqiu**, **Instagram/Facebook**, **Xiaoyuzhou podcasts**.
   - Never fabricate body text from snippets; obey `agent-reach` read-only & login red lines.
3. **Local Codebase & Context Accelerators**:
   - `graphify` (`query_graph`, `god_nodes`) for local repo architecture.
   - `context-mode` (SQLite FTS5) when indexing large fetched payloads so raw dumps never bloat context.

## Deep Playbook Reference
- Read [`references/matt-research.md`](references/matt-research.md) for primary-source discipline and background-agent synthesis format.

## Steps
1. **Frame the decision**: Name the exact decision and unknowns to resolve.
2. **Fan out in parallel**: Dispatch `researcher` subagents across independent platforms/repos simultaneously.
3. **Inspect real artifacts**: Verify actual source files, tests, and full threads/transcripts rather than marketing copy.
4. **Report with mandatory clickable URLs**: Group findings by platform with direct `https://...` links, Keep/Drop comparison tables, and verified `OBSERVED` vs inferred tags. Save reusable reports to `docs/research/<slug>.md`.

## Done means
- Every claim cites a direct clickable URL, observed file path, or command output across relevant platforms.
- Clear Keep/Drop recommendation and concrete next step (`/harness:grill` or `/harness:spec`) are stated.
