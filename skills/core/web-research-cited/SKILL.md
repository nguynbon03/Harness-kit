---
name: web-research-cited
description: Use when researching repos, markets, niches, libraries, or reading YouTube/Reddit/X/Bilibili/Xiaohongshu/LinkedIn links — live web search, GitHub MCP & Agent-Reach with clickable URLs.
---

# Cited Web Research & Agent-Reach (Mandatory Source Links)

Always search live internet sources before designing unfamiliar systems, picking tools/niches, or analyzing external links.

## Multi-Channel Extraction Stack
1. **Silent 4-Tier CLI Recon FIRST (Zero Browser-Checkpoint Law)**: For social/checkpoint-risk URLs (`facebook.com`, `instagram.com`, `x.com`, `tiktok.com`, `threads.net`, `linkedin.com`, `xiaohongshu.com`), ALWAYS run `node workflows/harness-research/scripts/url-fetch-cascade.mjs "<url>"` + passive `search_web`/OSINT FIRST — NEVER launch a browser or ask for social login unless explicitly commanded by the user.
2. **Live Web Search & GitHub MCP**: Query official docs, GitHub source trees (`get_repository_tree`, `get_file_contents`), issues, releases, npm/PyPI, Hacker News, Dev.to.
3. **Agent-Reach (`~/.local/bin/agent-reach`)** — Use whenever inspecting social, video, or forum content:
   - `agent-reach channels` — list available platform channels.
   - `agent-reach read <url>` — extract full body, comments, or **YouTube/Bilibili transcripts & subtitles**.
   - `agent-reach <channel> search "<query>" --limit 10` — search Reddit, Twitter/X, YouTube, Xiaohongshu, Bilibili, V2EX, LinkedIn, Boss Zhipin, Xueqiu, Xiaoyuzhou podcasts.
   - Respect Agent-Reach red lines: strictly read-only, never ask for passwords, report clearly if login/captcha is required.
3. **Output Virtualization**: Route large fetched payloads through `context-mode` when needed so raw dumps do not bloat context.

## Mandatory Reporting Rules
- Prioritize niche/monetization signals, real code/tests over marketing hype, and primary sources.
- **Always display direct, clickable URLs (`https://...`)** grouped by platform for every finding.
- Tag verified facts (`OBSERVED`) separately from trade-offs or unknowns.
