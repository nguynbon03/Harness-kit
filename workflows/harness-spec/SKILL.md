---
name: harness:spec
description: Lock a zero-happy-path Specification (Goal, Non-Goals, 4 edge-case flows, binary acceptance criteria) backed by Matt Pocock to-spec and Superpowers brainstorming.
user-invocable: true
argument-hint: "<feature or system>"
---

# `/harness:spec` — Formal Zero-Happy-Path Specification Contract

Use right after `/harness:research` + `/harness:grill` and before `/harness:plan` to lock **WHAT** is built and **WHAT IS NOT**.

## Verbatim Playbooks
- **Spec authoring & issue publishing**: [`references/matt-to-spec.md`](references/matt-to-spec.md)
- **Design exploration & visual companion**: [`references/superpowers-brainstorming/SKILL.md`](references/superpowers-brainstorming/SKILL.md)

## Steps
1. **Lock Goal & Non-Goals**: State exact user outcome, success metric, and explicit Out-of-Scope boundaries.
2. **Map All 4 Flows (Zero Happy-Path)**:
   - **Happy Path**: Primary end-to-end inputs, state transitions, and outputs.
   - **Retry & Idempotency**: Duplicate requests, network retries, partial failures.
   - **Concurrency & State**: Race conditions, DB row locks, ordering guarantees.
   - **Authz & Failure**: IDOR/BOLA, malformed inputs, timeouts, rollback behavior.
3. **Define Binary Acceptance Criteria**: Every requirement binds to an observable test or `exit 0` command.
4. **Save Artifact**: Write `docs/specs/<slug>.md` and sync `docs/GLOSSARY.md`.

## Done means
- `docs/specs/<slug>.md` locks Goal, Non-Goals, all 4 flows, and binary testable criteria before `/harness:plan`.
