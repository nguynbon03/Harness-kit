---
name: harness:fix
description: Use when diagnosing a bug, crash, error, or flaky test (lỗi, crash, hỏng, không chạy) — 4-phase systematic root-cause debugging before writing any patch.
user-invocable: true
argument-hint: "<error, symptom, or flaky test>"
---

# `/harness:fix` — 4-Phase Systematic Root-Cause Debugging

Use for crashes, regressions, wrong behavior, or flaky tests. Never guess-patch.

## Verbatim Playbooks & Scripts (Single Source of Truth)
- **4-phase debugging methodology**: [`../../skills/core/systematic-debugging/references/SKILL.md`](../../skills/core/systematic-debugging/references/SKILL.md)
- **Root-cause backward tracing**: [`../../skills/core/systematic-debugging/references/root-cause-tracing.md`](../../skills/core/systematic-debugging/references/root-cause-tracing.md)
- **Defense-in-depth validation**: [`../../skills/core/systematic-debugging/references/defense-in-depth.md`](../../skills/core/systematic-debugging/references/defense-in-depth.md)
- **Flaky async waits**: [`../../skills/core/systematic-debugging/references/condition-based-waiting.md`](../../skills/core/systematic-debugging/references/condition-based-waiting.md)
- **Test pollution bisector & HITL repro loop**: `scripts/find-polluter.sh` | `scripts/hitl-loop.template.sh`
- **Red-loop bug diagnosis & surgical build-error recovery (`mattpocock`, `affaan-m/ECC`)**: [`references/matt-diagnosing-bugs.md`](references/matt-diagnosing-bugs.md) | [`references/ecc-build-error-resolver.md`](references/ecc-build-error-resolver.md) | [`references/ecc-fix/agent-introspection-debugging/SKILL.md`](references/ecc-fix/agent-introspection-debugging/SKILL.md)

## Steps
1. **Reproduce (Red loop)**: Build a deterministic failing test or command that fails on the bug now.
2. **Isolate & Hypothesize**: Trace backward from symptom to origin; test 2–3 competing hypotheses grounded in real logs/state. Dispatch `debugger` for deep isolation.
3. **Prove Root Cause**: Identify exact `file:line` and why it fails.
4. **Minimal Fix + Regression Test**: Patch at the root cause, verify red turns green, run full suite (`exit 0`).

## Done means
- Exact `file:line` root cause proven, permanent regression test added, and full relevant suite exits `0`.
