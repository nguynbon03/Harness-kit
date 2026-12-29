# Upstream Skill & Command Name Map (`Harness Kit v5.0`)

Verbatim playbooks under `references/` preserve their original upstream author wording. Whenever an upstream reference mentions an external skill or command name, resolve it directly using this table:

| Upstream Reference Name | Harness Kit Equivalent | Location |
|---|---|---|
| `superpowers:brainstorming` | `/harness:spec` | `workflows/harness-spec/SKILL.md` |
| `superpowers:writing-plans` | `/harness:plan` | `workflows/harness-plan/SKILL.md` |
| `superpowers:subagent-driven-development` | `/harness:build` | `workflows/harness-build/SKILL.md` |
| `superpowers:executing-plans` | `/harness:build` | `workflows/harness-build/SKILL.md` |
| `superpowers:test-driven-development` | `tdd` (core skill) | `skills/core/tdd/SKILL.md` |
| `superpowers:systematic-debugging` | `/harness:fix` + `systematic-debugging` | `workflows/harness-fix/SKILL.md` |
| `superpowers:requesting-code-review` | `/harness:review` | `workflows/harness-review/SKILL.md` |
| `superpowers:receiving-code-review` | `/harness:review` | `workflows/harness-review/SKILL.md` |
| `superpowers:verification-before-completion` | `verification-gate` (core skill) | `skills/core/verification-gate/SKILL.md` |
| `superpowers:using-git-worktrees` | `git-worktree` (core skill) | `skills/core/git-worktree/SKILL.md` |
| `superpowers:finishing-a-development-branch` | `/harness:ship` | `workflows/harness-ship/SKILL.md` |
| `superpowers:writing-skills` | `writing-for-agents` (core skill) | `skills/core/writing-for-agents/SKILL.md` |
| `gstack /office-hours` | `/harness:grill` | `workflows/harness-grill/SKILL.md` |
| `gstack /plan-ceo-review`, `/plan-eng-review` | `/harness:plan` | `workflows/harness-plan/SKILL.md` |
| `gstack /review`, `/ship`, `/retro` | `/harness:review`, `/harness:ship`, `/harness:retro` | `workflows/harness-{review,ship,retro}/SKILL.md` |
| `mattpocock /grill-me`, `/to-spec`, `/to-tickets` | `/harness:grill`, `/harness:spec`, `/harness:plan` | `workflows/harness-{grill,spec,plan}/SKILL.md` |
| `mattpocock /implement`, `/implement-spec` | `/harness:build` | `workflows/harness-build/SKILL.md` |
| `claudekit /ck:scout`, `/ck:code-review`, `/ck:ship` | `researcher`, `/harness:review`, `/harness:ship` | `agents/researcher.md`, `workflows/` |
