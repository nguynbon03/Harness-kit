---
name: git-worktree
description: Clean Git branch hygiene, isolated worktrees for parallel tasks, and safe commit/merge workflows.
---

# Git & Worktree Hygiene

Use when isolating parallel work, preparing clean commits, or finishing a feature branch.

## Steps
1. **Isolate risky or parallel work**: Create a dedicated branch or `git worktree add ../<branch> -b <branch>` so parallel edits never collide.
2. **Keep commits atomic**: Group logical changes cleanly; check `git status` and `git diff --staged` before committing so no secrets or scratch artifacts slip in.
3. **Verify before merge**: Run full tests on the final commit (`exit 0`). Never force-push shared branches (`main`/`master`) without explicit human confirmation.

## Deep Playbook References
- [`references/superpowers-worktrees.md`](references/superpowers-worktrees.md)
- **Worktree prune audit (`cursor/plugins` `pstack`)**: `workflows/harness-build/references/pstack/poteto-mode/scripts/worktree-audit.sh` + `worktree-cleanup.md`

## Done means
- Working tree is clean, commits are atomic, and target branch checks pass with `exit 0`.
