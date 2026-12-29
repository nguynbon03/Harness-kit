---
name: harness:absorb
description: Use when the user shares a new GitHub repo to learn from or cherry-pick ("học repo này", "nhặt vào harness kit", "absorb") — enforces the Mandatory 7-Layer Full-Stack Absorption Law (prompts, references/assets, scripts, hooks, MCP/CLI, agents, exit-0 verification) without junk.
user-invocable: true
argument-hint: "<github-url-1> [github-url-2 ...]"
---

# `/harness:absorb` — Mandatory 7-Layer Full-Stack Repo Absorption Law

Never do a shallow summary or copy a bare `SKILL.md` that cannot run. Every absorbed capability must bring its complete working dependency chain.

## Mandatory 7-Layer Absorption Checklist
Before declaring any repo absorbed, audit and extract every layer required for it to actually work:
1. **Layer 1 — Prompts & Playbooks**: Verbatim `SKILL.md`, workflow commands, and core rules.
2. **Layer 2 — References, Templates & Assets**: Every sibling `references/`, `templates/`, `assets/`, and runnable `examples/` referenced by the skill.
3. **Layer 3 — Scripts & Executables**: Helper `scripts/` and `bin/` tools (`chmod +x`) required by the workflow.
4. **Layer 4 — Lifecycle Hooks**: Any `hooks/` or `hooks.json` guardrails/triggers (adapted cleanly to Antigravity protojson, Claude Code, and Codex schemas).
5. **Layer 5 — MCP & CLI Runtime**: Required MCP server config (`mcp.json`) or local CLI binaries (`command -v <bin>` verified or documented with install command).
6. **Layer 6 — Agent Definitions**: Specialist roles (`agents/*.md`) synced across Antigravity, Claude Code (`.md`), and Codex (`.toml`).
7. **Layer 7 — Discovery Wiring & `exit 0` Gate**: Link in parent `SKILL.md` + `skills/core/using-harness/SKILL.md` + `docs/CHERRY_PICK_MATRIX.md` (with clickable URL), strip non-operational junk (`CONTRIBUTING*`, `LICENSE*`, `CODE_OF_CONDUCT*`, `.github/`, `bench/`), and pass `npm test && node scripts/verify-refs.cjs && harness install && harness doctor`.

## Execution Procedure
1. Shallow-clone (`git clone --depth 1`) into `/tmp/hk-absorb-<slug>` and inspect the full tree.
2. For major/multi-repo harvests, dispatch parallel Orca Medium agents (`gemini-helium`, `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`, `claude-opus-5-5`) to audit and cherry-pick concurrently.
3. Clean `/tmp/hk-absorb-*`, run the Layer-7 verification gate (`exit 0`), and commit + push to `origin main`.

## Done means
- All 7 layers audited and wired, 0 junk files, 0 broken `SKILL.md` links, `npm test` + `harness doctor` exit `0`, and changes pushed to `origin main`.
