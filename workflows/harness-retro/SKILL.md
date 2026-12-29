---
name: harness:retro
description: Session retrospective converting agent friction into deterministic rules, checks, or skill upgrades (Matt Pocock retro + gstack retro).
user-invocable: true
disable-model-invocation: true
argument-hint: "[focus area]"
---

# `/harness:retro` — Session Friction to Deterministic Upgrades

Use after finishing a tricky session to permanently improve the agent environment.

## Verbatim Playbooks
- **Environment-over-code retro**: [`references/matt-retro.md`](references/matt-retro.md)
- **Engineering velocity & team retro**: [`references/gstack-retro.md`](references/gstack-retro.md)

## Steps
1. **Extract real friction**: Identify where the agent wasted turns, missed an edge case, or broke a convention.
2. **Route each fix to the right layer**:
   - Slow navigation $\rightarrow$ 1-line pointer in `AGENTS.md` / `GLOSSARY.md`.
   - Machine-catchable mistake $\rightarrow$ linter, typecheck, test, or hook guard.
   - Missed judgment call $\rightarrow$ 1 positive rule in `CORE.md` or relevant skill.
   - Bloated/ignored text $\rightarrow$ prune dead lines.
3. **Present ranked candidates** for human approval; never silently rewrite rules.

## Done means
- Approved upgrades are applied, linted, and verified with `exit 0`.
