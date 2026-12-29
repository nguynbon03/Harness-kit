---
name: harness:build
description: Execute approved plan slices via role-matched specialists with scoped Case Briefs, mandatory bundled script/asset execution, TDD, and Ponytail minimal engineering.
user-invocable: true
argument-hint: "<plan path or feature slice>"
---

# `/harness:build` — Role-Matched Specialist Execution, Script Gates & Slice TDD

Use when implementing a feature or executing slices from `docs/plans/.../plan.md`.

## Verbatim Playbooks
- **Deep-Ref Fan-Out & 14-Specialist Script Matrix**: [`../../skills/core/using-harness/references/deep-fanout-dispatch.md`](../../skills/core/using-harness/references/deep-fanout-dispatch.md)
- **Subagent-driven execution + implementer/reviewer prompts**: [`references/superpowers-sdd/SKILL.md`](references/superpowers-sdd/SKILL.md)
- **Single-slice TDD implementation**: [`references/matt-implement.md`](references/matt-implement.md)
- **Multi-ticket task-graph execution**: [`references/matt-implement-spec.md`](references/matt-implement-spec.md)
- **Anti-bloat YAGNI discipline**: `skills/core/ponytail/SKILL.md`
- **Safe phased refactoring & code-smell catalog (`luongnv89/claude-howto`)**: [`references/refactor/SKILL.md`](references/refactor/SKILL.md), [`references/refactor/code-smells.md`](references/refactor/code-smells.md), [`references/refactor/refactoring-catalog.md`](references/refactor/refactoring-catalog.md)

## Steps
1. **Dispatch Exact Specialist with Scoped Context**: Hand each slice to its matching specialist (1 of 14 agents) carrying ONLY its distilled **Case Brief**, disjoint owned files, and exact nested reference paths — never dump 200+ raw references into one context.
2. **Execute Bundled Scripts, Gates & Sample Assets**: Run applicable domain verifiers/helpers (`payment-check.mjs`, `db-gate.mjs`, `devops-gate.mjs`, `security-gate.mjs`, `ui-ux-pro-max/scripts/search.py`, `unslop/scripts/snapshot.mjs`, etc.) and capture real stdout/`exit 0` rather than summarizing docs.
3. **Red -> Green (Ponytail) -> Refactor**: Write failing tests covering Happy Path + 4 edge flows, implement the smallest complete clean code without speculative bloat, refactor cleanly, run the slice's `Verify:` command (`exit 0`), and tick `- [x]` in `plan.md`.
4. **Independent Handoff**: Pass finished diffs to read-only `/harness:review` (`Hunter != Verifier`).

## Done means
- Every completed slice was executed by its right specialist with real bundled-script output and fresh `exit 0` verification observed in this session.
