---
name: harness:research
description: Primary-source & live benchmark-site research via Agent-Reach, live web search, GitHub MCP, Graphify AST, Lesson Vault, and parallel deep-reference scouts with clickable URLs.
user-invocable: true
argument-hint: "<question, market, repo, or URL>"
---

# `/harness:research` — Primary-Source, Live Benchmark-Site & Deep-Reference Investigation

Use before designing, choosing tools/repos, or validating a market/monetization idea. Never guess when live primary sources, real benchmark sites, or bundled deep references exist.

## Bound Toolbelt (Use Every Applicable Layer)
1. **Live Web Search, Benchmark Sites & GitHub MCP**: Inspect 3–5 live top websites/apps in the target category (UX, onboarding, pricing, ops/admin, trust cues), plus official docs, GitHub repo trees, issues, npm/PyPI, HN, Dev.to.
2. **Agent-Reach (`~/.local/bin/agent-reach`) — Multi-Platform Deep Extraction**:
   - Run `agent-reach channels` and `agent-reach read <url>` or `agent-reach <channel> search "<query>" --limit 10` for YouTube transcripts, Reddit, X/Twitter, GitHub, Xiaohongshu, Bilibili, V2EX, LinkedIn, podcasts.
   - Never fabricate body text from snippets; obey `agent-reach` read-only & login red lines.
3. **Lesson-Everyday Vault & Local Codebase Accelerators**:
   - Run `harness vault search "<topic>"` + `harness memory recall "<topic>"` for curated YouTube production lessons & Failure DNA.
   - Use `graphify` (AST code graph), `serena` (LSP symbols), and `context-mode` (FTS5 compression) automatically.

## Deep Playbook References
- [`references/matt-research.md`](references/matt-research.md) — primary-source synthesis format | [`references/matt-wayfinder.md`](references/matt-wayfinder.md) — fog-clearing exploratory research | [`references/ecc-research/benchmark-methodology/SKILL.md`](references/ecc-research/benchmark-methodology/SKILL.md) — 9-dim competitor scoring | [`references/ecc-research/osint-investigation/SKILL.md`](references/ecc-research/osint-investigation/SKILL.md) — sparse-clue OSINT.
- [`../../skills/core/using-harness/references/deep-fanout-dispatch.md`](../../skills/core/using-harness/references/deep-fanout-dispatch.md) — parallel scout fan-out -> Case Brief protocol.

## Steps
1. **Frame the decision**: Name the exact decision, 5-angle unknowns, and category benchmarks to inspect.
2. **Fan out parallel read-only `researcher` scouts**: Split across (a) 3–5 live benchmark sites, (b) nested domain `references/` + `scripts/` + `assets/`, and (c) `harness vault search` + GitHub/social sources.
3. **Inspect real artifacts**: Verify actual source files, runnable scripts, and full threads/transcripts rather than marketing blurbs.
4. **Emit Benchmark Table + Case Briefs with Clickable URLs**: Report direct `https://...` links, Benchmark Feature Parity matrix, Keep/Drop comparisons, exact runnable script paths, and `OBSERVED` vs inferred tags. Save reusable reports to `docs/research/<slug>.md`.

## Done means
- Every claim cites a direct clickable URL, observed file path, or command output; live benchmark parity and Case Briefs are ready for `/harness:grill` or `/harness:plan`.
