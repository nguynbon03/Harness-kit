---
name: harness:security
description: Use when auditing AppSec, OWASP Top 20, IDOR/BOLA, auth/session, secrets, webhooks, Cloudflare attack classes, or prompt injection (bảo mật, security, audit, redteam).
user-invocable: true
argument-hint: "<target module, PR, or audit scope>"
---

# `/harness:security` — Deep AppSec & Red-Team Hardening (225 Files)

Invoke for independent security audits, threat modeling, vulnerability hunting, and defensive hardening.

## Verbatim Sub-Skills, Playbooks & Runnable Scripts
- **Cloudflare Security Audit**: [`references/cloudflare-audit/README.md`](references/cloudflare-audit/README.md)
- **Threat Model & Security Ownership Map (`openai/skills`)**: [`references/security-threat-model/SKILL.md`](references/security-threat-model/SKILL.md) | [`references/security-ownership-map/SKILL.md`](references/security-ownership-map/SKILL.md)
- **Claude-Red Methodology & 33 Verbatim AppSec Skills**: [`references/claude-red/README.md`](references/claude-red/README.md) | [`references/claude-red/MINDMAP.md`](references/claude-red/MINDMAP.md) | `references/claude-red/skills/{web,api,auth,ai,cicd,cloud,container,crypto,mobile,supply-chain,utility}/*.md`
- **OWASP, Scanning, CTI & Prompt Guard**: [`references/ck-security/SKILL.md`](references/ck-security/SKILL.md) | [`references/security-scan/SKILL.md`](references/security-scan/SKILL.md) | [`references/cti-expert/SKILL.md`](references/cti-expert/SKILL.md) | [`references/owasp-defense/SKILL.md`](references/owasp-defense/SKILL.md) | [`references/prompt-guard/SKILL.md`](references/prompt-guard/SKILL.md)
- **Executable Gates & Scanners**: `references/owasp-defense/scripts/security-gate.mjs`, `references/cloudflare-audit/skills/security-audit/{advise,validate-findings,validate-coverage-ledger,deps/scan-deps}.cjs`, `references/security-ownership-map/scripts/{run_ownership_map,query_ownership}.py`, `references/prompt-guard/scripts/vendor/{bridgeward-scan,bridgesecurity-scan}.sh`

## Specialist & Gate
- Pair with read-only `security-auditor`; execute applicable gates/scanners, cite exact `file:line` exploit paths, and verify remediation (`exit 0`).
