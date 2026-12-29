---
name: pack-devops-cloud
description: DevOps & Cloud pack with full ClaudeKit DevOps & Deploy playbooks, Cloudflare Workers/Docker multi-stage scripts, and 7-tier resolve_env.py (52 files).
---

# Domain Pack: DevOps, Cloudflare & Cloud Deploy (52 Files)

Enable via `harness pack enable devops-cloud` for Cloudflare Workers, Docker containers, CI/CD workflows, and safe zero-downtime releases.

## Absorbed Verbatim Playbooks & Scripts
- **DevOps & Cloud Infra**: [`references/devops/SKILL.md`](references/devops/SKILL.md)
- **Deployment Workflows**: [`references/deploy/SKILL.md`](references/deploy/SKILL.md) | [`references/cloudflare-docker-deploy/SKILL.md`](references/cloudflare-docker-deploy/SKILL.md)
- **7-Tier `.env` Resolver**: `scripts/resolve_env.py`

## Done means
- Build/deploy checks exit `0`, zero secrets leak into images/logs, and rollback path is verified.
