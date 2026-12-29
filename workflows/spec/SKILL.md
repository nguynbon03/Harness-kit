---
name: spec
description: Lock a formal 1-page Specification with Goal, Non-Goals, 4 edge-case flows, and testable Acceptance Criteria before planning or coding.
user-invocable: true
disable-model-invocation: true
argument-hint: "<feature or system>"
---

# `/spec` — Formal Specification Contract (Zero Happy-Path)

Use right after `/research` + `/grill` and before `/plan` to lock **WHAT** is built and **WHAT IS NOT**.

## Steps
1. **Lock Goal & Non-Goals**: State the exact user outcome, success metric, and explicit Out-of-Scope boundaries.
2. **Map All 4 Flows (No Happy-Path Only)**:
   - **Happy Path**: Primary end-to-end flow and exact inputs/outputs.
   - **Retry & Idempotency**: Duplicate requests, network retries, partial failures.
   - **Concurrency & State**: Race conditions, row locks, ordering guarantees.
   - **Authz & Failure**: Unauthorized access (IDOR/BOLA), malformed payloads, timeouts, rollback behavior.
3. **Define Binary Acceptance Criteria**: Every requirement must map to a verifiable test or `exit 0` command.
4. **Save Spec Artifact**: Write to `docs/specs/<slug>.md` and update `docs/GLOSSARY.md` for new domain terms.

## Done means
- `docs/specs/<slug>.md` covers Goal, Non-Goals, all 4 flows, and binary testable acceptance criteria, reviewed and approved before `/plan`.
