---
name: retro
description: Analyze friction from the finished session and propose targeted upgrades to rules, checks, or skills.
user-invocable: true
disable-model-invocation: true
argument-hint: "[focus area]"
---

# `/retro` — Session Friction to Deterministic Upgrades

Use at the end of a tricky session to improve the agent environment rather than patching one-off code.

## Steps
1. **Extract real friction**: Review where the agent wasted turns, misunderstood requirements, missed a bug, or broke a convention.
2. **Route each friction to the right layer**:
   - Took too long finding files/facts $\rightarrow$ add a 1-line navigation pointer to `AGENTS.md` / `GLOSSARY.md`.
   - Made a mistake a machine can catch $\rightarrow$ add a linter rule, type check, test, or hook check.
   - Missed a judgment call $\rightarrow$ add one crisp positive rule to `CODING_STANDARDS.md` or the relevant skill.
   - Existing instruction file bloated or ignored $\rightarrow$ prune dead lines.
3. **Present ranked candidates**: List top 1–5 concrete, small upgrades ordered by severity. Never auto-edit rules without human approval.

## Done means
- Approved upgrades are applied cleanly and verified (lint/test `exit 0`); rejected candidates are dropped without clutter.
