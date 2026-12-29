---
name: harness:db
description: Use when designing Database schemas, SQL ESR indexes, EXPLAIN ANALYZE query tuning, zero-downtime migrations, or transactional row locks (database, SQL, migration, index).
user-invocable: true
argument-hint: "<schema, query tuning, or migration task>"
---

# `/harness:db` — Database Architecture, SQL Tuning & Migrations

Invoke for relational/NoSQL schema design, slow query optimization, lock contention fixes, or zero-downtime migrations.

## Verbatim Sub-Skills & Playbooks
- **Database Engineering**: [`references/databases/SKILL.md`](references/databases/SKILL.md)
- **SQL Indexing (ESR), Locks & Query Plans**: [`references/db-sql-tuning/SKILL.md`](references/db-sql-tuning/SKILL.md)
- **ECC Migrations, Redis, Prisma, MySQL & ClickHouse (`affaan-m/ECC`)**: [`references/ecc-db/database-migrations/SKILL.md`](references/ecc-db/database-migrations/SKILL.md) | [`references/ecc-db/redis-patterns/SKILL.md`](references/ecc-db/redis-patterns/SKILL.md) | [`references/ecc-db/prisma-patterns/SKILL.md`](references/ecc-db/prisma-patterns/SKILL.md) | [`references/ecc-db/mysql-patterns/SKILL.md`](references/ecc-db/mysql-patterns/SKILL.md) | [`references/ecc-db/clickhouse-io/SKILL.md`](references/ecc-db/clickhouse-io/SKILL.md)
- **Executable Scripts & Gates**: `references/db-sql-tuning/scripts/db-gate.mjs`, `references/databases/scripts/{db_performance_check,db_migrate,db_backup}.py`

## Specialist & Gate
- Pair with `database-optimizer`; execute `db-gate.mjs` / `EXPLAIN ANALYZE` plans, confirm expand-contract reversibility, and verify migration tests (`exit 0`).
