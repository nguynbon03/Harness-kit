# Deep Modules, Seams & Design-It-Twice Playbook

> Attribution: Adapted from `mattpocock/skills` (`codebase-design`, `improve-codebase-architecture`, MIT), John Ousterhout, and Michael Feathers.

## 1. Shared Architectural Vocabulary

Use these canonical terms consistently instead of drifting between "service", "component", "boundary", or "API":
- **Module**: any cohesive slice with an interface and implementation (function, class, package, or vertical slice).
- **Interface**: everything a caller must learn — signature, invariants, ordering constraints, error modes, and perf limits.
- **Depth**: leverage at the interface — capability exercised per unit of interface learned. Avoid line-ratio depth metrics (they reward padding).
- **Seam** (Michael Feathers): the location where an interface sits so behavior can swap without editing callers.
- **Adapter**: a concrete fulfillment of an interface at a seam (live implementation or in-memory test double).
- **Leverage** & **Locality**: callers get leverage (learn one interface, reuse across N call sites); maintainers get locality (bugs and changes concentrate in one place).

## 2. The Deletion Test & Shallow Pass-Through Traps

- **Deletion test**: imagine deleting a module or wrapper. If complexity vanishes, it was shallow pass-through waste; if complexity explodes across callers, it earned its keep.
- **Never fragment just for LOC**: extract only along seams with `>= 2` adapters or distinct domain concepts.

## 3. Seam Discipline & 4 Dependency Categories

1. **In-process** (pure compute / in-memory): merge shallow chains and test directly at the deep interface. No port needed.
2. **Local-substitutable** (SQLite/PGLite, memfs): test against the local stand-in; keep the seam internal.
3. **Remote but owned** (microservices/internal APIs): inject a Port at the seam; pair production transport + in-memory test adapter.
4. **True external** (Stripe, Twilio, cloud APIs): inject Port + fake/mock adapter at the seam.
- **Rule of Two**: **1 adapter = hypothetical seam** (speculative indirection); **2 adapters = real seam** (prod + test fake counts as 2).

## 4. Replace, Don't Layer Tests

- Test the **public interface seam**, never private internals.
- When deepening shallow modules, delete obsolete shallow unit tests once interface-level tests cover the behavior, and include commit trailer `Replaces-Tests: <old-test-path> -> <new-test-path>` so `floor-guard.mjs` validates the migration cleanly.

## 5. Design It Twice (3+ Parallel Interface Candidates)

For high-stakes modules, spawn 3+ parallel fresh-context subagents before locking one design:
- **Candidate A**: Minimal interface (`1–3` entry points, max leverage).
- **Candidate B**: Extensible interface for future plugins/modes.
- **Candidate C**: Ergonomic default for the 80% caller (+ optional Port/Adapter view).
Compare strictly on **Depth**, **Locality**, and **Seam Placement**, then pick one or synthesize a clean hybrid.
