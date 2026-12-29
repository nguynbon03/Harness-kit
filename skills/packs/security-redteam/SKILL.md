---
name: pack-security-redteam
description: Deep AppSec & Red-Team audit pack cherry-picked from cloudflare/security-audit-skill and SnailSploit/Claude-Red for OWASP, authz/BOLA, secrets, and defensive hardening.
---

# Domain Pack: Security Audit & Red-Team Hardening

Enable via `harness pack enable security-redteam` when auditing production apps, auth/billing systems, Workers/APIs, or security-sensitive infrastructure.

## Verbatim Cherry-Picked Playbooks
- **Cloudflare Security Audit**: [`references/cloudflare-audit/`](references/cloudflare-audit/) (from https://github.com/cloudflare/security-audit-skill)
- **Red-Team Methodology**: [`references/claude-red/`](references/claude-red/) (from https://github.com/SnailSploit/Claude-Red)

## Audit Scope (Defensive Only)
1. **Auth & Access Control**: BOLA/IDOR, tenant isolation, JWT/session fixation, privilege escalation, SSRF.
2. **Data & Money Integrity**: SQL/command injection, HMAC webhook verification, idempotency races, row locks.
3. **Supply Chain & Agent Trust**: Untrusted prompt inputs, dependency vulns, secret leakage in logs/git/env.

## Done means
- Every finding includes severity (`CRITICAL`/`HIGH`/`MEDIUM`/`LOW`), exact `file:line`, concrete exploit path, and verified remediation (`exit 0`).
