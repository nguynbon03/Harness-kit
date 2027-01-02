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
- **Enterprise SA Bulk I/O & Lock-Safe DDL (`Trần Đồng SA/09`)**: [`../harness-be/references/enterprise-sa/large-data-queue-last-and-bulk-io.md`](../harness-be/references/enterprise-sa/large-data-queue-last-and-bulk-io.md) — bulk `COPY` staging (`TEXT` temp table + `DROP TABLE`), Expand-Contract + `SET lock_timeout = '2s'`, PgBouncer pooling, and replica-lag throttling (`> 10s`).
- **Executable Scripts & Gates**: `references/db-sql-tuning/scripts/db-gate.mjs`, `references/databases/scripts/{db_performance_check,db_migrate,db_backup}.py`

## Specialist & Gate
- Pair with `database-optimizer`; execute `db-gate.mjs` (`alter-column-without-lock-timeout`, `bulk-excel-in-memory`, RLS, money, pagination) / `EXPLAIN ANALYZE` plans, confirm expand-contract + `SET lock_timeout = '2s'` reversibility, and verify migration tests (`exit 0`).
