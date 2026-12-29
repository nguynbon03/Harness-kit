---
name: cognee-graphrag
description: Local Mac GraphRAG memory engine (Cognee remember/recall) paired with terse Caveman token-saving voice. Use when indexing project memory or compact replies. Not for Docker.
layer: skill
kit: memory-media-kit
trigger_keywords: cognee, graphrag, caveman, concise-voice, đồ thị tri thức
user-invocable: false
---

# `cognee-graphrag`

> Department: `memory-media-kit` | Owner: `knowledge-curator` | Verifier: `code-reviewer` (`Hunter != Verifier`).

## Inputs
- Target project notes, architecture docs, or session memory artifacts to index or query locally.
- Active task contract from `_ai/tasks/TASK-XX/spec.md` and session context in `_ai/HANDOFF.md` when present.

## References
| Reference | When to read |
| --- | --- |
| [Cognee Guide](references/cognee-guide.md) | Installing, configuring, and calling local Mac Cognee v1.6.8 `add` / `cognify` / `search` primitives |
| [Caveman Concise Voice](references/caveman-concise.md) | Applying terse token-saving output formatting without dropping technical accuracy |

## Procedure
1. Look: Check `~/.mykit/brain/canon/` (or `mykit memory recall "cognee"`) for existing indexed namespaces, inspect local Cognee status via `scripts/cognee-check.mjs`, and open only the matching file in `## References`.
2. Scrub all candidate text before ingestion: redact secrets, API tokens, database DSNs, and personal `/Users/<name>` paths (`<REDACTED>` / `$HOME`).
3. Normalize entity and module names before running `cognify` so graph edges stay deduplicated across sessions, and use progressive 3-layer recall (query compact `<=120`-token summaries first before expanding full graph nodes).
4. Apply Caveman token discipline from [Caveman Concise Voice](references/caveman-concise.md) when terse output is requested: strip filler prose while keeping 100% of exact file paths, shell commands, exit codes, and causal facts intact.
5. Hand off any automated indexing scripts or memory promotion diffs to `code-reviewer` (or human `--approve` for canonical brain promotion; `Hunter != Verifier`).
6. Run `node "$HOME/.mykit/skills/cognee-graphrag/scripts/cognee-check.mjs"`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| --- | --- |
| Ingesting raw `.env`, DSNs, or `/Users/<name>` paths into GraphRAG | Leaks credentials into persistent local vector/graph stores; always scrub secrets and use `$HOME` before `add`/`cognify`. |
| Dumping full graph nodes into context on the first recall | Wastes thousands of tokens and dilutes attention; query compact `<=120`-token summaries first and expand selectively. |
| Indexing inconsistent module aliases (`authSvc` vs `auth-service`) | Fragments graph edges and degrades recall precision; normalize canonical entity names prior to `cognify`. |
| Over-compressing Caveman replies by dropping paths or commands | Makes replies unactionable; always preserve exact paths, flags, and exit codes while cutting filler prose. |

## Done means
- [ ] All ingested memory artifacts are privacy-scrubbed (zero secrets, DSNs, or hardcoded personal paths) with normalized entity names.
- [ ] Recall follows progressive 3-layer retrieval (`<=120`-token summary before full node expansion).
- [ ] Any Caveman-formatted outputs preserve 100% of file paths, commands, and causal evidence.
- [ ] `node "$HOME/.mykit/skills/cognee-graphrag/scripts/cognee-check.mjs"` exited `0` after the final edit.

## Guard
- Alone: Reads local references, scrubs/indexes non-secret memory notes, and runs `scripts/cognee-check.mjs`.
- Asks first: Before purging existing Cognee graph databases, promoting staging notes to canon, or installing system-level Python packages.
- Never: Index `.env*`/credentials, promote unreviewed staging notes into canon automatically, or claim verified before running `cognee-check.mjs` after the last edit.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/cognee-graphrag/...` execution paths.
- 2026-11-17 v3.1.0: Integrated upstream skill assets into modular `skills/cognee-graphrag`.
