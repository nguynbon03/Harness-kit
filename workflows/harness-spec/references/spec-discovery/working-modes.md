# Working Modes (`SOLO-INDIE` vs `OFFICE-ENTERPRISE` vs `UNSET`)

> **Core Invariant**: Working modes select *scope, prioritization, and artifact weight* — NEVER the safety floor. Authentication, authorization (anti-IDOR/BOLA), data privacy, atomic payment/promo invariants, and applicable store/platform policy apply identically in both modes.

## Mode Profiles

| Mode | Optimize For | Default Deliverables | Still Mandatory (Non-Negotiable) |
|---|---|---|---|
| `SOLO-INDIE` | Speed-to-signal, 1 Core Loop, distribution leverage, cost ceiling, rapid user feedback | Concise Problem -> 1 Core Metric -> Smallest Monetization/Distribution Loop -> Basic Observability -> Rapid Rollback | Atomic entitlement/promo updates (`UPDATE ... WHERE remaining > 0` + idempotency key), no fabricated stats, server-authoritative auth/billing, CAPTCHA/policy compliance |
| `OFFICE-ENTERPRISE` | Multi-team clarity, handover durability, interface stability, compliance & auditability | Service Ownership, API Contract (`docs/API_CONTRACT.md`), SLA/SLO targets, RBAC/Audit logs, Handover checklist | Clean module boundaries, PR/migration review gates, explicit threat model, zero secret leaks |
| `UNSET` | Default until owner chooses on Complex/Plan tasks | Present a labeled tentative recommendation with assumptions and ask **1 concise question** on the Approval Brief | Same non-negotiable safety floor; never silently persist personal preference across projects without explicit consent |

## Mode Selection & Escalation Rules
1. **Explicit User Choice Wins**: Any prompt declaring `SOLO-INDIE`, `SOLO`, `OFFICE-ENTERPRISE`, `ENTERPRISE`, or a per-plan `Mode:` field overrides tentative inference.
2. **No Silent Profiling**: Never lock a permanent user mode purely from a project/company name; allow per-plan override in `plan.md`.
3. **Zero Drag on Fast-Flow**: Small routine bugfixes, single-file tweaks, or doc edits stay on Fast-Flow without mode questionnaires or approval briefs.
4. **Failure Case Check**: A solo limited-promo campaign (`SOLO-INDIE`) has short docs, NOT skipped transactional locks — concurrent redemption must still fail closed on scarce slots.
