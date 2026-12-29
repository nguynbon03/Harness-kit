---
name: pack-reverse-cli
description: Reverse-engineering, CLI wrapping, codebase graph indexing, and autonomous research pack integrating CLI-Anything, GitNexus, Graphify, Serena, and Karpathy autoresearch.
---

# Domain Pack: Reverse Engineering, CLI-Anything & Autonomous Research

Enable via `harness pack enable reverse-cli` for reverse engineering shipped artifacts, wrapping GUI/API tools into agent-ready CLIs, or running deep autonomous research loops.

## Integrated Open-Source Stack (Primary URLs)
- **CLI-Anything**: https://github.com/HKUDS/CLI-Anything — turning software/APIs/workflows into clean, structured JSON-output CLIs for agents.
- **GitNexus**: https://github.com/abhigyanpatwari/GitNexus — browser/local codebase knowledge-graph indexing and dependency exploration.
- **Graphify & Serena**: https://github.com/Graphify-Labs/graphify | https://github.com/oraios/serena — AST symbol graphs & semantic LSP navigation.
- **Karpathy Autoresearch**: https://github.com/karpathy/autoresearch — bounded iterative hypothesis $\rightarrow$ experiment $\rightarrow$ eval $\rightarrow$ keep/discard loop.

## Workflow
1. Inspect binary/bundle/API surface read-only first; document exact protocol/schema in `docs/research/<target>.md`.
2. Wrap repeatable operations into a minimal deterministic CLI with `--json` output and `exit 0` self-tests.
3. For iterative optimization, fix a single measurable metric and time/step budget before running autonomous loops.

## Done means
- Findings are backed by observed runtime/artifact evidence and any wrapped CLI passes automated tests (`exit 0`).
