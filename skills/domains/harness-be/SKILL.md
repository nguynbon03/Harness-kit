---
name: harness:be
description: Use when building Backend APIs, Clean Architecture, Auth (Better-Auth), Payments (Stripe/VietQR), Web Frameworks, or Shopify E-Commerce (backend, API, auth, thanh toán, shopify).
user-invocable: true
argument-hint: "<API, auth, payment, or backend task>"
---

# `/harness:be` — Backend APIs, Clean Architecture, Auth, Payments & E-Commerce

Invoke for server architecture, REST/RPC contracts, authentication/RBAC, billing/webhooks, or Shopify apps/storefronts.

## Verbatim Sub-Skills & Playbooks
- **Backend, Clean Arch & Frameworks**: [`references/backend-development/SKILL.md`](references/backend-development/SKILL.md) | [`references/web-frameworks/SKILL.md`](references/web-frameworks/SKILL.md) | [`references/clean-arch/tidy-first-refactoring.md`](references/clean-arch/tidy-first-refactoring.md)
- **Enterprise SA — Large Data, Queue-Last & 5M-Row Bulk I/O**: [`references/enterprise-sa/large-data-queue-last-and-bulk-io.md`](references/enterprise-sa/large-data-queue-last-and-bulk-io.md) (7-step sizing, Queue-Last 6 latency techniques, presigned quarantine upload, CSV+`COPY` staging, `T1–T5` dedup & `H1–H6` failure matrices)
- **ECC Polyglot Backend, Hexagonal & Contracts (`affaan-m/ECC`)**: [`references/ecc-be/hexagonal-architecture/SKILL.md`](references/ecc-be/hexagonal-architecture/SKILL.md) | [`references/ecc-be/contract-first/SKILL.md`](references/ecc-be/contract-first/SKILL.md) | [`references/ecc-be/latency-critical-systems/SKILL.md`](references/ecc-be/latency-critical-systems/SKILL.md) | [`references/ecc-be/typescript-patterns/SKILL.md`](references/ecc-be/typescript-patterns/SKILL.md) | `references/ecc-be/{golang-*,rust-*,python-*,fastapi-patterns,django-*,laravel-*,java-coding-standards,jpa-patterns,springboot-*,kotlin-*,nestjs-patterns,cpp-*}/SKILL.md`
- **Authentication & Sessions**: [`references/better-auth/SKILL.md`](references/better-auth/SKILL.md)
- **Payments & Webhooks**: [`references/payment-integration/SKILL.md`](references/payment-integration/SKILL.md) | [`references/payment-vietqr-stripe/SKILL.md`](references/payment-vietqr-stripe/SKILL.md)
- **E-Commerce & Shopify**: [`references/shopify/SKILL.md`](references/shopify/SKILL.md)
- **Executable Scripts & Gates**: `scripts/{clean-arch-gate,deep-module-hints,laravel-clean-code}.cjs`, `scripts/floor-guard.mjs`, `references/payment-vietqr-stripe/scripts/payment-check.mjs`, `references/payment-integration/scripts/{checkout-helper,sepay-webhook-verify,polar-webhook-verify}.js`, `references/better-auth/scripts/better_auth_init.py`, `references/shopify/scripts/shopify_init.py`

## Specialist & Gate
- Pair with `backend-architect` + `security-auditor`; run `payment-check.mjs` on billing code and verify all 4 flows (happy, retry/idempotency, row locks, authz) with `exit 0` tests.
