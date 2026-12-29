---
name: harness:build
description: Execute an approved plan slice-by-slice via Superpowers Subagent-Driven Development, Matt Pocock implement/implement-spec, TDD, and Ponytail minimal engineering.
user-invocable: true
disable-model-invocation: true
argument-hint: "<plan path or feature slice>"
---

# `/harness:build` — Slice-by-Slice TDD & Subagent-Driven Execution

Use when implementing a feature or executing slices from `docs/plans/.../plan.md`.

## Verbatim Playbooks
- **Subagent-driven execution + implementer/reviewer prompts**: [`references/superpowers-sdd/SKILL.md`](references/superpowers-sdd/SKILL.md)
- **Single-slice TDD implementation**: [`references/matt-implement.md`](references/matt-implement.md)
- **Multi-ticket task-graph execution**: [`references/matt-implement-spec.md`](references/matt-implement-spec.md)
- **Anti-bloat YAGNI discipline**: `skills/core/ponytail/SKILL.md`
- **Safe phased refactoring & code-smell catalog (`luongnv89/claude-howto`)**: [`references/refactor/SKILL.md`](references/refactor/SKILL.md), [`references/refactor/code-smells.md`](references/refactor/code-smells.md), [`references/refactor/refactoring-catalog.md`](references/refactor/refactoring-catalog.md)

## Steps
1. **Load active slice**: Read owned files, callers, and existing tests.
2. **Red**: Write a failing test capturing the exact behavior (and edge cases) of the slice; observe it fail.
3. **Green (Ponytail minimal complete)**: Write the smallest clean code that covers 100% of the slice's requirements and edge cases without speculative abstractions.
4. **Refactor & Verify**: Clean duplication, run the slice's `Verify:` command (`exit 0`), tick `- [x]` in `plan.md`, then proceed to `/harness:review`.

## Done means
- Every completed slice has fresh `exit 0` verification output observed in this session.
