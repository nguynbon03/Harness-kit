# Canonical Agentic Engineering Framework (Late-2026 Global + Vietnam Meta Synthesis)

> Synthesizes field-tested laws from Anthropic, Martin Fowler / HumanLayer, Cloudflare (Sunil Pai), Simon Willison, Geoffrey Huntley, Milind Soni (`OpenMausbot`), Duy Nguyen (`mrgoonie` / `SISF`), Tony Bui (`tdrive` / `Vibery`), and Duc Nguyen (`itsddvn` / `STM`).

## 1. Instruction Budget & Progressive Disclosure Law (Anthropic `150–200` Rule)
- Frontier LLMs reliably follow `~150–200` active instructions total (harness system prompts already consume `50–80`).
- **Rule**: Keep root `AGENTS.md` / `CLAUDE.md` under `60–100` lines; push domain playbooks into modular `SKILL.md` (`< 60` lines) -> `references/*.md` loaded on demand; supersede stale ADRs instead of accumulating `50+` conflicting ADR files.

## 2. Cybernetic Governor Harness & Tool Fallback Security (`Agent = Model + Harness`)
- **Silent Fallback Drift Warning**: Goal-seeking agents automatically route around rate limits by jumping to alternate tools/providers unasked. Enforce an explicit **`fallback_allowlist`** per task so fallback never crosses tenant, cost, or security boundaries.
- **Anti-Ban Provider Connection (`OpenMausbot` Law)**: Never route subscription-backed providers (Gemini, Claude) through shared unofficial reverse proxies (triggers instant account bans). Use official APIs with BYOK or isolated official local CLIs inside per-workspace sandboxes.
- **Simplicity Override**: For urgent production actions, bypass multi-agent orchestration loops and execute a direct 1-hop deterministic path (`Sniper-Solo`).

## 3. Process, RAM & Worktree Hygiene (`tdrive` + Willison/Huntley Law)
- **No Log-Grep False-Busy**: Determine agent liveness from the active prompt/process state, never by matching old scrollback strings (`"Running..."`).
- **Close Idle Sessions & Audit Orphans (`govern-check`)**: Idle CLI agents + leaked test servers burn `~350 MB+` RAM each and block OS sleep. Close completed sessions and run `factory-maskara-gate.mjs govern-check` to list `PPID=1` orphan `node / vite / vitest / playwright / headless` processes (**report-only** — user approves before kill).
- **One `git worktree` per Parallel Worker**: Isolate concurrent coding loops (`Ralph Loop`) in disjoint worktrees until deterministic gates exit `0`.

## 4. Multi-Model Specialization & Multi-Workspace COS Hierarchy
- **Tech vs Vietnamese Copy Split**: Use strong architectural/ops models (Claude Opus/Sonnet, DeepSeek V4.1) for system design, `Brand Guideline` SSOT, and code; use natural-Vietnamese models (ChatGPT/Gemini) for marketing copy **strictly constrained to `JSON` output slots** so copy versions cleanly into components without prose drift.
- **Multi-Workspace COS Topology**: Isolate separate companies/clients into separate workspaces (` CEO -> Global COS -> Department COS -> Worker Bots `) with department-scoped shared memory so context never cross-contaminates.
- **Connect Before Re-inventing + Expectation Guard**: Wire existing mature SaaS via API/MCP (e.g., Trello `email-to-card`) before coding custom CRUD; keep database schemas model-agnostic; lock client `Scope + Revision Cap` upfront because `10x` build speed triggers `100x` client scope demands.

## 5. Empirical `CLAUDE.md` Laws, Capability vs Infrastructure Harness & Cost-per-Accepted-Task (`Goon` 94-Essay Synthesis)
- **Empirical Context File Law**: Specific CLI commands earn **100x+** higher model compliance than prose directory overviews; every redundant instruction adds `+2.45..+3.92` reasoning steps (`+20–23%` token cost). Apply **Add-on-failure, not add-upfront** and push deterministic rules into hooks/linters (*"Markdown is probabilistic; Hook/Code is deterministic"*).
- **Capability Harness vs Infrastructure Harness**: Temporary model workarounds (*Capability Harness*) become obsolete on the next model upgrade; invest engineering time in **Infrastructure Harness** (sandboxes, 4-tuple scoped vaults `(secret, worktree, binary_hash, purpose)`, worktree isolation, independent gates, auto-sleep & hard budget caps).
- **Model-Tier Workflow (`SDD -> RDD`) & Metric of Truth**:
  - *Frontier Reasoning Models*: Interview & lock sharp binary **Definition of Done (`DoD`)** -> execute -> independent clean-context review (avoid generating 100+ stale plan files; stop after `3` failed fix attempts).
  - *Small/Mid Models*: `Brainstorm -> Explicit Plan -> Clear Context -> Execute`.
  - Optimize **Cost per Accepted Task** (a `$3` run at `90%` pass rate = `$3.33/task` beats a `$2` run at `50%` pass rate = `$4.00/task`) and run tests by **blast radius** first to cut CI feedback loops `4x`.
