---
name: harness:absorb
description: Use when user shares any GitHub repo, post, video, or link to learn/absorb ("học repo này", "hấp thụ", "absorb") into harness kit — dedups CHERRY_PICK_MATRIX & merges verbatim 7-layer gems.
user-invocable: true
argument-hint: "<repo-url | post-url | video-url | blog-url ...>"
---

# `/harness:absorb` — Permanent Universal Verbatim Absorption Law (Repos, Posts, Videos & Links)

Auto-enforced by the `PreInvocation` (Antigravity) and `UserPromptSubmit` (Claude/Codex) hooks plus `harness absorb-check` / `harness_absorb_check`. Never write shallow summaries, never ship broken stubs, and never duplicate what Harness Kit already owns.

## Playbook Reference
- **Universal Multi-Source Deduplication, Domain-Merge & Report Protocol**: [`references/incremental-dedup-protocol.md`](references/incremental-dedup-protocol.md)

## Step 0 — Deterministic Pre-Check (Auto-Hook + CLI)
1. Run `harness absorb-check "<urls>"` (or inspect injected hook directive) against `docs/CHERRY_PICK_MATRIX.md`, `workflows/`, `skills/{core,domains}/`, and `agents/`.
2. Classify every URL: **`NEW`** (full 7-layer verbatim absorb), **`MERGE-DOMAIN`** (merge into existing `/harness:{fe,be,db,devops,security,mmo,growth,data,ai}`), **`DELTA`** (surgical upgrade), **`MEMORY-ONLY`** (durable rule/lesson into Auto-Memory or Lesson Vault), or **`SKIP-DUP`** (explicit skip with exact existing equivalent).

## Source Ingestion & Origin-Verbatim Rule
- **GitHub / GitLab Repos (Cartography First — `/harness:init` Style)**: Shallow-clone (`git clone --depth 1`) into `/tmp/hk-absorb-<slug>`, read `README.md` and map the **entire tree** (incl. hidden `.claude/`, `.agents/`, `.omp/`, `skills/`, `scripts/`, `hooks/`, `references/`) before filtering noise, then copy **complete verbatim author files** so every skill/mode/script runs identically to origin (Layer-1 `SKILL.md <= 80L` acts strictly as the router).
- **X / Twitter, Reddit, YouTube, Bilibili, Blogs, Docs**: Extract full text/transcripts via `agent-reach read <url>` or live web fetch — never guess from titles/snippets. Distill reusable procedures/patterns into the cheapest effective lever (Skill/Reference -> Script -> Hook -> Auto-Memory -> Lesson Vault).

## Mandatory 7-Layer Wiring & Auto-Domain Merge
1. **Prompts & Modes** (verbatim `references/` + router `SKILL.md <= 80L`)
2. **References, Templates & Assets** (`references/`, `templates/`, `assets/`, `examples/`, zero broken links)
3. **Executable Scripts & Gates** (`scripts/`, `bin/`, `chmod +x`, syntax/run verified `exit 0`)
4. **Lifecycle Hooks & Guardrails** (`hooks/`, `hooks.json` across AGY/Claude/Codex)
5. **MCP & CLI Runtime** (`scripts/mcp-sync.cjs`, `scripts/check-clis.cjs`)
6. **Owning Specialist Wiring** (`agents/<role>.md` >= 60L Staff-grade with situational triggers + `deep-fanout-dispatch.md`)
7. **Before-vs-After Diff, Live 1-Run Smoke Proof & `exit 0` Gate**: Update `docs/CHERRY_PICK_MATRIX.md` + `docs/ABSORB_MANIFEST.json`, run `harness absorb-audit --upstream /tmp/hk-absorb-<slug> --repo <owner/repo>` (`exit 0`), clean `/tmp/hk-absorb-*`, run `harness absorb-audit --report <owner/repo> --smoke` (live-executing every new hook/script/gate >= 1x and emitting Before-vs-After diff + grouped absorbed inventory + Audit Report Table), and pass `harness absorb-audit && node scripts/verify-refs.cjs && npm test && harness install && harness doctor`.

## Done means
- Audit Report Table + Before-vs-After diff + grouped absorbed inventory + live 1-run smoke proof published (`harness absorb-audit --report <owner/repo> --smoke`), all `NEW`/`MERGE-DOMAIN`/`DELTA` gems copied **verbatim** across 7 layers into matching domains & Staff agents, `docs/CHERRY_PICK_MATRIX.md` + `docs/ABSORB_MANIFEST.json` updated, `harness absorb-audit` (`exit 0`), 0 broken links, `npm test` + `harness doctor` exit `0`.
