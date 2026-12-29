---
name: systematic-debugging
description: Four-phase root-cause debugging for crashes, regressions, and flaky tests before writing any patch.
---

# Systematic Debugging

Use whenever diagnosing unexpected failures, crashes, or flaky tests.

## Steps
1. **Reproduce**: Establish a deterministic failing command or test (a *red* loop).
2. **Trace**: Follow data and control flow backward from the failure point to the origin. Inspect real logs, inputs, and state rather than guessing.
3. **Hypothesize**: Form 2–3 falsifiable hypotheses and run targeted checks to eliminate all but the proven root cause (`file:line`).
4. **Fix & Lock**: Patch the root cause minimally, confirm the reproduction turns green, and keep the regression test.

## Deep Playbook References
- [`references/SKILL.md`](references/SKILL.md), [`references/root-cause-tracing.md`](references/root-cause-tracing.md), [`references/defense-in-depth.md`](references/defense-in-depth.md), [`references/condition-based-waiting.md`](references/condition-based-waiting.md), `references/find-polluter.sh`

## Done means
- Root cause is proven at exact `file:line`, regression test fails without the fix and passes with it (`exit 0`).
