---
name: using-harness
description: Always-on bootstrap protocol that auto-activates the right Harness Kit workflow, specialist, and power-tools even when the user speaks naturally without slash commands.
---

# Using Harness Kit (Auto-Trigger Bootstrap)

Apply this routing discipline at the start of every task — whether the user types a `/command` or describes an idea in plain prose.

## Intent-to-Pipeline Auto-Routing
- **New idea, product, or `>= 3` file feature** ("tôi có ý tưởng...", "build X", "thiết kế Y") $\rightarrow$ Run the house-building pipeline in order: `web-research-cited` (search + URLs) $\rightarrow$ `grill` / `spec` (4 flows, no happy-path) $\rightarrow$ `plan` $\rightarrow$ `tdd` + `ponytail` build $\rightarrow$ multi-layer review (`code-reviewer` + `security-auditor` + `ui-qa`) $\rightarrow$ `verification-gate`.
- **Bug, crash, or flaky test** $\rightarrow$ `systematic-debugging` (red reproduction first, root cause at `file:line`, minimal fix + regression test).
- **Comparing tools, repos, or market options** $\rightarrow$ `web-research-cited` (mandatory live search across GitHub, official docs, HN, Reddit + full clickable URLs).
- **Large codebase navigation or token bloat** $\rightarrow$ `power-tools` (`graphify`, `context-mode`, `rtk`, `cognee`).
- **Simple 1–2 file edit or direct question** $\rightarrow$ Execute directly and verify `exit 0`.

## Guardrail Against Rationalization
- Never skip directly to coding on a vague multi-file request; lock Spec + 4 edge-case flows first.
- Never claim done without fresh `exit 0` command evidence after the last edit.
- Announce briefly which stage/skill is active so the user always sees how the kit is working.
