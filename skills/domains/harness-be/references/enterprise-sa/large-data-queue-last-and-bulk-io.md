# Enterprise SA: Large Data, Queue-Last & Bulk I/O Blueprint

> Distilled from Trần Đồng `SA/01` & `SA/09` ([YouTube](https://www.youtube.com/watch?v=cicxci_9c2E)).
> **Core Axiom**: *"App server does not hold or transfer large bytes — it only orchestrates."*
> **Evidence Tagging**: Mark verified local benchmarks `[Đo]` and assumed scale/projections `[GĐ]`. Never present `[GĐ]` estimates as measured proof.

---

## 1. The 4 Large-Data Actions

Apply only what solves the proven bottleneck:

1. **Chunking** — Break large payloads into bounded units (e.g., `64 MB` multipart uploads, `100k`-row import chunks). Enables resumable retries without restarting from byte 0.
2. **Streaming + Backpressure** — Pipe bytes end-to-end (`stream.pipeline()` in Node.js, `CopyToAsync` in .NET, `io.Copy` in Go) so slow sinks throttle fast producers. **Never** buffer an entire upload, Excel sheet, or export into RAM.
3. **Background Queue / Worker (Idempotent)** — Offload genuinely heavy multi-second work to durable, lease-based, idempotent workers with explicit checkpoints.
4. **Right Storage (Object Storage)** — Keep large blobs in S3 / MinIO / SeaweedFS / Ceph, never in relational DB BLOB columns or ephemeral app disk.
   - **Single-Bucket Prefix Pattern**: When DevOps/Infra grants only 1 shared bucket, enforce strict stage isolation, IAM policy boundaries, and lifecycle TTLs via prefixes:
     - `cach-ly/` — Untrusted quarantine uploads (auto-expire failed/unverified objects).
     - `goc/` — Antivirus + magic-byte + checksum verified originals (immutable).
     - `nhap-csv/` — Streamed intermediate CSV staging files for DB `COPY`.
     - `export/` — Generated export artifacts with short TTL + signed download URLs.

---

## 2. 7-Step Solution Architect (SA) Process

1. **Back-of-the-Envelope Sizing** — Calculate peak throughput before picking tools: `concurrent_users × payload_size / time_window -> MB/s, Mbit/s`, rows/sec, peak memory, DB connections. Tag assumptions `[GĐ]`.
2. **Identify the First Exhausting Bottleneck** — Find which limit fails first: RAM, CPU, Disk IOPS, Network Bandwidth, or DB Connection Pool.
3. **Apply the 4 Actions Selectively** — Match each action directly to the bottleneck found in Step 2; skip unnecessary complexity.
4. **Data Flow + DB-Persisted State Machine** — Persist job/submission states in PostgreSQL (`UPLOADED -> QUARANTINED -> VALIDATING -> IMPORTING -> DONE | FAILED | DEAD`). Enforce legal transitions atomically (`UPDATE ... WHERE id = $1 AND state = $expected`) and reject invalid jumps.
5. **Failure Modes + Durable Checkpoints on Every Arrow** — Every hop/arrow in the architecture diagram must define: timeout, retry policy, idempotency key, and durable resume checkpoint.
6. **Simplest-Tech-First** — Every added component MUST justify which Step-1 number it solves. Start with PostgreSQL `FOR UPDATE SKIP LOCKED` job queues (`pg-boss` / `Hangfire` / `River` / `Oban`) before introducing RabbitMQ or Kafka.
7. **Load-Test to Re-Verify Bottleneck** — Benchmark realistic scale, record results as `[Đo]`, and confirm whether the bottleneck shifted as predicted.

---

## 3. Queue-Last Decision Tree & 6 Latency Techniques

### UX Latency Budgets
| Latency | User Perception | Architecture Pattern |
|---|---|---|
| `< 0.1s` | Instant | In-memory cache / indexed primary-key lookup |
| `< 1s` | Fast sync | Synchronous within HTTP request |
| `1–10s` | Waitable | Sync with spinner or progressive/streaming response |
| `> 10s` | Blocking risk | Business-async job + real progress + resumable checkpoint |

### Try Techniques 1–5 BEFORE Adding a Queue (#6)
1. **Pre-Aggregate / Summary Tables / Redis Atomic Counters** — Maintain rollup tables or Redis `INCRBY`/`DECRBY` instead of scanning millions of rows on every request.
2. **Minimal Sync Write (~20ms Receipt) + Async Side-Effects** — Persist only the core command/receipt in the request (~20ms `[GĐ]`), then trigger email, PDF rendering, audit logs, and summary updates asynchronously via transactional outbox.
3. **Progressive / Partial Results** — Deliver immediate value while the tail finishes: validate template headers + first `1,000` rows in `1–2s`, stream exports row-by-row, ship `480p` preview before `1080p` transcode, load active CT slice in `1s`, paginate UI lists at `50` rows.
4. **Optimize the Heavy Job Itself** — Replace row-by-row `INSERT` with PostgreSQL `COPY` / bulk load (`~28x` faster `[Đo]`), cap parallel chunk workers by DB I/O headroom, or move heavy aggregations to columnar OLAP (ClickHouse / DuckDB).
5. **Optimistic UI** — Update UI immediately only for low-risk reversible actions (likes, comments, toggles). **STRICTLY FORBIDDEN** for payments, ledger/wallet debits, inventory reservations, and official/regulatory report submissions.
6. **Queue + WebSocket / SSE Progress (Last Resort)** — **Queues protect system uptime and smooth spikes; they do NOT make the underlying job faster.** Always emit truthful stage/percent progress and durable checkpoints.

### Critical Distinction: `async/await` vs True Business Async
- **Language `async/await`**: Releases the OS/worker thread during I/O wait, **but the HTTP request remains business-synchronous** (client blocks; gateway timeouts trigger blind client retries).
- **True Business Async**: Commits business command + job row atomically in one DB transaction (`core.jobs` / `core.outbox`), returns `202 Accepted` with `job_id`, and lets idempotent workers finish out-of-band.

---

## 4. Production Blueprint: Bulk Import / Export (300 MB / 5M Rows)

### 4.1 Direct Upload & Quarantine Pipeline (Zero Large Bytes Through App Server)
1. Client requests multipart session -> API validates authz/quota and issues **Presigned URLs (15-min TTL)**.
2. Client uploads via dedicated upload subdomain Nginx (`PUT <= 100MB/part`, proxy buffering disabled) using **Multipart `64 MB × 4`** directly to Object Storage `cach-ly/` (quarantine).
3. Quarantine scanner verifies **Antivirus + Magic Bytes (never trust extension) + Macro / ZIP-Bomb inspection + SHA-256 hash**, then promotes clean artifact to `goc/`.

### 4.2 Streaming Ingest, Staging & Export
- **Excel -> CSV Streamer**: Streams `goc/` -> `nhap-csv/` under a hard **2 GB RAM cap** (SAX/streaming reader, never DOM-parse 300 MB xlsx).
- **Per-Submission Raw Staging Table**: Create a dedicated staging table (all columns `TEXT` + `row_number`) -> load via PostgreSQL `COPY` -> run set-based SQL batch validation -> clean up via `DROP TABLE` (zero dead-tuple VACUUM bloat).
- **Chunked Commit & Pooling**: `4` chunk workers processing `100k` rows/chunk through **PgBouncer** transaction pooling (e.g., `60` real PostgreSQL connections `[GĐ]`).
- **Bulk Export**: Execute `COPY (...) TO STDOUT` exclusively against a **Read Replica**, stream to `export/`, issue a **10-min signed download URL**, and enforce per-tenant quota, sensitive-data approval gate, and immutable audit log.

### 4.3 Four `templates.accept_mode` Semantics
| Mode | Target / View | Behavior |
|---|---|---|
| **All-or-Nothing** | `report_rows` | Any invalid row rejects the entire submission atomically. |
| **Row-by-Row** | Valid target + error CSV | Valid rows commit; invalid rows are exported with reasons. |
| **Hold-Until-Complete Batch** | `batch_rows` -> `usable_rows` view | Rows stage in `batch_rows`; `usable_rows` view exposes the batch ONLY when `error_count = 0` AND row count + control totals match declared header values. |
| **Two-Way Reconciliation** | Recon staging + delta ledger | Cross-checks imported rows against external/counterparty records before posting. |

### 4.4 Data-Quality Edge Rules (Non-Negotiable)
- **Error-Rate Circuit Breaker**: Abort and reject the entire file once invalid rows exceed `max_error_pct` (default `20%`).
- **In-File Duplicate Business Key**: Reject **BOTH** conflicting rows — never silently keep first or last (*never guess*).
- **Correction File Matching**: Match re-uploaded correction rows strictly by the **system-issued row ID** printed in the error CSV — never by spreadsheet line number or mutable business key.

---

## 5. Dedup Matrix (`T1–T5`) & Failure Matrix (`H1–H6`)

### Idempotency & Concurrency Dedup (`T1–T5`)
- **`T1`**: Client `Idempotency-Key` header persisted with request hash + cached response (prevents double-submit / retry duplication).
- **`T2`**: Unique partial index `ux_jobs_dedup` on active jobs (`WHERE state NOT IN ('done','failed','dead')`).
- **`T3`**: Advisory or row lock on `(org_id, period_id, form_code)` serializing concurrent submissions for the same period.
- **`T4`**: Composite PK `(period_id, submission_id, row_no)` committed in the **same DB transaction** that marks the chunk `done`.
- **`T5`**: Partial unique index (`WHERE is_active = true`) guaranteeing at most one active version per `(org_id, period_id, form_code)`.

### Failure Recovery (`H1–H6`)
- **`H1` Upload Interrupted**: Resumable multipart upload session kept for **48 hours**.
- **`H2` Malware / Bad Magic Bytes / Macro**: Rejected inside `cach-ly/` quarantine; never promoted to `goc/`; security alert fired.
- **`H3` Worker Hung / Crashed**: **60s lease** expires -> up to **3 retries** with backoff -> move to `dead` state + alert operations.
- **`H4` Partial Row Errors**: Apply `templates.accept_mode` + `max_error_pct` (20%) circuit breaker + emit error CSV with system row IDs.
- **`H5` Crash Mid-Chunk**: Uncommitted DB transaction rolls back cleanly; next leased worker replays chunk idempotently via `T4`.
- **`H6` Read Replica Lag > 10s**: Throttle chunk workers (`1s` sleep/chunk) until replica lag drops below threshold.

---

## 6. Zero-Downtime Database Migration Rule

1. **Ask for a maintenance window first** — if scheduled downtime is acceptable, take the simplest safe path.
2. **If 24/7 zero-downtime is mandatory**: execute **5-Step Expand-Contract**:
   1. **Expand**: Add nullable column / new table / `CREATE INDEX CONCURRENTLY`.
   2. **Dual-Write**: Application writes both legacy and new schema.
   3. **Backfill**: Throttled chunked backfill (respecting `H6` replica lag).
   4. **Switch Reads & Validate**: Flip reads after parity verification.
   5. **Contract**: Stop legacy writes, then drop old column/table.
3. **Always set `SET lock_timeout = '2s'`** (and retry with jitter) before DDL so blocked locks fail fast instead of queueing every live query behind an `ACCESS EXCLUSIVE` lock.
   - Empirical proof `[Đo]`: Direct `ALTER COLUMN` on a 5M-row table locked for **13.3s** and caused **427** production errors.

---

## 7. Code-Review Checklist (Bulk I/O & Queue Changes)
- [ ] Zero full-file / full-table RAM buffering (`fs.readFile`, `xlsx.readFile` on large inputs, `SELECT *` without streaming/cursor).
- [ ] Presigned direct-to-object-storage upload with quarantine validation (magic bytes + AV + SHA-256) before processing.
- [ ] Queue justified by Step-1 sizing & Queue-Last tree (techniques 1–5 exhausted before adding RabbitMQ/Kafka; `SKIP LOCKED` evaluated first).
- [ ] State transitions validated atomically in SQL; `T1–T5` dedup invariants and `H1–H6` lease/rollback/lag-throttle guards present.
- [ ] Migrations on large tables use Expand-Contract + `lock_timeout = '2s'` (no blocking `ALTER COLUMN`).
- [ ] Benchmarks tagged `[Đo]` vs assumptions `[GĐ]`.
