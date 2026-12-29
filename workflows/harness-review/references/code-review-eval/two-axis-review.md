# Two-Axis Code Review & Production-Risk Protocol

> Attribution: Adapted from `mattpocock/skills` (`code-review`, MIT) paired with MyKit's Production-Risk lens.

## 1. Why Axes Never Merge

A diff can pass one axis while failing another:
- Clean conventions + wrong behavior → **Standards pass, Spec fail**.
- Exact spec behavior + leaky authz or Fowler smells → **Spec pass, Standards/Risk fail**.

Never merge or rerank findings across axes. Report **Standards**, **Spec**, and **Production-Risk** side by side with a per-axis count and worst issue *within* each axis.

## 2. Step 1 — Pin the Fixed Point Before Spawning Subagents

Verify the comparison range before delegating:
1. Run `git rev-parse <fixed-point>` (`main`, tag, SHA, or `HEAD~N`).
2. Run `git diff <fixed-point>...HEAD` (three-dot merge-base comparison) and `git log <fixed-point>..HEAD --oneline`.
3. Fail fast if the ref is invalid or the diff is empty.
4. Declare explicit review boundaries (**Fair game** vs **Hands off**):
   - **Fair game**: modified hunks, directly affected callers/contracts, new tests, and trust boundaries touched by this diff.
   - **Hands off**: untouched legacy lines/styles elsewhere in the repo unless a direct security/correctness hazard interacts with this change.

## 3. Step 2 — Run Isolated Fresh-Context Subagents in Parallel

### Axis A: `## Standards` (Repo Docs + Fowler 12 Smells Baseline)
- Read repo standards (`CODING_STANDARDS.md`, `CONTRIBUTING.md`, `AGENTS.md`, `docs/LAW.md`, `GLOSSARY.md`).
- **Repo overrides baseline**: documented repo rules win over generic smells.
- **Skip tooling-enforced checks**: leave syntax, formatting, lint, and `.only` checks to deterministic gates.
- Label each Fowler smell as a judgement call (`possible <Smell>`), quoting the hunk:
  1. **Mysterious Name**: unclear symbol name → rename to reveal intent.
  2. **Duplicated Code**: same logic shape in multiple hunks → extract shared helper.
  3. **Feature Envy**: function reaches into external data more than its own → move onto owned data.
  4. **Data Clumps**: identical param groups traveling together → bundle into a Value Object.
  5. **Primitive Obsession**: raw strings/numbers standing in for domain concepts → introduce small domain types.
  6. **Repeated Switches**: identical `if`/`switch` cascade across sites → use lookup map or polymorphism.
  7. **Shotgun Surgery**: one logical change scatters edits across many files → co-locate by change reason.
  8. **Divergent Change**: one module edits for unrelated reasons → split along real seams.
  9. **Speculative Generality**: unused hooks/options/abstractions beyond spec → delete and inline.
  10. **Message Chains**: `a.b().c().d()` structural coupling → hide navigation behind one method.
  11. **Middle Man**: shallow wrapper purely delegating onward → remove indirection; call target directly.
  12. **Refused Bequest**: subclass overrides/ignores parent contract → replace inheritance with composition.

### Axis B: `## Spec` (Issue / WBS / Acceptance Criteria Fidelity)
- Trace originating issue/spec (`docs/WBS.md`, `docs/LAW.md`, ticket, or prompt spec).
- Report only: (a) missing or partial requirements, (b) unrequested scope creep, (c) behavior mismatches, quoting the exact spec line. If no spec exists, report `"no spec available"`.

### Axis C: `## Production-Risk` (Trust Boundaries & Runtime Safety)
- Concurrency races, shared mutable state, authz/BOLA/IDOR checks, input validation at boundaries, N+1 queries, secret/PII leakage.

## 4. Validate Output Deterministically

Run `node "$HOME/.mykit/skills/code-review-eval/scripts/eval-check.mjs" --review-report <report.md>` to confirm `## Standards` and `## Spec` stay unmerged with zero cross-axis winner headings.
