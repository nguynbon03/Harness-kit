# Ponytail v2 + RTK — 7-Rung Simplicity Ladder, `@Lstart-end` Surgical Navigation & Token Shield

> Cherry-picked from `ponytail` 5.3 + `rtk-ai/rtk`.

## 1. The 7-Rung Simplicity Ladder (Prefer Lower Rungs)

1. **Delete / Reuse**: Remove dead code or reuse an existing helper before adding anything new.
2. **Inline Parameter / Config**: Adjust an argument or table entry instead of adding branching logic.
3. **Table / Map Lookup**: Replace repetitive `if/elif/switch` chains with a declarative mapping.
4. **Small Local Helper (`<30 LOC`)**: Extract a single-purpose function when two blocks share exact structure.
5. **Cohesive Module Split (`<350 LOC`)**: Split large files (>450 LOC) cleanly along responsibility seams (e.g., `memory-engine.cjs` vs `legacy-importer.cjs`).
6. **Port / Adapter Interface**: Introduce an explicit abstraction only when swapping external I/O or test doubles.
7. **New Subsystem / Service**: Last resort, requires Multi-Senior Debate + explicit `SPEC.md`.

## 2. Surgical Read & Edit Discipline (`Anti-340s-Timeout`)

- Locate first via `rg -n` / `serena find_symbol` / `graphify query_graph` before reading files `>300 LOC`.
- Read strictly the needed `@Lstart-end` span (`<=180 lines`), never dump whole large files or raw logs into context.
- Filter noisy shell logs (`git`, tests, builds) cleanly (`rtk` / bounded `tail` / `grep`) while keeping error lines exact.
- Run deterministic checks after edits: `node skills/debug-root-cause/scripts/debug-gate.mjs <dir>` & `node skills/backend-clean-arch/scripts/clean-arch-gate.cjs <dir>`.
