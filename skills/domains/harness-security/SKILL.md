---
name: harness:security
description: Use when auditing AppSec, OWASP Top 20, IDOR/BOLA, auth/session, secrets, webhooks, Cloudflare attack classes, or prompt injection (bảo mật, security, audit, redteam).
user-invocable: true
argument-hint: "<target module, PR, or audit scope>"
---

# `/harness:security` — Deep AppSec & Red-Team Hardening

Invoke for independent security audits, threat modeling, vulnerability hunting, and defensive hardening.

## Verbatim Sub-Skills, Playbooks & Runnable Scripts
- **Cloudflare Security Audit**: [`references/cloudflare-audit/README.md`](references/cloudflare-audit/README.md)
- **Framework Best Practices, Threat Model & Ownership (`openai/skills`)**: [`references/security-best-practices/SKILL.md`](references/security-best-practices/SKILL.md) (10 language/framework guides) | [`references/security-threat-model/SKILL.md`](references/security-threat-model/SKILL.md) | [`references/security-ownership-map/SKILL.md`](references/security-ownership-map/SKILL.md)
- **Claude-Red Methodology & 38 Verbatim AppSec/Fuzzing/Race Skills**: [`references/claude-red/README.md`](references/claude-red/README.md) | [`references/claude-red/MINDMAP.md`](references/claude-red/MINDMAP.md) | `references/claude-red/skills/{web,api,auth,ai,cicd,cloud,container,crypto,exploit-dev,fuzzing,mobile,supply-chain,utility}/*.md`
- **OWASP, Scanning, CTI & Prompt Guard**: [`references/ck-security/SKILL.md`](references/ck-security/SKILL.md) | [`references/security-scan/SKILL.md`](references/security-scan/SKILL.md) | [`references/cti-expert/SKILL.md`](references/cti-expert/SKILL.md) | [`references/owasp-defense/SKILL.md`](references/owasp-defense/SKILL.md) | [`references/prompt-guard/SKILL.md`](references/prompt-guard/SKILL.md) | [`references/centminmod-secure-prompts.md`](references/centminmod-secure-prompts.md)
- **ECC Agentic & Supply-Chain Security (`affaan-m/ECC`)**: [`references/ecc-security/the-security-guide.md`](references/ecc-security/the-security-guide.md) | [`references/ecc-security/agent-security-hardening/SKILL.md`](references/ecc-security/agent-security-hardening/SKILL.md) | [`references/ecc-security/mcp-dependency-review/SKILL.md`](references/ecc-security/mcp-dependency-review/SKILL.md) | [`references/ecc-security/web-perimeter-owasp-2025-audit/SKILL.md`](references/ecc-security/web-perimeter-owasp-2025-audit/SKILL.md) | [`references/ecc-security/operator-approval-loop/SKILL.md`](references/ecc-security/operator-approval-loop/SKILL.md) | `references/ecc-security/{security-bounty-hunter,laravel-security,springboot-security}/SKILL.md` | `references/ecc-security/scripts/scan-supply-chain-iocs.js` (`harness gate security`)
- **Enterprise Network Perimeter & VN Compliance (`TCVN 14423:2026` / `Nghị định 331/2026` / VNeID RAR)**: [`../harness-devops/references/enterprise-network-vn-compliance.md`](../harness-devops/references/enterprise-network-vn-compliance.md) (6-zone VLAN default-deny firewall review, DMZ Nginx IP allowlist, Site-to-Site VPN + `mTLS` `8443`, constant-time `HMAC` webhooks, 12 enterprise controls)
- **Executable Gates & Scanners**: `references/owasp-defense/scripts/security-gate.mjs`, `references/cloudflare-audit/skills/security-audit/{advise,validate-findings,validate-coverage-ledger,deps/scan-deps}.cjs`, `references/security-ownership-map/scripts/{run_ownership_map,query_ownership}.py`, `references/prompt-guard/scripts/vendor/{bridgeward-scan,bridgesecurity-scan}.sh`

## Specialist & Gate
- Pair with read-only `security-auditor`; execute applicable gates/scanners, cite exact `file:line` exploit paths, and verify remediation (`exit 0`).
