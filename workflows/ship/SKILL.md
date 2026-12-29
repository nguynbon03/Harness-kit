---
name: ship
description: Run final pre-release checks, update docs/changelog, verify clean git state, and prepare a PR or release.
user-invocable: true
disable-model-invocation: true
argument-hint: "[target branch or release note]"
---

# `/ship` — Verified Release & PR Readiness

Use when a branch or feature is ready to merge, release, or deploy.

## Steps
1. **Sync & Diff Audit**: Check `git status`, `git diff --stat`, and ensure no unintended files, debug logs, or secrets are staged.
2. **Fresh Full Verification**: Run the project's full verification commands (tests, typecheck, linter, build) and observe fresh `exit 0` output.
3. **Docs & Changelog Sync**: Update `README.md`, `CHANGELOG.md`, or plan status if public behavior or CLI commands changed.
4. **PR / Release Summary**: Produce a concise summary with: what changed, before/after verification proof (exact commands + `exit 0`), and merge-risk call (one-way vs two-way door + rollback plan). Push or open a PR only when the user explicitly confirms.

## Done means
- Clean working tree, fresh `exit 0` verification proof, synced docs, and a crisp release/PR summary ready for human sign-off.
