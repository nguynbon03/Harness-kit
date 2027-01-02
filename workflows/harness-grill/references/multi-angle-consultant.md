# Multi-Angle Product Consultant & Reference-Site Benchmarking (`v4.5`)

Use this playbook during `/harness:research`, `/harness:grill`, and `/harness:spec` so every idea, product, or complex feature is examined from **all 5 angles** and enriched with real-world market parity — especially when the user has less domain experience and needs proactive guidance.

## 1. The 5 Mandatory Analysis Angles
Never analyze a request from only the technical happy path. Evaluate every feature/project through all 5 lenses:

| # | Angle | Key Questions to Probe & Fill | Typical Blind Spots to Surface Proactively |
|---|---|---|---|
| **1** | **End-User UX & Flows** | Onboarding, empty/loading/error states, mobile responsiveness, accessibility, speed, delight. | Forgotten onboarding wizard, no empty-state CTA, missing undo/confirm, broken mobile nav, slow LCP. |
| **2** | **Business & Monetization** | Pricing tiers, checkout/refunds, retention loops, analytics/SEO/CRO, legal/policy pages. | Missing pricing comparison, abandoned-cart/expired-order recovery, invoice/receipt export, SEO meta/OG tags. |
| **3** | **Operations & Admin** | Back-office CRUD, moderation, support overrides, audit logs, manual retry/refund, notifications. | No admin dashboard to fix stuck orders, no CSV export, no email/webhook failure alerts, hardcoded config. |
| **4** | **Technical & 4 Edge Flows** | Happy Path, Retry/Idempotency, Concurrency/Race, Authz/Invalid Input; scale, latency, backups. | Double-click duplicate charges, overselling race conditions, missing pagination/rate limits, unindexed filters. |
| **5** | **Security, Trust & Compliance** | Auth/RBAC/IDOR, input validation, webhook signatures, PII privacy, secret hygiene, anti-abuse. | Trusting client prices, unsigned webhooks, missing CSRF/CORS, leaking stack traces or PII in logs. |

## 2. Live Benchmark-Site Teardown Protocol
Before locking features with the user, inspect **3–5 top live websites / apps** in the same category (via `search_web`, `agent-reach`, or browser/Playwright inspection) and record clickable URLs:

```markdown
| Reference Site (URL) | Core UX & Onboarding | Pricing / Monetization | Ops / Admin / Retention | Trust & Edge Handling | Gap vs User's Current Idea |
|---|---|---|---|---|---|
| https://... | ... | ... | ... | ... | Missing X, Y |
```

## 3. Proactive Feature Suggestion Format (For Users With Less Domain Experience)
When the user says something brief (e.g., *"làm web bán khóa học"*, *"xây app đặt lịch"*), DO NOT build a bare toy AND DO NOT overwhelm them with 20 raw questions. Instead:
1. Present a concise **Missing Features & Benchmark Parity Table** grouped by the 5 angles.
2. Give **1 concrete Recommended Default** for every decision (clearly marking `MVP (Phase 1)` vs `Phase 2`), explained in plain business terms.
3. Ask only **2–4 focused high-leverage questions** to confirm scope, then proceed autonomously once aligned.

```markdown
| Suggested Feature | Angle | Seen On Benchmark | Why It Matters | Recommended Default | Phase |
|---|---|---|---|---|---|
| Auto-expire unpaid QR orders (15m TTL) | Tech + Business | Traveloka, Shopee | Prevents inventory/slot deadlocks | **(Recommended) Include 15m TTL** | MVP |
```

## 4. Enterprise BA Scope Lock & Emergency Bypass Guard
Before locking requirements on any enterprise, healthcare, finance, or government-regulated workflow, verify two non-negotiable domain checks:
1. **4-Question Domain Scope Frame**: Answer explicitly — *(a) Who delivers the service? (b) Who pays / funds it? (c) Who regulates / audits it? (d) Where does data flow across organizational boundaries?*
2. **Unknown / Emergency Bypass Pattern (Never Block Real-World Operations)**: Never let rigid `NOT NULL` / `UNIQUE` identity constraints (e.g. national ID, phone number) block urgent real-world workflows (such as unconscious emergency patients entering HIS/RIS without ID, which forces operators to enter garbage like `"abcxyz"` / `"1234567890"`). Always design an explicit **provisional/anonymous record + post-verification merge flow** whenever operational urgency can outpace identity verification.
