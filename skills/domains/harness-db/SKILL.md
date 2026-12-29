---
name: harness:db
description: Use when designing Database schemas, SQL ESR indexes, EXPLAIN ANALYZE query tuning, zero-downtime migrations, or transactional row locks (database, SQL, migration, index).
user-invocable: true
argument-hint: "<schema, query tuning, or migration task>"
---

# `/harness:db` — Database Architecture, SQL Tuning & Migrations (31 Files)

Invoke for relational/NoSQL schema design, slow query optimization, lock contention fixes, or zero-downtime migrations.

## Verbatim Sub-Skills & Playbooks
- **Database Engineering**: [`references/databases/SKILL.md`](references/databases/SKILL.md)
- **SQL Indexing (ESR), Locks & Query Plans**: [`references/db-sql-tuning/SKILL.md`](references/db-sql-tuning/SKILL.md)

## Specialist & Gate
- Pair with `database-optimizer`; verify `EXPLAIN ANALYZE` plans, expand-contract reversibility, and migration tests (`exit 0`).
