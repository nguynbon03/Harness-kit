---
name: plan
description: Produce a sharp Spec + phased tracer-bullet Plan with CEO/Eng pressure-testing and executable verification gates.
user-invocable: true
disable-model-invocation: true
argument-hint: "<feature or architecture goal>"
---

# `/plan` — Spec-First Architecture & Tracer-Bullet Slices

Use before any change touching `>= 3` files, new subsystems, or risky refactors.

## Steps
1. **Pressure-test scope (CEO + Eng lens)**: Confirm the real user outcome, explicit **Non-Goals**, and all 4 edge-case flows where relevant (happy path, retry/idempotency, concurrency/locks, authz/failure).
2. **Inspect real seams**: Read the actual files, schemas, and tests that will be touched. Dispatch `planner` or `researcher` if the blast radius spans multiple modules.
3. **Slice into vertical tracer bullets**: Break the work into small, ordered slices where every slice delivers a verifiable end-to-end behavior, names the files it owns, and specifies one exact `Verify:` command (`exit 0`).
4. **Write the plan artifact**: Save to `docs/plans/YYMMDD-HHMM-<slug>/plan.md` (concise, scannable, with checkboxes `- [ ]` and rollback notes).

## Done means
- `plan.md` exists on disk with Goal, Non-Goals, Edge Cases, ordered vertical slices, and an executable `Verify:` command for every slice.
- Human approves the plan before production edits begin.
