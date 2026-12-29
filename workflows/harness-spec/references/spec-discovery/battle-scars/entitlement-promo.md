# Battle-Scar Card: Server-Authoritative Entitlements & Atomic Promo Slots

- **Triggers**: promo code, voucher, vip, paywall, webhook, subscription, iap, storekit, billing, idempotency, mã giảm giá, mua gói, kích hoạt vip
- **Real Failure**: Two users redeem the final limited promo slot concurrently (`SELECT -> check -> UPDATE`) and both succeed; or IAP/webhook purchase completes but stale client cache keeps showing sponsor ads (*"bought VIP but still sees sponsor"*).
- **Constraints**:
  - Compute entitlement strictly server-side; reconcile synchronous store receipts with asynchronous webhooks (`StoreKit` / `Play Billing` / `SePay` / `Stripe`) and explicit revocation states.
  - Guard scarce promo/inventory slots inside one DB transaction with a conditional predicate (`UPDATE ... SET remaining = remaining - 1 WHERE code = $1 AND remaining > 0`) plus unique `(user_id, campaign_id)` constraint and `Idempotency-Key`.
  - Bust or revalidate client entitlement state immediately after server confirmation across devices (never rely solely on TTL caches for paid state).
- **Concrete Negative Test**: Fire 2 concurrent redemption requests for a promo with `remaining = 1` and verify SQL rowCount ensures exact-once commit (`1` HTTP `200`, `1` HTTP `409`), plus retry with identical `Idempotency-Key` returns deterministic replay without decrementing twice.
- **Freshness & Unknowns**: Store receipt verification formats (JWS/RTDN) depend on active SDK versions; confirm live Apple/Google billing docs before shipping.
