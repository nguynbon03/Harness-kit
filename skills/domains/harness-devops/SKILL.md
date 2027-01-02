---
name: harness:devops
description: Use when configuring Cloudflare Workers, Docker multi-stage builds, GitHub Actions CI/CD, deployments, or layered .env resolution (devops, deploy, docker, cloudflare, CI/CD).
user-invocable: true
argument-hint: "<deploy, Docker, Cloudflare, or CI/CD task>"
---

# `/harness:devops` — DevOps, Cloudflare Workers, Docker & CI/CD

Invoke for cloud infrastructure, container hardening, Workers bindings, CI/CD pipelines, and zero-downtime releases.

## Verbatim Sub-Skills & Runnable Scripts
- **DevOps & Cloud Infra**: [`references/devops/SKILL.md`](references/devops/SKILL.md)
- **Deployment & Cloudflare/Docker**: [`references/deploy/SKILL.md`](references/deploy/SKILL.md) | [`references/cloudflare-docker-deploy/SKILL.md`](references/cloudflare-docker-deploy/SKILL.md)
- **GitHub Actions CI Triage (`openai/skills`)**: [`references/gh-fix-ci/SKILL.md`](references/gh-fix-ci/SKILL.md)
- **ECC IaC, Rollout & GHA Security (`affaan-m/ECC`)**: [`references/ecc-devops/terraform-patterns/SKILL.md`](references/ecc-devops/terraform-patterns/SKILL.md) | [`references/ecc-devops/deployment-patterns/SKILL.md`](references/ecc-devops/deployment-patterns/SKILL.md) | [`references/ecc-devops/kubernetes-patterns/SKILL.md`](references/ecc-devops/kubernetes-patterns/SKILL.md) | `references/ecc-devops/scripts/validate-workflow-security.js` (`harness gate devops`)
- **Enterprise Network & VN Compliance (`TCVN 14423:2026` / `Nghị định 331/2026` / VNeID RAR)**: [`references/enterprise-network-vn-compliance.md`](references/enterprise-network-vn-compliance.md) (6-zone VLAN topology & Cloud 1:1 map, default-deny firewall matrix, port-opening tickets, Site-to-Site VPN + `mTLS` `8443` / `HMAC` webhooks, 6 contract questions & 12 controls)
- **Executable Scripts & Gates**: `scripts/resolve_env.py`, `references/cloudflare-docker-deploy/scripts/devops-gate.mjs`, `references/gh-fix-ci/scripts/inspect_pr_checks.py`, `references/devops/scripts/{cloudflare_deploy,docker_optimize}.py`

## Specialist & Gate
- Pair with `devops-automator`; execute `devops-gate.mjs` / `inspect_pr_checks.py` / `resolve_env.py` as applicable and verify local build/dry-run `exit 0`.
