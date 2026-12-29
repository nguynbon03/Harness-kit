---
name: payment-vietqr-stripe
description: Multi-provider payments & webhooks covering VietQR/SePay, Stripe, Polar, and Paddle idempotent order handling. Use when building billing or checkout. Not for UI CSS.
layer: skill
kit: backend-swarm-kit
trigger_keywords: payment-integration, polar, stripe, paddle, sepay, checkout, thanh toán online
user-invocable: false
---

# `payment-vietqr-stripe`

> Department: `backend-swarm-kit` | Timing-safe webhook verification, idempotent event ledgers, integer minor-unit money math, and row-locked order/wallet transitions across VietQR/SePay, Stripe, Polar, and Paddle.

## Inputs
- Target checkout/webhook routes, order & wallet DB schemas/migrations, billing service modules, and acceptance criteria from `_ai/tasks/TASK-XX/spec.md` and `_ai/HANDOFF.md`.

## References
| Reference | When to read |
| :--- | :--- |
| [Multi-Provider Order Management Patterns](references/multi-provider-order-management-patterns.md) | Designing unified order/ledger schemas, SePay/VietQR + international provider reconciliation, minor-unit money math, or late-webhook recovery. |
| [Polar Webhooks](references/polar-webhooks.md) | Verifying Polar Standard Webhooks base64 secrets, `<=20s` `2xx` responses, and subscription/order lifecycle events. |
| [Paddle Webhooks](references/paddle-webhooks.md) | Verifying `Paddle-Signature` (`ts=...;h1=...`) headers, SDK event construction, and billing state sync. |

## Procedure
1. Look: Query `mykit memory recall "payment webhook idempotency"` and `~/.mykit/brain/canon/` for prior billing edge cases, trace order/wallet callers via `serena` (`find_symbol`, `find_referencing_symbols`) and `graphify` (`query_graph`), and read only the matching provider file in `## References`.
2. Verify webhook signatures over raw body: Parse and verify Stripe (`constructEvent`), Polar, Paddle (`Paddle-Signature`), or VietQR/SePay HMAC digests against the unparsed raw request buffer using constant-time comparison (`crypto.timingSafeEqual` / `hash_equals` / `hmac.compare_digest`).
3. Enforce integer minor-unit money: Store and compute prices, fees, discounts, and balances strictly as integer VND or cents (`INTEGER` / `BIGINT` / `BigInt`) rather than `FLOAT`/`DOUBLE` columns or `parseFloat()`.
4. Lock rows & deduplicate atomically: Inside one DB transaction, insert unique `(provider, provider_event_id)` into an idempotency ledger, lock target order/wallet rows in deterministic ID order (`SELECT ... FOR UPDATE` or conditional `UPDATE ... WHERE balance >= amount`), verify `paid_amount >= grand_total`, and route post-TTL late payments to explicit re-allocation or `refund_required`.
5. Require dual-specialist verification (`Hunter != Verifier`): `backend-architect` implements the payment/webhook slice; `code-reviewer` and `security-auditor` audit concurrency locks, replay resistance, and signature checks.
6. Verify: Run `node "$HOME/.mykit/skills/payment-vietqr-stripe/scripts/payment-check.mjs" <target-dir>` plus concurrent replay/redemption unit tests. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| :--- | :--- |
| Using `parseFloat` or SQL `FLOAT`/`DOUBLE` on amounts, prices, or balances | Introduces IEEE-754 rounding drift on invoices; always store and calculate integer minor units (`BIGINT` / `BigInt` VND or cents). |
| Comparing HMAC/webhook digests with `===` or over re-serialized `JSON.stringify(req.body)` | Exposes timing side-channels and breaks signatures on whitespace drift; always verify raw body bytes with `crypto.timingSafeEqual` or official SDK `constructEvent`. |
| In-memory `wallet.balance -= amount` followed by `.save()` without row locks | Allows concurrent double-spend race conditions; always use `SELECT ... FOR UPDATE` or atomic SQL `SET balance = balance - $1 WHERE balance >= $1`. |
| Fulfilling webhooks without unique `provider_event_id` deduplication or TTL check | Double-credits retries and oversells expired holds; always commit unique event IDs in the same transaction and handle late webhooks explicitly. |

## Done means
- [ ] Webhook endpoints verify signatures over raw body bytes using constant-time comparison or official SDK `constructEvent`.
- [ ] Money columns and calculations use integer minor units (`INTEGER`/`BIGINT`/`BigInt`) with zero `parseFloat` or `FLOAT`/`DOUBLE` usage.
- [ ] Order/wallet mutations run inside one DB transaction with unique `provider_event_id` idempotency, row-level locking, and late-webhook handling.
- [ ] `node "$HOME/.mykit/skills/payment-vietqr-stripe/scripts/payment-check.mjs" <target-dir>` and payment tests exited `0` after the final edit.

## Guard
- Alone: Reads local references, audits billing code via `scripts/payment-check.mjs`, and writes test-mode/mocked webhook unit tests.
- Asks first: Before altering production ledger migrations, rotating live webhook secrets, or triggering live-mode charges/refunds.
- Never: Log full card/bank PII or live secrets, use floating-point math for money, or claim done before `scripts/payment-check.mjs` exits `0`.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/payment-vietqr-stripe/...` execution paths.
- 2026-11-17 v3.1.0: Integrated upstream skill assets into modular `skills/payment-vietqr-stripe`.
