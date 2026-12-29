# Polars High-Speed Lazy ETL & SQLite FTS5 Indexing Playbook

> Distilled production playbook for multi-threaded Rust-backed DataFrames (`pola-rs/polars`) and sub-10ms local search (`SQLite FTS5`).

## 1. Lazy Execution vs Eager Reads (`scan_*` > `read_*`)
- **Default to `LazyFrame`**: Always enter via `pl.scan_parquet()`, `pl.scan_csv()`, or `pl.scan_ndjson()` instead of eager `pl.read_*()`.
- **Predicate & Projection Pushdown**: Chain `.filter(...)` and `.select([...])` inside the lazy query plan so Polars skips unneeded row groups and columns at disk scan time.
- **Verify Query Plan**: Inspect `lf.explain(optimized=True)` before `.collect()` to confirm `SELECTION` and `PROJECT` pushdowns are active at the scan node.

## 2. Out-of-Core Streaming Engine (Datasets > RAM)
- Materialize large pipelines with `.collect(engine="streaming")` (or legacy `.collect(streaming=True)`) to process Batches in bounded memory instead of OOM-crashing.
- For pure ETL transforms writing back to disk, bypass in-memory materialization altogether via `lf.sink_parquet("out.parquet", compression="zstd")`.
- Prefer partitioned Parquet (`zstd`, statistics enabled) over raw CSV (`5-15x` faster scan + strict schema types).

## 3. Vectorized Expression API vs Banned Python Row Loops
- **STRICT BAN**: Never iterate rows in Python (`df.iter_rows()`, `for row in df.rows()`, or `pl.col().map_elements(py_fn)`). Python GIL callbacks destroy SIMD parallelism by `50-200x`.
- **Window Functions**: Replace grouped sub-loops with `pl.col("amount").sum().over("account_id")` and `pl.col("ts").rank("ordinal").over("user_id")`.
- **Conditional Logic**: Use vectorized `pl.when(cond).then(val_a).otherwise(val_b)` and native temporal/string namespaces (`.dt.*`, `.str.*`, `.list.*`).

```python
import polars as pl

q = (
    pl.scan_parquet("events/*.parquet")
    .filter(pl.col("created_at") >= pl.lit("2026-01-01").str.to_date())
    .with_columns(
        rev_share=(pl.col("revenue") / pl.col("revenue").sum().over("tenant_id")),
        tier=pl.when(pl.col("revenue") >= 1000).then(pl.lit("vip")).otherwise(pl.lit("std")),
    )
    .select(["tenant_id", "user_id", "rev_share", "tier"])
)
q.sink_parquet("agg_tenant_share.parquet", compression="zstd")
```

## 4. SQLite FTS5 Sub-10ms Local Text Indexing
Pair Polars batch exports with SQLite `FTS5` when serving instant local keyword/BM25 lookups without external search servers:
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
  doc_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2'
);
SELECT doc_id, title, bm25(docs_fts, 5.0, 1.0) AS rank
FROM docs_fts WHERE docs_fts MATCH '"payment" NEAR "webhook"' ORDER BY rank LIMIT 20;
```

## 5. Production Gate Checklist
- [ ] Zero `.iter_rows()` / `.map_elements()` in hot paths; `scan_*` used over `read_*`.
- [ ] `explain(optimized=True)` confirms predicate & column projection pushdown.
- [ ] Out-of-RAM pipelines verified with `engine="streaming"` or `sink_parquet`.
