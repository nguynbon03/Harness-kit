---
name: pack-security-redteam
description: Deep AppSec & Red-Team audit pack combining Cloudflare Security Audit, Claude-Red, ClaudeKit Security/Scan/CTI, OWASP Defense, and Prompt Guard (226 files).
---

# Domain Pack: Security Audit & Red-Team Hardening (226 Files)

Enable via `harness pack enable security-redteam` when auditing production apps, auth/billing systems, Workers/APIs, or security-sensitive infrastructure.

## Absorbed Verbatim Playbooks & Scripts
- **Cloudflare Security Audit**: [`references/cloudflare-audit/README.md`](references/cloudflare-audit/README.md)
- **Claude-Red Methodology**: [`references/claude-red/README.md`](references/claude-red/README.md) | [`references/claude-red/MINDMAP.md`](references/claude-red/MINDMAP.md)
- **OWASP, Scanning, CTI & Prompt Defense**: [`references/ck-security/SKILL.md`](references/ck-security/SKILL.md) | [`references/security-scan/SKILL.md`](references/security-scan/SKILL.md) | [`references/cti-expert/SKILL.md`](references/cti-expert/SKILL.md) | [`references/owasp-defense/SKILL.md`](references/owasp-defense/SKILL.md) | [`references/prompt-guard/SKILL.md`](references/prompt-guard/SKILL.md)

## Done means
- Every finding cites exact `file:line`, concrete exploit path, severity, and verified remediation (`exit 0`).
