---
name: harness:devops
description: Use when configuring Cloudflare Workers, Docker multi-stage builds, GitHub Actions CI/CD, deployments, or layered .env resolution (devops, deploy, docker, cloudflare, CI/CD).
user-invocable: true
argument-hint: "<deploy, Docker, Cloudflare, or CI/CD task>"
---

# `/harness:devops` — DevOps, Cloudflare Workers, Docker & CI/CD (51 Files)

Invoke for cloud infrastructure, container hardening, Workers bindings, CI/CD pipelines, and zero-downtime releases.

## Verbatim Sub-Skills & Scripts
- **DevOps & Cloud Infra**: [`references/devops/SKILL.md`](references/devops/SKILL.md)
- **Deployment & Cloudflare/Docker**: [`references/deploy/SKILL.md`](references/deploy/SKILL.md) | [`references/cloudflare-docker-deploy/SKILL.md`](references/cloudflare-docker-deploy/SKILL.md)
- **7-Tier `.env` Resolver**: `scripts/resolve_env.py`

## Specialist & Gate
- Pair with `devops-automator`; verify local build/dry-run `exit 0`, zero leaked secrets, and documented rollback steps.
