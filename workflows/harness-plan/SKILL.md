---
name: harness:plan
description: Produce CEO/Eng pressure-tested architecture plans, deep-reference Scout Case Briefs, role-matched specialist slices, and per-slice Verify commands before coding.
user-invocable: true
argument-hint: "<feature or architecture goal>"
---

# `/harness:plan` — Pressure-Tested Architecture, Scout Case Briefs & Specialist Slices

Use before any change touching `>= 3` files, new subsystems, or risky refactors.

## Verbatim Playbooks & Scripts
- **Deep-Ref Fan-Out & 14-Specialist Script Matrix**: [`../../skills/core/using-harness/references/deep-fanout-dispatch.md`](../../skills/core/using-harness/references/deep-fanout-dispatch.md)
- **CEO scope challenge**: [`references/gstack-plan-ceo-review.md`](references/gstack-plan-ceo-review.md)
- **Engineering rigor & failure modes**: [`references/gstack-plan-eng-review.md`](references/gstack-plan-eng-review.md)
- **Step-by-step plan authoring**: [`references/superpowers-writing-plans.md`](references/superpowers-writing-plans.md)
- **Vertical tracer-bullet tickets & triage**: [`references/matt-to-tickets.md`](references/matt-to-tickets.md) | [`references/matt-triage/SKILL.md`](references/matt-triage/SKILL.md)
- **Type-first design, parallel competing arena & auditable custom playbooks (`cursor/plugins` `pstack`)**: [`references/pstack/architect/SKILL.md`](references/pstack/architect/SKILL.md) | [`references/pstack/arena/SKILL.md`](references/pstack/arena/SKILL.md) | [`references/pstack/figure-it-out/SKILL.md`](references/pstack/figure-it-out/SKILL.md) | [`references/pstack/swarm/SKILL.md`](references/pstack/swarm/SKILL.md)
- **Active plan tracker (repo/worktree-scoped)**: `node workflows/harness-plan/scripts/set-active-plan.cjs <plan-path>` (query via `--get [cwd]`)

## Steps
1. **Parallel Scout Fan-Out**: Dispatch read-only `researcher` scouts across real codebase seams (`graphify`/`serena`), nested domain `references/` + `scripts/` + `assets/`, live benchmark gaps, and `harness vault search` -> distill compact **Case Briefs** per workstream.
2. **Pressure-test (CEO + Eng + 5 Angles)**: Challenge scope, 4 edge-case flows, rollback path, and test strategy; render Dark-Mode Mermaid architecture diagram (`architecture-diagrams`).
3. **Slice into Parallel Dependency Waves (`Wave 0 -> Wave 1..N -> Audit`)**: Group vertical tracer bullets into explicit Waves:
   - **Wave 0 (Sequential)**: Shared contracts/types/schema/migrations (1 owner).
   - **Wave 1..N (Parallel, max 2–4 slices/wave)**: Strictly disjoint owned files + isolated workspace mode (`share`/`branch`/`worktree`) + **Owner Specialist** (1 of 14 agents) + **Scoped Case Brief** + exact **bundled scripts/assets** + **`Verify:`** command (`exit 0`).
   - Keep `<= 2`-file or tightly coupled changes single-agent (avoid 7–15x multi-agent token overhead).
4. **Write & Track**: Save to `docs/plans/YYMMDD-HHMM-<slug>/plan.md` and record via `set-active-plan.cjs` before `/harness:build`.

## Done means
- `plan.md` exists on disk with Goal, Non-Goals, Mermaid diagram, Edge Cases, role-matched slices with Case Briefs + runnable scripts, and per-slice `Verify:` commands.
