---
name: pack-devops-cloud
description: DevOps & cloud pack for Cloudflare Workers, Docker multi-stage builds, CI/CD workflows, and safe zero-downtime deploys.
---

# Domain Pack: DevOps & Cloud

Enable via `harness pack enable devops-cloud` when deploying Workers, containers, or CI/CD pipelines.

## Focus Areas
1. **Cloudflare Workers**: Clean `wrangler.jsonc`, typed bindings (D1/KV/R2/DO), local dev verification before production deploy.
2. **Containers**: Minimal multi-stage Dockerfiles, non-root runtime user, pinned base images, explicit `.dockerignore`.
3. **Safe Ship**: Pre-deploy health checks, secret injection via env/platform secrets (never baked in), and documented rollback steps.

## Done means
- Build/deploy dry-run or staging verification exits `0` with zero secrets in artifacts.
