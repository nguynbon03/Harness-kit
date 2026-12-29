# Incremental Deduplicating Repo Absorption Protocol (`v4.5`)

Whenever the user shares one or more GitHub repositories to inspect or absorb into Harness Kit, **never blindly duplicate existing capabilities** and **never skip unique non-duplicate gems**.

## Step 0 — Deduplication Pre-Check (Mandatory Before Copying Any File)
1. Check [`docs/CHERRY_PICK_MATRIX.md`](../../../docs/CHERRY_PICK_MATRIX.md) (Sections A, B, C).
2. Inspect overlapping skills/scripts across `workflows/`, `skills/core/`, `skills/domains/`, `agents/`, and `mcp/mcp-profiles.json`.
3. Shallow-clone (`git clone --depth 1`) and inspect the **entire tree** (including hidden `.omp/`, `.agents/`, `.claude/`, `scripts/`, `references/`, `hooks/` — never stop at the root `README.md`).

## 3-Bucket Classification Matrix

| Verdict | Criteria | Required Action |
|---|---|---|
| **`NEW` (Unique Gem)** | Provides a concrete capability, runnable script, verifier gate, hook, or non-overlapping playbook absent from Harness Kit. | Execute full **7-Layer Absorption Law** -> place into the exact matching `workflows/` or `skills/{core,domains}/` -> wire into parent `SKILL.md` AND owning specialist `agents/<role>.md` -> execute scripts live (`exit 0`). |
| **`DELTA` (Surgical Upgrade)** | Overlaps an existing skill/script in Harness Kit, but adds a proven edge-case check, bugfix, or sharper protocol. | Merge ONLY the net-new delta into the single-source-of-truth file; keep `0` duplicate copies. |
| **`DUPLICATE` / `STANDALONE` (Skip)** | Duplicates existing Harness Kit capabilities (e.g., another generic TDD/review prompt or proxy overlapping `context-mode`+`rtk`), OR is a standalone app/CMS/binary product (`Ghost`, `Strapi`, `AFFiNE`, etc.). | **Explicitly skip** and log the exact overlap/reason in `docs/CHERRY_PICK_MATRIX.md` so future sessions never waste time re-auditing it. |

## Required Output Report Table
Always report every inspected repo in one transparent audit table:

```markdown
| Repo (Clickable URL) | Classification (`NEW` / `DELTA` / `SKIP-DUP`) | Absorbed Files / Scripts OR Exact Existing Equivalent | Target Domain & Owner Agent |
|---|---|---|---|
```
