# github/spec-kit — Production Playbook & 9-Layer Integration

## 1. 9-Layer System Wiring

| Layer | Artifact / Binding |
|---|---|
| **L1: Rule** | `AGENTS.md` (Cluster 1 — Research, Spec & 5-Persona Planning) |
| **L2: Hook** | `hooks/kit-router.cjs` auto-routes on triggers: spec, đặc tả, thiết kế hệ thống, plan, kiến trúc mới, specify |
| **L3: Skill** | `$HOME/.mykit/skills/spec-discovery/SKILL.md` |
| **L4: Scripts** | `$HOME/.mykit/skills/spec-discovery/scripts/` |
| **L5: References** | `$HOME/.mykit/skills/spec-discovery/references/` |
| **L6: Subagent** | `planner` (verifier: `code-reviewer`) |
| **L7: CLI Binary** | `$HOME/.local/bin/specify` |
| **L8: Harness Gate** | `spec-gate.mjs` & `mykit doctor --matrix` verified |
| **L9: Memory** | Indexed in `~/.mykit/brain` & `~/.mykit/memory` |

## 2. Standard Operating Procedure (SOP)

1. **Detect & Route**: Match user intent against triggers (spec, đặc tả, thiết kế hệ thống, plan, kiến trúc mới, specify).
2. **Inspect Reference Schema**: Read `$HOME/.mykit/skills/spec-discovery/references/spec-kit-cli-reference.md`.
3. **Execute Bound CLI**: Run `$HOME/.local/bin/specify --help` or invoke `node "$HOME/.mykit/skills/spec-discovery/scripts/spec-gate.mjs"`.
4. **Verify Mechanical Gate**: Run `node "$HOME/.mykit/skills/spec-discovery/scripts/vendor/spec-kit/gsd-predicate-audit.cjs"` to confirm zero regressions.
