---
name: harness:absorb
description: Use when user shares a GitHub repo to learn or cherry-pick ("học repo này", "absorb") into harness kit — deduplicates against CHERRY_PICK_MATRIX, absorbs only new 7-layer capabilities.
user-invocable: true
argument-hint: "<github-url-1> [github-url-2 ...]"
---

# `/harness:absorb` — Incremental Deduplicating 7-Layer Repo Absorption Law

Never do a shallow summary or duplicate what Harness Kit already owns. Deduplicate first, absorb ONLY genuinely new or net-delta capabilities with their complete runnable chain, and explicitly skip duplicates with rationale.

## Playbook Reference
- **Deduplication & 3-Bucket Protocol**: [`references/incremental-dedup-protocol.md`](references/incremental-dedup-protocol.md)

## Step 0 — Smart Deduplication Pre-Check (Zero-Bloat Law)
1. Audit `docs/CHERRY_PICK_MATRIX.md`, `workflows/`, `skills/{core,domains}/`, `agents/`, and `mcp/mcp-profiles.json` BEFORE copying anything.
2. Classify every candidate repo/artifact into **`NEW` (7-Layer Absorb)**, **`DELTA` (Surgical Merge)**, or **`DUPLICATE`/`STANDALONE` (Explicit Skip with Rationale)**.

## Mandatory 7-Layer Absorption Checklist (For Every `NEW` / `DELTA` Gem)
1. **Layer 1 — Prompts & Playbooks**: Verbatim `SKILL.md`, workflow commands, and core rules.
2. **Layer 2 — References, Templates & Assets**: Every sibling `references/`, `templates/`, `assets/`, and runnable `examples/`.
3. **Layer 3 — Scripts & Executables**: Helper `scripts/` and `bin/` tools (`chmod +x`) executed live to confirm `exit 0`.
4. **Layer 4 — Lifecycle Hooks**: Any `hooks/` or `hooks.json` guardrails adapted cleanly to Antigravity, Claude Code, and Codex.
5. **Layer 5 — MCP & CLI Runtime**: Required MCP server config (`scripts/mcp-sync.cjs`) or verified local CLI binaries.
6. **Layer 6 — Agent Role Wiring**: Wire into the exact owning specialist `agents/<role>.md` + `deep-fanout-dispatch.md`.
7. **Layer 7 — Discovery Wiring & `exit 0` Gate**: Link in parent `SKILL.md` + `using-harness` + `docs/CHERRY_PICK_MATRIX.md` (clickable URL), strip non-operational junk (`CONTRIBUTING*`, `LICENSE*`, `.github/`, `bench/`), and pass `npm test && node scripts/verify-refs.cjs && harness install && harness doctor`.

## Execution Procedure
1. Shallow-clone (`git clone --depth 1`) into `/tmp/hk-absorb-<slug>` and inspect the full tree (including hidden `.omp/`, `.agents/`, `.claude/`).
2. For multi-repo harvests, dispatch parallel autonomous scouts/specialists (execute end-to-end, never pause asking for human `"ok"`).
3. Clean `/tmp/hk-absorb-*`, run Layer-7 `exit 0` gate, report the 3-bucket table, and commit + push to `origin main`.

## Done means
- Deduplication table reported, all `NEW`/`DELTA` gems wired across all 7 layers + owning agent, 0 junk files, 0 broken links across all repo `.md` files, `npm test` + `harness doctor` exit `0`, pushed to `origin main`.
