---
name: db-polars-analytics
description: High-speed multi-threaded Polars DataFrames, lazy execution, and ETL transformations. Use when processing large datasets instead of slow pandas loops. Not for CSS/HTML.
layer: skill
kit: db-analytics-kit
trigger_keywords: polars, dataframe, etl, analytics, parquet, thống kê số liệu
user-invocable: false
---

# `db-polars-analytics`

> Department: `db-analytics-kit` | Owner: `database-optimizer` | Verifier: `code-reviewer` (`Hunter != Verifier`).

## Inputs
- Target ETL script/module directory, input dataset formats (Parquet/CSV/NDJSON), and memory/latency targets.
- Active task contract from `_ai/tasks/TASK-XX/spec.md` and session context in `_ai/HANDOFF.md` when present.

## References
| Reference | When to read |
| --- | --- |
| [Polars High-Speed ETL Guide](references/polars-high-speed-etl-guide.md) | Designing lazy `scan_*` pipelines, out-of-core streaming, and SQLite FTS5 indexing |
| [Best Practices](references/polars/best_practices.md) | Optimizing predicate/projection pushdown and avoiding eager bottlenecks |
| [Core Concepts](references/polars/core_concepts.md) | Writing native Polars expressions, contexts (`select`/`with_columns`/`group_by`), and window functions |
| [I/O Guide](references/polars/io_guide.md) | Reading/writing Parquet, CSV, JSON, and partitioned files efficiently |
| [Operations](references/polars/operations.md) | Reference for selections, filters, aggregations, and conditional expressions |
| [Transformations](references/polars/transformations.md) | Executing multi-table joins, pivots, melts, and time-series resampling |
| [Pandas Migration](references/polars/pandas_migration.md) | Porting legacy pandas `.iterrows()`/`.apply()` code to idiomatic Polars |
| [Review Scope](references/polars/review.md) | Auditing corrected Polars API contracts and native validation limits |
| [Polars Folder README](references/polars/README.md) | Navigating the full local Polars operational reference tree |

## Procedure
1. Look: Check `~/.mykit/brain/canon/` (or `mykit memory recall "polars"`) for prior ETL scars, locate dataframe pipelines with `serena` (`find_symbol`) or `rg -n`, and open only the matching files in `## References`.
2. Build pipelines on `LazyFrame` (`pl.scan_parquet`, `pl.scan_csv`, `pl.scan_ndjson`) with early `.filter()` and `.select()` so predicate and projection pushdown prune I/O before `.collect()`.
3. Declare explicit schemas/dtypes (`schema_overrides`, strict numeric/categorical/date types) upfront and express all transforms via native vectorized Polars expressions (`pl.col().when().then().otherwise()`, `.over()`) instead of Python row loops.
4. Enable streaming execution (`.collect(engine="streaming")` / `.collect(streaming=True)` matching installed Polars version) when inputs exceed available RAM, and inspect `.explain()` to verify pushdown.
5. Hand off the ETL diff and `.explain()` plan to `code-reviewer` for independent correctness and memory-safety review (`Hunter != Verifier`).
6. Run `node "$HOME/.mykit/skills/db-polars-analytics/scripts/polars-check.mjs" <dir>`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| --- | --- |
| Eager `pl.read_csv`/`pl.read_parquet` before filtering columns or rows | Loads full dataset into RAM and blocks query optimization; use `pl.scan_*` + `.filter()` + `.select()` before `.collect()` instead. |
| Python row loops (`.iterrows()`, `.map_elements()`, Python `lambda`) | Drops execution to single-threaded Python speed; rewrite with native Polars expressions (`pl.col()`, `pl.when().then()`). |
| Relying on silent CSV/JSON dtype inference | Causes schema drift or unexpected `Utf8` casts on sparse columns; pass explicit `schema_overrides` upfront. |
| Calling `.collect()` inside loops or on >RAM datasets without streaming | Triggers OOM kills and redundant scans; compose a single lazy graph and collect with streaming enabled. |

## Done means
- [ ] All ETL pipelines use lazy `scan_*` entrypoints with explicit schema/dtypes and verified pushdown (`.explain()`).
- [ ] Zero Python row loops (`.iterrows()`, `.apply()`, avoidable `.map_elements()`) remain in hot transformation paths.
- [ ] Large-dataset paths configure streaming collection and handle empty/null edge cases deterministically.
- [ ] `node "$HOME/.mykit/skills/db-polars-analytics/scripts/polars-check.mjs" <dir>` exited `0` after the final edit.

## Guard
- Alone: Reads local references, edits Polars ETL code, runs `.explain()`/benchmarks, and runs `scripts/polars-check.mjs`.
- Asks first: Before overwriting production data lakes, deleting source Parquet partitions, or changing downstream warehouse schemas.
- Never: Ship pandas-style row loops in Polars pipelines, omit explicit dtypes on untrusted CSVs, or claim verified before running `polars-check.mjs` after the last edit.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/db-polars-analytics/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/db-analytics-kit` so agents compose multiple skills.
