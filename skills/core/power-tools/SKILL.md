---
name: power-tools
description: Integrated local accelerator toolbelt combining graphify (AST code graph), context-mode (SQLite FTS5 output virtualization), rtk (Rust Token Killer), and cognee (GraphRAG memory).
---

# Local Power-Tools Integration

Use these installed local binaries (`~/.local/bin/`) to maximize speed, accuracy, and context efficiency without dumping raw bloat into the prompt.

| Tool | Source Repo | When to Use | Core Usage |
|---|---|---|---|
| **`graphify`** | `https://github.com/graphify-labs/graphify` | Mapping dependencies, god nodes, and blast radius in medium/large repos before refactoring | `graphify build .` or MCP `graphify` (`query_graph`, `god_nodes`, `get_neighbors`, `shortest_path`) |
| **`context-mode`** | `https://github.com/mksglu/context-mode` | Compressing huge terminal logs, API payloads, or browser snapshots via SQLite FTS5 + BM25 (up to 98% token reduction) | `context-mode index` / `context-mode hook` / MCP sandbox execution |
| **`rtk`** | `https://github.com/rtk-ai/rtk` | Filtering noisy CLI output (`git status/diff/log`, `npm test`, `pytest`, `cargo test`) by 60–90% | `rtk git status`, `rtk git diff`, `rtk npm test` (use explicitly when output is verbose; never blindly rewrite scripts) |
| **`cognee`** | `https://github.com/topoteretes/cognee` | Cross-session GraphRAG memory for architecture, multi-hop domain knowledge, and research synthesis | `cognee` CLI / Python pipeline for ingesting & querying structured project knowledge |
| **`gitnexus`** | `https://github.com/abhigyanpatwari/GitNexus` | Zero-server code intelligence, call-graph tracing, and blast-radius impact checks across unfamiliar repos | `gitnexus analyze` / `gitnexus status` alongside `graphify` & `serena` |

## Token-Waste Audit Playbooks (`centminmod/my-claude-code-setup`)
- [`references/audit-session-metrics/audit-session-metrics.md`](references/audit-session-metrics/audit-session-metrics.md) — session/project/instance token-waste audit workflow & scope routing.
- [`references/audit-session-metrics/references/quick-audit.md`](references/audit-session-metrics/references/quick-audit.md) — trigger taxonomy (`cache_break`, `tool_result_bloat`, `idle_gap_cache_decay`, `session_warmup_overhead`, `subagent_share`).

## Rules
- Verify the binary exists (`command -v <tool>`) before relying on it; fall back cleanly to standard tools (`rg`, `git`, `node`) if unavailable.
- Never let a compression wrapper hide an actual error exit code or failing stack trace.
