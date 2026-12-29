---
name: power-tools
description: Integrated local accelerator toolbelt combining graphify (AST code graph), context-mode (SQLite FTS5 output virtualization), rtk (Rust Token Killer), and cognee (GraphRAG memory).
---

# Local Power-Tools Integration

Use these installed local binaries (`~/.local/bin/`) to maximize speed, accuracy, and context efficiency without dumping raw bloat into the prompt.

| Tool | Source Repo | When to Use | Core Usage |
|---|---|---|---|
| **`graphify`** | `https://github.com/graphify-labs/graphify` | Auto-enabled MCP: mapping dependencies, god nodes, and blast radius before refactoring | `graphify build .` or MCP `graphify` (`query_graph`, `god_nodes`, `get_neighbors`, `shortest_path`) |
| **`gitnexus`** | `https://github.com/abhigyanpatwari/GitNexus` | Auto-enabled MCP: call-graph tracing, blast-radius impact checks, and local ONNX search | `gitnexus analyze` once per repo, then MCP `gitnexus` (`impact`, `context`, `query`, `detect_changes`) |
| **`context-mode`** | `https://github.com/mksglu/context-mode` | Auto-enabled MCP: compressing huge logs, API payloads, or snapshots via SQLite FTS5 + BM25 (up to 98% cut) | MCP `context-mode` (`ctx_execute`, `ctx_batch_execute`, `ctx_search`) |
| **`rtk`** | `https://github.com/rtk-ai/rtk` | Auto-rewrites strictly allowlisted local read-only commands via `PreToolUse` (60–90% cut; toggle via `harness mode rtk on\|off`) | Automatic on `git status/diff/log/show/branch/stash list`, `ls`, `docker ps/images`; manual `rtk rg`, `rtk npm test`, `rtk pytest` |
| **`cognee-mac`** | `https://github.com/topoteretes/cognee` | Offline Mac GraphRAG (`FastEmbed + GLiNER2 + LadybugDB + LanceDB`, 0MB idle RAM) | `harness memory learn "..." "..." --graph` / `harness memory recall "<query>" --graph` / `cognee-mac remember\|recall` |

## Token-Waste & Cost Audit Playbooks (`centminmod`, `claude-mem`, `claude-howto`)
- [`references/audit-session-metrics/audit-session-metrics.md`](references/audit-session-metrics/audit-session-metrics.md) | [`references/session-metrics/SKILL.md`](references/session-metrics/SKILL.md) (`scripts/session-metrics.py`, `references/{jsonl-schema,pricing}.md`)
- [`references/agent-cost-report/SKILL.md`](references/agent-cost-report/SKILL.md) (`scripts/acr.py`) | [`references/centminmod-consult-codex/SKILL.md`](references/centminmod-consult-codex/SKILL.md) | `references/claude-howto-hooks/context-tracker-tiktoken.py`

## Rules
- Verify the binary exists (`command -v <tool>`) before relying on it; fall back cleanly to standard tools (`rg`, `git`, `node`) if unavailable.
- Never let a compression wrapper hide an actual error exit code or failing stack trace.
