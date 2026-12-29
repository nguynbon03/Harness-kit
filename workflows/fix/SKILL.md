---
name: fix
description: 4-phase systematic root-cause debugging backed by Superpowers systematic-debugging (root-cause tracing, defense-in-depth, condition-based waiting, find-polluter.sh) and Matt Pocock diagnosing-bugs.
user-invocable: true
disable-model-invocation: true
argument-hint: "<error, symptom, or flaky test>"
---

# `/fix` — 4-Phase Systematic Root-Cause Debugging

Use for crashes, regressions, wrong behavior, or flaky tests. Never guess-patch.

## Verbatim Playbooks & Scripts
- **4-phase debugging methodology**: [`references/superpowers-debugging/SKILL.md`](references/superpowers-debugging/SKILL.md)
- **Root-cause backward tracing**: [`references/superpowers-debugging/root-cause-tracing.md`](references/superpowers-debugging/root-cause-tracing.md)
- **Defense-in-depth validation**: [`references/superpowers-debugging/defense-in-depth.md`](references/superpowers-debugging/defense-in-depth.md)
- **Flaky async waits**: [`references/superpowers-debugging/condition-based-waiting.md`](references/superpowers-debugging/condition-based-waiting.md)
- **Test pollution bisector**: `scripts/find-polluter.sh`
- **Red-loop bug diagnosis**: [`references/matt-diagnosing-bugs.md`](references/matt-diagnosing-bugs.md)

## Steps
1. **Reproduce (Red loop)**: Build a deterministic failing test or command that fails on the bug now.
2. **Isolate & Hypothesize**: Trace backward from symptom to origin; test 2–3 competing hypotheses grounded in real logs/state. Dispatch `debugger` for deep isolation.
3. **Prove Root Cause**: Identify exact `file:line` and why it fails.
4. **Minimal Fix + Regression Test**: Patch at the root cause, verify red turns green, run full suite (`exit 0`).

## Done means
- Exact `file:line` root cause proven, permanent regression test added, and full relevant suite exits `0`.
