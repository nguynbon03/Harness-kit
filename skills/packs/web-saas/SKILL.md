---
name: pack-web-saas
description: Fullstack SaaS engineering pack for Clean Architecture APIs, Auth, Stripe/VietQR payments, SQL indexing, and responsive UI.
---

# Domain Pack: Web & SaaS

Enable via `harness pack enable web-saas` when building web apps or SaaS products.

## Focus Areas
1. **Backend & API**: Hexagonal/Clean Architecture boundaries, strict input validation, idempotent mutations, clear error envelopes.
2. **Auth & Billing**: Session/OAuth/RBAC checks on every endpoint; webhook HMAC verification + idempotency ledger + row locks on Stripe/VietQR/Polar orders.
3. **Database**: ESR composite index order (Equality, Sort, Range), zero-downtime expand-contract migrations, `EXPLAIN ANALYZE` on hot queries.
4. **Frontend UI (Anti-Slop)**: Read [`references/unslop/SKILL.md`](references/unslop/SKILL.md) (verbatim from `heydamir/unslop` + `scripts/snapshot.mjs` & `story.mjs`) for intentional typography, 60-30-10 palette, responsive mobile navigation, and live visual QA.

## Done means
- End-to-end API, DB migration, auth/payment edge cases, and live UI checks pass with `exit 0`.
