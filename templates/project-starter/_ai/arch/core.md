# Core Module Deep Dive (`_ai/arch/core.md`)

## Responsibilities
- Document core domain entities, entrypoints, and invariants here.

## Boundaries & Dependencies
- Inbound callers: `<API routes / CLI / Queue workers>`
- Outbound dependencies: `<Database / External APIs>`

## Failure Modes & Invariants
- State concurrency, idempotency, or transaction rules that must hold.
