---
name: harness-codemode-mcp
description: Two-tool Code-Mode MCP (search + execute), default dry-run writes (apply:true), out-of-band secret links, and digest-bound execution receipts. Use when building MCP servers or agent-first backend harnesses. Not for static HTML.
layer: skill
kit: backend-swarm-kit
trigger_keywords: code-mode, codemode, mcp-server, harness-engineering, dry-run-apply, digest-consent, tool bloat, human-in-the-loop, xây mcp, tạo mcp, kết nối mcp, kiến trúc harness, nhiều tool quá, chạy nháp trước, xin phép trước khi
user-invocable: false
---

# `harness-codemode-mcp`

> Department: `backend-swarm-kit` | Two-tool Code-Mode MCP servers, dry-run `apply:true` consent digests, secret-blind spawning, and control/execution plane isolation.

## Inputs
- Target MCP server code, `.mcp.json` / `mcp.json` definitions, agent harness blueprints, and task boundaries from `_ai/tasks/TASK-XX/spec.md` and `_ai/HANDOFF.md`.

## References
| Reference | When to read |
| :--- | :--- |
| [Code-Mode MCP & Out-of-Band Secrets](references/codemode-mcp-and-consent.md) | Collapsing `>12` CRUD tools into `search` + `execute`, enforcing `apply:true` dry-run plans, `AI Undo`, or 10-minute out-of-band secret links. |
| [STM Digest Plans & Cloud Harness](references/stm-digest-plan-and-cloud-harness.md) | Implementing SHA-256 digest-bound human consent, durable `in_progress` receipts, or separating trusted control plane from TTL execution sandboxes. |
| [Writing for Agents](references/writing-for-agents.md) | Trimming tool/prompt context load, designing disclosed context pointers, and replacing negative bans with positive instructions. |

## Procedure
1. Look: Check `mykit memory recall "codemode mcp vault"` and `~/.mykit/brain/canon/` for prior MCP schema patterns, map server call sites with `serena` (`find_symbol`) or `graphify` (`query_graph`), and open only the needed file from `## References`.
2. Collapse tool bloat into Code Mode: When an API surface exceeds `12` endpoints, expose typed `search(query)` + `execute(code, { apply?: boolean })` inside a zero-network isolate (`45s` timeout, `<=50` SDK calls) and cap verbose tool outputs (`>4KB` raw or `>12KB` logs via `rtk`) to compact handles.
3. Enforce dry-run writes & durable receipts: Return a deterministic Request Plan + SHA-256 `digest` whenever `apply: true` is omitted; persist an `in_progress` receipt and prior-state snapshot (`change_id`) before executing external mutations so retries avoid double-charging and Undo respects newer human edits.
4. Keep credentials secret-blind: Reference environment placeholders (`${API_TOKEN}`) in `mcp.json`, inject runtime secrets via `scripts/vault-exec.mjs` or one-time 10-minute out-of-band setup links (`--stdin` locally), and isolate master keys in the control plane outside agent execution containers.
5. Hand off for independent verification (`Hunter != Verifier`): `backend-architect` implements the MCP server/config; `code-reviewer` and `security-auditor` audit tool count, digest binding, and secret boundaries.
6. Verify: Run `node "$HOME/.mykit/skills/harness-codemode-mcp/scripts/codemode-mcp-gate.mjs" <target-dir>` and `node "$HOME/.mykit/skills/harness-codemode-mcp/scripts/vault-exec.mjs" --self-check`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| :--- | :--- |
| Exposing `20–100` raw CRUD tools in one MCP server | Burns `25k–60k` tokens per turn and truncates pagination; instead expose two-tool `search` + `execute` Code Mode. |
| Mutating billing, customer data, or public channels without `apply: true` | Causes accidental irreversible writes; always default to dry-run Request Plans gated by digest-bound human approval. |
| Hardcoding API keys/DSNs in `.mcp.json` or accepting secrets via chat `settings.set` | Leaks credentials into transcripts and git; always use `${ENV_VAR}` placeholders, `scripts/vault-exec.mjs`, or 10-minute out-of-band links. |
| Placing GitHub App private keys or primary DB root DSNs inside agent sandboxes | Grants unbounded lateral authority; instead broker short-lived scoped tokens from a trusted control plane (`readonly: true` for DB MCPs). |

## Done means
- [ ] API surfaces with `>12` operations use `search` + `execute` Code Mode or lazy loading with bounded outputs.
- [ ] State-mutating tools return dry-run Request Plans by default, require `apply: true` / digest consent, and persist `in_progress` receipts before side effects.
- [ ] `.mcp.json` / `mcp.json` configs contain zero literal secrets or inline DSN passwords and enforce `readonly: true` on database templates.
- [ ] `node "$HOME/.mykit/skills/harness-codemode-mcp/scripts/codemode-mcp-gate.mjs" <target-dir>` and `scripts/vault-exec.mjs --self-check` exited `0` after the final edit.

## Guard
- Alone: Audits `.mcp.json` / server schemas, scaffolds dry-run `search` + `execute` contracts, and runs `scripts/codemode-mcp-gate.mjs`.
- Asks first: Before running live `apply: true` mutations against production APIs, billing systems, or external messaging channels.
- Never: Accept raw secrets pasted in chat tools, expose `DROP`/`TRUNCATE` to MCP clients, or ship hardcoded tokens in MCP configs.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/harness-codemode-mcp/...` execution paths.
- 2026-11-17 v3.10.0: Created modular skill combining `vibery-studio/gws-mcp`, `itsddvn/stm`, and `bestagentkits/cloud-harness-mcp`.
