---
name: devops-deploy
description: Docker optimization, Cloudflare deployment, Windmill DAG flows, and Colab GPU setup. Use when shipping containers or automating workflows. Not for React component CSS.
layer: skill
kit: devops-rea-kit
trigger_keywords: docker, deploy, ci/cd, github actions, tunnel, cloudflared, systemd, windmill, colab, gpu, triển khai
user-invocable: false
---

# `devops-deploy`

> Department: `devops-rea-kit` | Owner: `devops-automator` | Verifier: `security-auditor` (`Hunter != Verifier`).

## Inputs
- Target Dockerfiles, Cloudflare Worker/Wrangler configs, Windmill DAG scripts, or CI/CD pipeline files.
- Active task contract from `_ai/tasks/TASK-XX/spec.md` and session context in `_ai/HANDOFF.md` when present.

## References
| Reference | When to read |
| --- | --- |
| [Windmill CLI Agent Instructions](references/AGENTS.wmill.md) | Authoring, syncing, and validating Windmill scripts, flows, and DAG schedules |
| [Colab File Management](references/03_file_management.md) | Managing `ls`, `rm`, `upload`, `download`, and `edit` operations on Colab GPU runtimes |
| [Colab SSH Access](references/06_ssh_access.md) | Setting up `colab ssh` SSH-over-WebSocket runtime access safely |

## Procedure
1. Look: Check `~/.mykit/brain/canon/` (or `mykit memory recall "devops-deploy"`) for past infra/ISP scars, inspect existing Docker/CI/Wrangler configs with `rg -n`, and open only the matching files in `## References`.
2. Harden container builds: use multi-stage Dockerfiles, pin base image digests, prune build toolchains from the runtime stage, run as a non-root UID, and inject secrets strictly at runtime (zero `.env` or SSH keys in image layers or CI logs).
3. Enforce edge and regional reachability: keep Cloudflare Worker bundles `<10MB` (offloading large static assets to R2) and verify TLS/ECH reachability across local ISPs (including VNPT TLS scars).
4. Wire `/healthz` readiness probes before traffic cutover and document a 1-command rollback to the Last-Known-Good (LKG) artifact or deployment revision.
5. Hand off infra/CI/Docker diffs to `security-auditor` (or `code-reviewer`) for secret-leak and least-privilege verification (`Hunter != Verifier`).
6. Run `node "$HOME/.mykit/skills/devops-deploy/scripts/devops-gate.mjs"`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| --- | --- |
| Running production Docker containers as `root` with unpinned `:latest` tags | Widens container-escape blast radius and breaks reproducibility; pin image digests and switch to a non-root `USER`. |
| Baking `.env` files, API keys, or SSH keys into Docker layers or CI echo logs | Permanently exposes credentials in image history; mount runtime secrets via vault/platform env bindings instead. |
| Shipping >10MB Cloudflare Worker bundles or skipping `/healthz` gates | Fails Worker upload limits or routes traffic to broken instances; offload assets to R2 and gate cutover on `/healthz`. |
| Deploying without a tested 1-command rollback to LKG | Turns minor regressions into prolonged outages; retain tagged LKG images/revisions and verify rollback steps upfront. |

## Done means
- [ ] Dockerfiles use multi-stage builds, pinned base images, non-root runtime UIDs, and zero baked secrets.
- [ ] Edge/Cloudflare deployments stay `<10MB` (assets offloaded to R2) with `/healthz` readiness checks and a 1-command LKG rollback path.
- [ ] Independent review by `security-auditor` confirms zero secret leakage or overly permissive IAM/CI permissions.
- [ ] `node "$HOME/.mykit/skills/devops-deploy/scripts/devops-gate.mjs"` exited `0` after the final edit.

## Guard
- Alone: Reads local references, edits Docker/CI/Windmill configs, runs dry-run builds, and executes `scripts/devops-gate.mjs`.
- Asks first: Before pushing production deploys, rotating live DNS/TLS records, destroying cloud volumes, or altering live IAM policies.
- Never: Commit `.env`/private keys into Dockerfiles or git, deploy without a rollback target, or claim verified before running `devops-gate.mjs` after the last edit.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/devops-deploy/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/devops-rea-kit` so agents compose multiple skills.
