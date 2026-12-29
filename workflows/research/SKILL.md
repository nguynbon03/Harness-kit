---
name: research
description: Investigate a technical question, repo, or market problem against primary sources and save cited findings.
user-invocable: true
disable-model-invocation: true
argument-hint: "<question, repo, or topic>"
---

# `/research` — Primary-Source Investigation

Use when you need verified facts from codebases, official docs, GitHub issues, or market signals before designing or deciding.

## Steps
1. **Frame the question**: State the exact decision this research will inform and what unknowns must be resolved.
2. **Gather primary evidence**: Read actual source files on disk first; for external tools/APIs/repos, query official docs, GitHub source trees, and recent issues. Dispatch `researcher` subagents in parallel when surveying 2+ independent sources.
3. **Separate fact from inference**: Tag verified file/command observations distinctly from assumptions or trade-offs.
4. **Produce decision-ready output**: Present a concise comparison table (strengths, risks, failure modes, recommendation) and save to `docs/research/<slug>.md` when the findings will be reused across sessions.

## Done means
- Every non-trivial claim cites an observed file path, command output, or primary URL.
- Open unknowns and concrete next actions are explicitly listed.
