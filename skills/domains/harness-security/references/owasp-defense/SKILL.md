---
name: security-owasp-defense
description: OWASP Top 20, IDOR/BOLA authorization, row locking, and findings validation. Use when securing auth, payments, APIs, or secrets. Not for CSS layout styling.
layer: skill
kit: security-kit
trigger_keywords: security, owasp, pentest, audit, auth, jwt, oauth, xss, sqli, csrf, idor, bola, rbac, secret, bảo mật
user-invocable: false
---

# `security-owasp-defense`

> Department: `security-kit` | OWASP Top 20 web/auth/API defenses, object-level anti-IDOR/BOLA ownership predicates, mass-assignment prevention, and schema-validated security findings.

## Inputs
- Target auth/API/billing controllers, ORM queries, `.env.example`, Dependabot/code-scanning alerts, or structured `findings.json` plus `_ai/tasks/TASK-XX/spec.md` and `_ai/HANDOFF.md`.

## References
| Reference | When to read |
| :--- | :--- |
| [Web, Auth & API Top 20 Playbooks](references/web-auth-api-top20-playbooks.md) | Auditing or patching SQLi/JSONB injection, SSRF, XSS, JWT/OAuth flaws, IDOR/BOLA, mass assignment, or race conditions with CVSS v3.1 baselines. |
| [OWASP Agentic Security Scars (2026)](references/community-scars-2026.md) | Defending against indirect prompt injection, excessive agent agency, and concurrent financial race conditions. |
| [Purple-Team Audit CLI Reference](references/claude-red-audit-cli-reference.md) | Structuring offensive-to-defensive purple-team checklists across web, auth, and API surfaces. |

## Procedure
1. Look: Recall prior repo security findings via `mykit memory recall "owasp idor security"` and `~/.mykit/brain/canon/`, trace auth middleware and controller call graphs with `serena` (`find_symbol`, `find_referencing_symbols`) and `github` MCP (`list_dependabot_alerts`, `list_code_scanning_alerts`), and open [Web, Auth & API Top 20 Playbooks](references/web-auth-api-top20-playbooks.md).
2. Enforce object-level ownership (Anti-IDOR/BOLA): Scope every read, update, and delete query by authenticated principal predicates (`WHERE id = $1 AND workspace_id = $2`) rather than trusting URL/body resource IDs alone.
3. Lock DTO allowlists & query parameterization: Bind explicit field allowlists on User, Wallet, Account, and Subscription writes (eliminating `$guarded = []`, `Object.assign(entity, req.body)`, and `prisma.*.update({ data: req.body })`), enforce prepared statements + allowlisted `ORDER BY` identifiers, and apply context-aware XSS output encoding.
4. Validate findings & paid-AI toggles: Format audit findings with concrete entrypoint->sink traces (`confirmed` vs `needs_validation`) validated via `scripts/vendor/validate-findings.cjs` against `scripts/vendor/report-schema.json`, and include a `MOCK_AI` toggle in `.env.example` whenever paid LLM SDKs appear.
5. Separate audit from patch verification (`Hunter != Verifier`): `security-auditor` conducts read-only hunting (`backend-architect` implements fixes); `code-reviewer` independently verifies remediation diffs.
6. Verify: Run `node "$HOME/.mykit/skills/security-owasp-defense/scripts/security-gate.mjs" <target-dir>` (and `node "$HOME/.mykit/skills/security-owasp-defense/scripts/vendor/validate-findings.cjs" <findings.json>` when emitting audit JSON). Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| :--- | :--- |
| Fetching records solely by `req.params.id` without tenant/owner predicates | Exposes cross-tenant IDOR/BOLA data leaks; always scope queries by authenticated `user_id` or `workspace_id`. |
| Passing raw `req.body` or `$guarded = []` into User/Wallet/Subscription models | Enables privilege escalation and balance tampering; always validate through explicit Zod/DTO field allowlists. |
| String-interpolating SQL, `$queryRawUnsafe`, or dynamic `ORDER BY` columns | Opens Critical CWE-89 SQL/JSONB injection; always use parameterized queries and strict `Set` allowlists for sort keys. |
| Reporting speculative vulnerabilities without `entrypoint -> sink` source traces | Floods teams with unactionable noise; always prove boundary failure in code and validate JSON reports via `scripts/vendor/validate-findings.cjs`. |

## Done means
- [ ] Every audited or modified endpoint enforces authenticated object-level (`user_id` / `workspace_id`) authorization predicates.
- [ ] Model mutations use explicit DTO allowlists and parameterized queries with zero hardcoded secrets or unsafe `eval()` sinks.
- [ ] Structured security audit outputs conform to `scripts/vendor/report-schema.json` via `scripts/vendor/validate-findings.cjs`.
- [ ] `node "$HOME/.mykit/skills/security-owasp-defense/scripts/security-gate.mjs" <target-dir>` exited `0` after the final edit.

## Guard
- Alone: Runs static AST/code audits, checks `github` security advisories, validates findings JSON, and executes `scripts/security-gate.mjs`.
- Asks first: Before running active exploit probes against live environments, rotating production secrets, or altering RBAC schemas.
- Never: Run offensive payloads against external or production hosts, commit live credentials, or claim secure before `scripts/security-gate.mjs` exits `0`.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/security-owasp-defense/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/security-kit` so agents compose multiple skills.
