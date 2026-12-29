# Clean-Architecture & Hexagonal Ports — Production Playbook & 9-Layer Integration

## 1. 9-Layer System Wiring

| Layer | Artifact / Binding |
|---|---|
| **L1: Rule** | `AGENTS.md` (Cluster 2 — Architecture, Boundaries & Worktree Isolation) |
| **L2: Hook** | `hooks/kit-router.cjs` auto-routes on triggers: controller, action, service, model, clean arch, kiến trúc, laravel, backend, api |
| **L3: Skill** | `$HOME/.mykit/skills/backend-clean-arch/SKILL.md` |
| **L4: Scripts** | `$HOME/.mykit/skills/backend-clean-arch/scripts/` |
| **L5: References** | `$HOME/.mykit/skills/backend-clean-arch/references/` |
| **L6: Subagent** | `backend-architect` (verifier: `code-reviewer`) |
| **L7: CLI Binary** | `node "$HOME/.mykit/skills/backend-clean-arch/scripts/clean-arch-gate.cjs"` |
| **L8: Harness Gate** | `node "$HOME/.mykit/skills/backend-clean-arch/scripts/backend-gate.mjs"` & `mykit verify` |
| **L9: Memory** | Indexed in `$HOME/.mykit/memory/` & `$HOME/.mykit/brain/{staging,canon}/` |

## 2. Standard Operating Procedure (SOP)

1. **Detect & Route**: Match user intent against triggers (controller, action, service, model, clean arch, kiến trúc, laravel, backend, api).
2. **Inspect Reference Schema**: Read `$HOME/.mykit/skills/backend-clean-arch/references/clean-architecture-playbook.md` and recall prior boundary decisions via `mykit memory recall "clean arch"`.
3. **Execute Bound Scripts**: Invoke `node "$HOME/.mykit/skills/backend-clean-arch/scripts/backend-gate.mjs" <dir>`.
4. **Verify Mechanical Gate**: Run `node "$HOME/.mykit/skills/backend-clean-arch/scripts/clean-arch-gate.cjs" <dir>` to confirm zero architectural boundary regressions (`exit 0`).
