---
name: harness:spec
description: Lock a 5-angle, zero-happy-path Specification (Goal, Non-Goals, benchmark feature parity, 4 edge-case flows, binary acceptance criteria) via to-spec and brainstorming.
user-invocable: true
argument-hint: "<feature or system>"
---

# `/harness:spec` — Formal 5-Angle Zero-Happy-Path Specification Contract

Use right after `/harness:research` + `/harness:grill` and before `/harness:plan` to lock **WHAT** is built and **WHAT IS NOT**.

## Verbatim Playbooks
- **Spec authoring & issue publishing**: [`references/matt-to-spec.md`](references/matt-to-spec.md) | **Spike / Prototype validation**: [`references/matt-prototype/SKILL.md`](references/matt-prototype/SKILL.md)
- **Design exploration & visual companion**: [`references/superpowers-brainstorming/SKILL.md`](references/superpowers-brainstorming/SKILL.md)
- **Architectural constraints, living spec-graph & brownfield extraction (`JetBrains/thinkrail`, `openai/skills`, `affaan-m/ECC`)**: [`references/thinkrail/README.md`](references/thinkrail/README.md) | [`references/thinkrail/architecture.md`](references/thinkrail/architecture.md) | [`references/thinkrail/workflow-skills/SPEC.md`](references/thinkrail/workflow-skills/SPEC.md) | [`references/thinkrail/spec-graph/SKILL.md`](references/thinkrail/spec-graph/SKILL.md) | [`references/define-goal/SKILL.md`](references/define-goal/SKILL.md) | [`references/ecc-spec-miner.md`](references/ecc-spec-miner.md)

## Steps
1. **Lock Goal, Non-Goals & 5-Angle Parity**: State exact user outcome, success metric, 5-angle MVP vs Deferred feature table (UX, Business, Ops/Admin, Tech, Security) informed by live benchmark sites, and explicit Out-of-Scope boundaries.
2. **Map All 4 Flows (Zero Happy-Path)**:
   - **Happy Path**: Primary end-to-end inputs, state transitions, and outputs.
   - **Retry & Idempotency**: Duplicate requests, network retries, partial failures.
   - **Concurrency & State**: Race conditions, DB row locks, ordering guarantees.
   - **Authz & Failure**: IDOR/BOLA, malformed inputs, timeouts, rollback behavior.
3. **Define Binary Acceptance Criteria**: Every requirement binds to an observable test or `exit 0` command.
4. **Save Artifact**: Write `docs/specs/<slug>.md` and sync `docs/GLOSSARY.md`.

## Done means
- `docs/specs/<slug>.md` locks Goal, Non-Goals, 5-angle benchmark parity, all 4 flows, and binary testable criteria before `/harness:plan`.
