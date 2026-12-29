---
name: tdd
description: Test-driven development with a tight Red-Green-Refactor loop for new features or bugfixes.
---

# TDD — Tight Red-Green-Refactor Loop

Use whenever changing production behavior (features or bugfixes).

## Steps
1. **Red**: Write the smallest failing test describing the desired behavior through the public interface. Run it and observe it fail for the expected reason.
2. **Green**: Write minimal production code to make the test pass. Cover real edge cases without adding speculative abstractions.
3. **Refactor**: Remove duplication and sharpen names while keeping all tests green.
4. **Verify**: Run the full relevant test suite and confirm fresh `exit 0`.

## Deep Playbook References & Verifiers
- [`references/superpowers-tdd.md`](references/superpowers-tdd.md), [`references/writing-good-tests.md`](references/writing-good-tests.md), [`references/matt-tdd.md`](references/matt-tdd.md), [`references/matt-migrate-to-shoehorn.md`](references/matt-migrate-to-shoehorn.md)
- **Runnable Checkers**: `scripts/mutation-probe.mjs`, `scripts/property-checker.mjs` (`references/mykit-tdd/formal-property-verification.md`).

## Done means
- Failing test was observed red before the fix/feature, and the full relevant suite exits `0` after refactoring.
