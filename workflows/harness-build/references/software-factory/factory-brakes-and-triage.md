# Software Factory Vocabulary, Brakes & Raw Issue Triage

> Attribution: Adapted from `mattpocock/skills` (`software-factory`, `triage`, MIT).

## 1. Canonical Software Factory Language

Use one canonical vocabulary when designing or debugging autonomous agent loops:
- **Task**: a reusable unit of factory work (`triage`, `explore`, `implement`, `review`, `ratchet`).
- **Trigger**: event starting a run (tracker transition, git event, orchestrator schedule, or upstream run).
- **Run**: one black-box execution of a Task on a disposable **Runner** (no run-local memory survives; state persists only via git host, ticket tracker, and orchestrator).
- **Services**: `Ticket tracker`, `Ticket source` (feedback/monitors/alerts), `Git host`, `Orchestrator`, `Observability platform`.

## 2. Accelerators vs Brakes (Preventing a Slop Cannon)

> Every trigger is an accelerator. Accelerators without brakes make a slop cannon.

Enforce all three brakes before widening automation:
1. **Automated checks**: deterministic gates (types, lint, `fe-gate`, unit tests) every run must pass (`exit 0`).
2. **Automated review**: a fresh-context cold read of the diff against coding standards and ticket scope (`Hunter != Verifier`).
3. **Human review**: every surfaced issue trains tighter deterministic checks and sharper automated review; throttle triggers (1-at-a-time, bounded retries) before opening full automation.

Every Task definition must answer 5 questions: (1) trigger, (2) inputs/outputs & services touched, (3) downstream trigger, (4) human re-entry point, (5) deduplication guard against duplicate runs/tickets.

## 3. Raw Issue & External PR Triage (Upstream `triage` vs MyKit `/mykit:plan`)

- **Scope boundary**: raw intake triage (`software-factory-supervisor`) applies ONLY to raw external inputs (user bug reports, incoming feature requests, external PRs). Tickets decomposed via `/mykit:plan` + `spec-discovery` (upstream `/to-tickets` concept) are already agent-ready — never re-triage them.
- **Role state machine**: exactly one category (`bug` | `enhancement`) + one state (`needs-triage` | `needs-info` | `ready-for-agent` | `ready-for-human` | `wontfix`).
- **Verify before grilling**:
  1. Search the codebase by domain concept for an existing implementation (if already built -> `wontfix` pointing to exact file; do NOT add to `.out-of-scope/`).
  2. Check `.out-of-scope/` for prior rejected requests.
  3. Reproduce bug reports or checkout external PR diffs + run tests before writing an agent brief.
  4. Record rejected enhancements in `.out-of-scope/` so future agents do not re-propose them.
