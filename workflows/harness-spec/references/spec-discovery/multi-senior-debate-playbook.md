# Multi-Senior Debate, Phase Tooling & Real-Life Analogy Playbook

## 1. Multi-Senior Debate Protocol (Pre-Execution)
When designing any non-trivial system, feature, or multi-domain task, never rely on one viewpoint:
- **Architect (`planner`)**: Challenges boundaries, data flow, failure modes, and YAGNI scope.
- **Domain Specialists (`frontend-developer`, `backend-architect`, `database-optimizer`, `devops-automator`)**: Debate concrete trade-offs (latency, state model, bundle/query cost, edge cases).
- **Independent Verifiers (`security-auditor`, `code-reviewer`, `ui-finish-gate-reviewer`)**: Flags IDOR/auth/secret risks, missing evidence, and untestable acceptance criteria.

## 2. Explicit Phase-by-Phase Blueprint Contract
Every phase in `plan.md` MUST list:
1. **Owner Agent**: Specialist role responsible for this phase.
2. **Bound Skills & References**: Exact `skills/<name>/SKILL.md` read before acting.
3. **Tools / Scripts / CLI / `mcp.json`**: Exact commands, scripts, or MCP servers used.
4. **Verification Gate**: Exact deterministic command (`spec-gate.mjs`, `fe-gate.mjs`, `backend-gate.mjs`, `--test`, Playwright) proving `exit 0`.

## 3. Real-Life Analogy -> Technology Operation
Explain each architectural step so a non-coder learns the system intuitively:
- Start with a concrete **everyday real-life analogy** (e.g., restaurant order ticket, bank vault dual-key lock, factory QC inspector).
- Map each part of the analogy 1:1 to the actual **technology component** (Hook, Queue, Database transaction, Gate script).

## 4. Distill Core Lesson
After passing verification, extract 1–3 concise rules into `AGENTS.md` (`## Project Learnings`) and ECC memory (`experiences.jsonl` / `instincts.jsonl`).
