---
name: db-sql-tuning
description: Database ESR indexing, zero-downtime migrations, transactional locks, and SQL query checks. Use when designing schemas or fixing slow queries. Not for frontend styling.
layer: skill
kit: db-analytics-kit
trigger_keywords: sql, postgres, postgresql, mysql, sqlite, fts5, database, schema, migration, index, query, cơ sở dữ liệu
user-invocable: false
---

# `db-sql-tuning`

> Department: `db-analytics-kit` | Owner: `database-optimizer` | Verifier: `code-reviewer` (`Hunter != Verifier`).

## Inputs
- Target SQL migrations, ORM models/queries, `EXPLAIN (ANALYZE, BUFFERS)` output, and latency/lock constraints.
- Active task contract from `_ai/tasks/TASK-XX/spec.md` and session context in `_ai/HANDOFF.md` when present.

## References
| Reference | When to read |
| --- | --- |
| [PostgreSQL Queries](references/postgresql-queries.md) | Tuning joins, CTEs, keyset pagination, and query plans in PostgreSQL |
| [Transactional OLTP Rules](references/transactional.md) | Designing normalized schemas, ESR composite indexes, and row-level locking |
| [MongoDB Indexing](references/mongodb-indexing.md) | Ordering compound indexes and diagnosing collection scans in MongoDB |
| [Community Scars 2026](references/community-scars-2026.md) | Avoiding known PostgreSQL, SQLite FTS5, and RLS production incidents |

## Procedure
1. Look: Check `~/.mykit/brain/canon/` (or `mykit memory recall "sql-tuning"`) for past DB scars, locate schema/migration/query files with `serena` (`find_symbol`) or `rg -n`, and open only the matching files in `## References`.
2. Order composite indexes strictly by **ESR** (**Equality -> Sort -> Range**) matching actual `WHERE` and `ORDER BY` predicates, and validate query plans with `EXPLAIN (ANALYZE, BUFFERS)` before and after changes.
3. Replace deep `OFFSET` pagination (`OFFSET >= 1000`) with keyset cursor pagination (`(created_at, id) < ($cursor_ts, $cursor_id)`), and store money strictly in exact integer minor units (`BIGINT`) or `NUMERIC(19,4)`.
4. Enforce zero-downtime migration discipline (`CREATE INDEX CONCURRENTLY`, expand-contract column drops, short lock timeouts) and verify row-level security (RLS) uses strict tenant predicates rather than permissive `USING (true)` on write/tenant tables.
5. Hand off migration and query diffs to `code-reviewer` (plus `security-auditor` when RLS or financial locking changes; `Hunter != Verifier`).
6. Run `node "$HOME/.mykit/skills/db-sql-tuning/scripts/db-gate.mjs" <target>`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| --- | --- |
| Putting range columns before equality columns in composite indexes | Prevents index seek on trailing equality filters; order columns strictly **Equality -> Sort -> Range (ESR)**. |
| Using `OFFSET` pagination on large tables | Scans and discards thousands of rows per page; switch to `(created_at, id) < ($ts, $id)` keyset cursors instead. |
| Storing currency in `FLOAT` or `DOUBLE PRECISION` | Introduces binary rounding drift on financial totals; always use `BIGINT` minor units or `NUMERIC(19,4)`. |
| Blocking `CREATE INDEX` or permissive `USING (true)` RLS on tenant tables | Locks production writes or leaks cross-tenant data; use `CREATE INDEX CONCURRENTLY` and strict `tenant_id` RLS predicates. |

## Done means
- [ ] Composite indexes follow ESR order matching real query predicates and `EXPLAIN` plans confirm zero unintended sequential scans.
- [ ] Paginated queries use keyset cursors and all monetary columns use `BIGINT` minor units or `NUMERIC(19,4)`.
- [ ] Migrations are zero-downtime (`CONCURRENTLY`, safe defaults) and tenant RLS policies enforce strict ownership predicates.
- [ ] `node "$HOME/.mykit/skills/db-sql-tuning/scripts/db-gate.mjs" <target>` exited `0` after the final edit.

## Guard
- Alone: Reads local references, inspects schemas/migrations/queries, and runs `scripts/db-gate.mjs`.
- Asks first: Before running destructive migrations (`DROP TABLE`/`DROP COLUMN`), altering live production indexes, or resetting seed databases.
- Never: Store money as float, ship blocking table locks on hot production tables, or claim verified before running `db-gate.mjs` after the last edit.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/db-sql-tuning/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/db-analytics-kit` so agents compose multiple skills.
