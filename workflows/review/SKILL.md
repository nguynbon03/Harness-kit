---
name: review
description: Run an independent two-axis audit of the current diff (Spec fidelity + Engineering/Security standards).
user-invocable: true
disable-model-invocation: true
argument-hint: "[base-ref or PR/branch]"
---

# `/review` — Independent Two-Axis Diff Audit

Use after `/build` or `/fix` and before `/ship` (`Hunter != Verifier`).

## Steps
1. **Collect the real diff**: Inspect `git status` and `git diff` (against base branch or staged/unstaged changes) plus the originating spec/plan if one exists.
2. **Axis 1 — Spec & Behavior Fidelity**: Verify every acceptance criterion and edge case is genuinely implemented (no skipped requirements, silent fallbacks, or mocked-out production logic).
3. **Axis 2 — Standards & Security**: Dispatch read-only `code-reviewer` (and `security-auditor` if touching auth, payments, DB locks, webhooks, or user input) to check concurrency, N+1 queries, error paths, authz/IDOR, and secret hygiene.
4. **Prioritize findings**: Report findings ordered by severity (`CRITICAL` / `HIGH` / `MEDIUM` / `NIT`) with exact `file:line` and concrete fix. Skip nitpicking if critical defects exist.

## Done means
- Zero unresolved `CRITICAL` or `HIGH` defects remain, or each finding is explicitly documented for fix before shipping.
