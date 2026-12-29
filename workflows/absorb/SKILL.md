---
name: absorb
description: Use when the user shares a new GitHub repo to learn from or cherry-pick ("học repo này", "nhặt vào harness kit", "absorb") — inspects real source files, runs Keep/Drop triage, cherry-picks verbatim skills/scripts without junk, verifies 0 broken links & exit 0, and syncs all harnesses.
user-invocable: true
argument-hint: "<github-url-1> [github-url-2 ...]"
---

# `/absorb` — Continuous Repo Learning & Verbatim Cherry-Pick Engine

Keep Harness Kit continuously evolving from the best open-source repos without ever turning into bloat.

## Steps
1. **Inspect Real Tree First (Never Guess)**:
   - Shallow-clone (`git clone --depth 1`) into `/tmp/hk-absorb-<slug>` or query via `github` MCP (`get_repository_tree`).
   - Classify honestly into **KEEP Verbatim**, **INTEGRATE CLI/MCP**, or **DROP** (standalone apps, CMSs, duplicate runtimes, or overlapping proxies).
2. **Multi-Model Orca Debate (for major additions)**:
   - When absorbing architectural or multi-skill repos, launch 2+ Orca Medium agents (`orca agent launch --agent antigravity --model gemini-4-neon|gemini-4-carbon|claude-opus-5-5 --effort medium`) to challenge what truly earns its place vs what creates context bloat.
3. **Surgical Verbatim Cherry-Pick (Zero Junk)**:
   - Copy ONLY operational `SKILL.md`, `references/*.md`, `scripts/*`, and `agents/*.md` into the matching `workflows/`, `skills/core/`, or `skills/packs/<pack>/references/`.
   - Strip all non-operational repo junk (`CONTRIBUTING*`, `LICENSE*`, `CODE_OF_CONDUCT*`, `GOVERNANCE*`, `SECURITY*`, `README.*.md`, `.github/`, `bench/`, `.git/`).
   - Wire a clear pointer in the parent `SKILL.md` and `skills/core/using-harness/SKILL.md` so the model actually discovers and uses it.
   - Record the repo URL and Keep/Drop decision in `docs/CHERRY_PICK_MATRIX.md`.
4. **Verify & Sync (`exit 0` Gate)**:
   - Run `npm test && node scripts/verify-refs.cjs && harness install && harness doctor`.
   - Commit and push to `origin main` only after all checks exit `0`.

## Done means
- Zero junk files, 0 broken `SKILL.md` links, `npm test` + `harness doctor` exit `0`, and `docs/CHERRY_PICK_MATRIX.md` updated with clickable source URL.
