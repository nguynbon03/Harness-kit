---
name: harness:build
description: Execute approved plan slices via role-matched specialists with scoped Case Briefs, mandatory bundled script/asset execution, TDD, and Ponytail minimal engineering.
user-invocable: true
argument-hint: "<plan path or feature slice>"
---

# `/harness:build` — Role-Matched Specialist Execution, Script Gates & Slice TDD

Use when implementing a feature or executing slices from `docs/plans/.../plan.md`.

## Verbatim Playbooks
- **Deep-Ref Fan-Out & 15-Specialist Script Matrix**: [`../../skills/core/using-harness/references/deep-fanout-dispatch.md`](../../skills/core/using-harness/references/deep-fanout-dispatch.md)
- **Subagent-driven execution + implementer/reviewer prompts**: [`references/superpowers-sdd/SKILL.md`](references/superpowers-sdd/SKILL.md)
- **Parallel agent wave dispatch (`obra/superpowers`)**: [`references/superpowers-dispatching-parallel-agents.md`](references/superpowers-dispatching-parallel-agents.md) | **Batch plan execution**: [`references/superpowers-executing-plans/SKILL.md`](references/superpowers-executing-plans/SKILL.md)
- **Single-slice TDD & AFK/HITL loops (`mattpocock/skills`, `claude-kit`)**: [`references/matt-implement.md`](references/matt-implement.md) | [`references/matt-implement-spec.md`](references/matt-implement-spec.md) | [`references/matt-wizard/SKILL.md`](references/matt-wizard/SKILL.md) | [`references/matt-software-factory/SKILL.md`](references/matt-software-factory/SKILL.md) | [`references/ck-loop/SKILL.md`](references/ck-loop/SKILL.md)
- **Anti-bloat YAGNI & Factory Supervisor**: `skills/core/ponytail/SKILL.md` | `scripts/factory-maskara-gate.mjs`
- **Safe phased refactoring, dead-code sweep & adversarial loops (`claude-howto`, `centminmod`, `affaan-m/ECC`)**: [`references/refactor/SKILL.md`](references/refactor/SKILL.md) (`scripts/{analyze-complexity,detect-smells}.py`, `templates/refactoring-plan.md`), [`references/refactor/ecc-dead-code-cleaner.md`](references/refactor/ecc-dead-code-cleaner.md), [`references/centminmod-refactor-code.md`](references/centminmod-refactor-code.md), [`references/ecc-build/autonomous-loops/SKILL.md`](references/ecc-build/autonomous-loops/SKILL.md), [`references/ecc-build/gan-style-harness/SKILL.md`](references/ecc-build/gan-style-harness/SKILL.md)
- **Rigorous playbooks, worktree audit & TSV decision trail (`cursor/plugins` `pstack`)**: [`references/pstack/poteto-mode/SKILL.md`](references/pstack/poteto-mode/SKILL.md) (22 playbooks incl. `hillclimb.md`, `runtime-forensics.md`, `trace-forensics.md`, `visual-parity.md`, `pause-safely.md`, `session-pickup.md`, `scripts/worktree-audit.sh`) | [`references/pstack/show-me-your-work/SKILL.md`](references/pstack/show-me-your-work/SKILL.md) (`scripts/log.sh`, `references/decision-log-template.tsv`)

## Steps
1. **Execute by Dependency Wave (Parallel When Disjoint, Sequential When Coupled)**:
   - **Wave 0 (Sequential)**: Lock shared contracts, types, DB schema, or core configs first (1 owner) so parallel workers never collide.
   - **Wave 1..N (Parallel Disjoint Fan-Out — 2–4 specialists/wave)**: When `>= 2` slices have strictly disjoint owned files & zero shared state, dispatch them **in the same turn** using isolated workspaces (AGY `invoke_subagent` `Workspace: "share"`/`"branch"`, Claude `Agent(..., isolation: "worktree")`, Orca `worker-start --worktree new-child` via parallel shell batch). Never parallelize `<= 2`-file fixes or edits touching the same file (avoids 7–15x token tax & merge conflicts).
2. **Execute Bundled Scripts, Gates & Sample Assets**: Each specialist carries ONLY its distilled **Case Brief** + disjoint owned files, runs applicable domain verifiers (`payment-check.mjs`, `db-gate.mjs`, `devops-gate.mjs`, `security-gate.mjs`, `ui-ux-pro-max/scripts/search.py`, `unslop/scripts/snapshot.mjs`, etc.), and returns real `exit 0` stdout.
3. **Red -> Green (Ponytail) -> Merge & Full Verify**: Write failing tests covering Happy Path + 4 edge flows, implement minimal clean code, merge isolated wave branches cleanly in Coordinator, run the full test suite (`exit 0`), and tick `- [x]` in `plan.md`.
4. **Parallel Independent Audit (`Hunter != Verifier`)**: Fan out read-only `/harness:review` (`code-reviewer` + `security-auditor` + `ui-qa` when UI) simultaneously with `Workspace: "inherit"`.

## Done means
- Every completed slice was executed by its right specialist with real bundled-script output and fresh `exit 0` verification observed in this session.
