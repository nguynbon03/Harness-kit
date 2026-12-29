---
name: harness:ship
description: Verified release & PR readiness combining gstack ship + Builder Ethos, Superpowers finishing-a-development-branch, and Matt Pocock PR evidence format.
user-invocable: true
disable-model-invocation: true
argument-hint: "[target branch or release note]"
---

# `/harness:ship` — Verified Release & PR Readiness

Use when a branch or feature is ready to merge, publish, or deploy.

## Verbatim Playbooks
- **Release & ship discipline**: [`references/gstack-ship.md`](references/gstack-ship.md)
- **Builder Ethos (complete coverage, minimal code)**: [`references/gstack-ethos.md`](references/gstack-ethos.md)
- **Finishing a branch cleanly**: [`references/superpowers-finishing-branch.md`](references/superpowers-finishing-branch.md)
- **PR visual, 6-phase ThinkRail ship & yeet (`mattpocock`, `JetBrains/thinkrail`, `openai/skills`)**: [`references/matt-pr.md`](references/matt-pr.md) | [`references/thinkrail-shipping-a-pr/SKILL.md`](references/thinkrail-shipping-a-pr/SKILL.md) | [`references/yeet/SKILL.md`](references/yeet/SKILL.md) | `scripts/ship-check.mjs`

## Steps
1. **Audit git state**: Inspect `git status` and `git diff --stat`; confirm zero debug logs, temp files, or secrets.
2. **Fresh full verification**: Run full test, lint, typecheck, build, and `harness doctor` (if applicable) — observe fresh `exit 0`.
3. **Sync docs & changelog**: Update `README.md` / `CHANGELOG.md` / plan checkboxes.
4. **Release summary**: Include exact verification proof (`exit 0`), merge-danger call (one-way vs two-way door), and rollback plan. Push/PR only on user confirmation.

## Done means
- Clean tree, fresh `exit 0` proof, synced docs, and verified push/PR if requested.
