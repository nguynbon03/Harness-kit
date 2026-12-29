---
name: fix
description: Diagnose a bug or regression through 4-phase root-cause analysis and a failing reproduction test before patching.
user-invocable: true
disable-model-invocation: true
argument-hint: "<error message, symptom, or issue>"
---

# `/fix` — 4-Phase Systematic Root-Cause Debugging

Use for crashes, wrong behavior, flaky tests, or production regressions.

## Steps
1. **Reproduce (Red loop)**: Build the tightest reliable reproduction (failing unit/integration test or exact CLI command) that fails on the bug right now.
2. **Isolate & Hypothesize**: Trace the real execution path from symptom to origin. Form 2–3 competing hypotheses grounded in observed logs/code rather than guessing. Dispatch `debugger` if deep log/codebase isolation helps.
3. **Verify Root Cause**: Confirm the single true root cause with direct evidence (file:line + runtime state).
4. **Minimal Fix + Regression Test**: Apply the smallest clean fix at the root cause (not a symptom band-aid), verify the reproduction test turns green, and run the broader test suite (`exit 0`).

## Done means
- Root cause is stated with exact `file:line` evidence.
- A permanent regression test covers the bug and the full relevant test suite passes with `exit 0`.
