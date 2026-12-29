---
name: harness:plan
description: Produce an architecture Plan & tracer-bullet slices with gstack CEO/Eng pressure-testing, Superpowers writing-plans, Matt Pocock to-tickets, and active-plan tracking.
user-invocable: true
disable-model-invocation: true
argument-hint: "<feature or architecture goal>"
---

# `/harness:plan` — CEO/Eng Pressure-Tested Architecture & Tracer-Bullet Slices

Use before any change touching `>= 3` files, new subsystems, or risky refactors.

## Verbatim Playbooks & Scripts
- **CEO scope challenge**: [`references/gstack-plan-ceo-review.md`](references/gstack-plan-ceo-review.md)
- **Engineering rigor & failure modes**: [`references/gstack-plan-eng-review.md`](references/gstack-plan-eng-review.md)
- **Step-by-step plan authoring**: [`references/superpowers-writing-plans.md`](references/superpowers-writing-plans.md)
- **Vertical tracer-bullet tickets**: [`references/matt-to-tickets.md`](references/matt-to-tickets.md)
- **Active plan tracker**: `node scripts/set-active-plan.cjs <plan-dir>` (ported from ClaudeKit)

## Steps
1. **Inspect real seams**: Read touched files, schemas, and tests (use `graphify` / `researcher` on large repos).
2. **Pressure-test (CEO + Eng)**: Challenge scope, 4 edge-case flows, rollback path, and test strategy.
3. **Slice into vertical tracer bullets**: Each slice owns disjoint files, delivers verifiable behavior, and specifies one exact `Verify:` command (`exit 0`).
4. **Write & approve**: Save to `docs/plans/YYMMDD-HHMM-<slug>/plan.md` and get human sign-off before `/harness:build`.

## Done means
- `plan.md` exists on disk with Goal, Non-Goals, Edge Cases, vertical slices, and per-slice `Verify:` commands.
