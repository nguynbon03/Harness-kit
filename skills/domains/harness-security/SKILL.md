---
name: harness:security
description: Use when auditing AppSec, OWASP Top 20, IDOR/BOLA, auth/session, secrets, webhooks, Cloudflare attack classes, or prompt injection (bảo mật, security, audit, redteam).
user-invocable: true
argument-hint: "<target module, PR, or audit scope>"
---

# `/harness:security` — Deep AppSec & Red-Team Hardening (225 Files)

Invoke for independent security audits, threat modeling, vulnerability hunting, and defensive hardening.

## Verbatim Sub-Skills & Playbooks
- **Cloudflare Security Audit**: [`references/cloudflare-audit/README.md`](references/cloudflare-audit/README.md)
- **Claude-Red Methodology**: [`references/claude-red/README.md`](references/claude-red/README.md) | [`references/claude-red/MINDMAP.md`](references/claude-red/MINDMAP.md)
- **OWASP, Scanning, CTI & Prompt Guard**: [`references/ck-security/SKILL.md`](references/ck-security/SKILL.md) | [`references/security-scan/SKILL.md`](references/security-scan/SKILL.md) | [`references/cti-expert/SKILL.md`](references/cti-expert/SKILL.md) | [`references/owasp-defense/SKILL.md`](references/owasp-defense/SKILL.md) | [`references/prompt-guard/SKILL.md`](references/prompt-guard/SKILL.md)

## Specialist & Gate
- Pair with read-only `security-auditor`; require exact `file:line`, concrete exploit path, and verified remediation (`exit 0`).
