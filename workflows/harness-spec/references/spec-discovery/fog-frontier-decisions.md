# Fog-of-War, Ready-Frontier DAG & Expand–Contract Playbook

> Attribution: Adapted from `mattpocock/skills` (`wayfinder`, `to-tickets`, `implement-spec`, MIT).

## 1. Fog of War vs Sharp Decision Tickets

- **Fog test**: ticket only when you can state the question/contract sharply right now (`Decisions So Far`). Anything too blurry sits in `Not Yet Specified` until frontier progress clears it — never pre-slice fog into guesswork tickets.
- **`Out of Scope` never graduates**: explicitly exclude non-goals from future expansion.

## 2. Tracer-Bullet Vertical Slices vs Expand–Contract

- **Default — Vertical slices**: each deliverable cuts a complete thin path through schema, API, UI, and tests, sized to fit one fresh session.
- **Exception — Wide refactors (`Expand–Contract`)**: when renaming a shared column/symbol touches dozens of call sites, avoid broken-tree vertical slices:
  1. **Expand**: add the new shape alongside the old so CI stays green.
  2. **Migrate in blast-radius batches**: port callers package by package, keeping old form alive.
  3. **Contract**: delete the old shape once zero callers remain.

## 3. Ready-Frontier Orchestration

Work tickets as a dependency DAG (`Blocked by` edges), never an arbitrary flat checklist:
- Dispatch one **fresh-context implementer subagent per ready unblocked ticket** in its own isolated `git worktree`, converging onto a shared integration branch.
- Pass **context pointers** (`docs/WBS.md`, `docs/GLOSSARY.md`, research notes, commit SHAs) instead of pasting multi-hundred-line transcripts.
- Close the integration branch with parallel **Two-Axis Review** (`Standards` || `Spec`) + Production-Risk checks via `code-reviewer`.
