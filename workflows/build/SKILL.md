---
name: build
description: Execute an approved plan or feature one vertical slice at a time using Red-Green-Refactor TDD.
user-invocable: true
disable-model-invocation: true
argument-hint: "<plan path or feature slice>"
---

# `/build` — Slice-by-Slice TDD Implementation

Use when implementing a feature or executing slices from `docs/plans/.../plan.md`.

## Steps
1. **Load the active slice**: Read the target slice from `plan.md` (or confirm scope for a small task) and inspect existing conventions/tests in the touched modules.
2. **Red**: Write a failing test that captures the exact desired behavior of the current slice. Run it and confirm it fails for the right reason.
3. **Green**: Write the minimal, clean production code to make the test pass. Cover the full requirement with minimal diff — avoid speculative abstractions.
4. **Refactor & Verify**: Clean up duplication, keep modules deep with small interfaces, then run the slice's `Verify:` command (tests + typecheck/lint/build) and confirm `exit 0`.
5. **Mark progress**: Tick `- [x]` in `plan.md` before moving to the next slice.

## Done means
- Every implemented slice has fresh `exit 0` test/build output observed in this session.
- Ready for independent `/review` before committing or shipping.
