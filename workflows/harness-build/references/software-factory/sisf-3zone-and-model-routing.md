# SISF 3-Zone Closed-Loop Software Factory & Multi-Model Escalation

> Distilled from `bestagentkits/sisf` (Go 1.25 Decision Brief), `AgentKit v3` (`Foundation vs Personal Overlay`), and Goon Nguyen's Cloud Agent workflow.

## 1. Three Zones Inside One Deployment (`factory_id`)
1. **Zone 1 · Application**: User-facing Webapp, REST API, MCP, and WebMCP emitting normalized OpenTelemetry traces, logs, and user feedback.
2. **Zone 2 · Agent Factory**: Dispatcher with **lease fencing** (prevents two workers trampling one issue), isolated git worktrees/sandboxes, coding executors (Claude Code, Codex, Pi, DeepSeek/OpenCode, TOSE), and an **Independent QA Judge** (`Hunter != Verifier`).
3. **Zone 3 · Control Plane**: SSO/RBAC (`GitHub App repo installation` != `user OIDC login`), signed Owner approvals, Decision Layer (`System One`), budget metering, and **Trusted Release Supervisor** with canary + automatic **Last Known Good (`LKG`)** rollback.

## 2. Five Non-Negotiable Factory Invariants
1. **Trusted Control Surface Lock**: An agent candidate may improve application or factory code, **NEVER** `REVIEW.md`, `DECISIONS.md`, QA baselines, signing keys, or rollback thresholds in the same PR.
2. **Hard Gates Outrank LLM Scores**: An LLM QA score of `98/100` never overrides a failing deterministic test, linter, or security gate.
3. **No Metrics or No Rollback = Hold**: Never auto-publish if post-deploy health probes or LKG rollback paths are missing. Close issues ONLY when `observedRevision` is healthy in production.
4. **Foundation vs Personal Skill Overlay**: Keep upstream skills content-addressed (SHA-256) and store personal customizations in a separate overlay/instinct layer so updates never wipe local tuning.
5. **Run-Cheap-First & State-Boundary Model Switching**:
   - Triage/scout/read-only subagents -> fast/cheap model; well-scoped `SoW` coding -> mid/cloud workhorse; complex architecture, UI taste, or stuck root-cause -> frontier model (Claude Opus/Fable).
   - **Never swap models mid-turn** (destroys prompt cache). Switch ONLY at state boundaries by passing a compact **Handoff Packet** (`SoW + DoD + Decisions + Verified Evidence`), never raw chat history.
