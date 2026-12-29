# OpenAI Symphony & MyKit Eval Harness (`code-review-eval`) — Production Playbook & 9-Layer Integration

## 1. 9-Layer System Wiring

| Layer | Artifact / Binding |
|---|---|
| **L1: Rule** | `AGENTS.md` (Claim & Evidence Discipline + Hunter != Verifier) |
| **L2: Hook** | `hooks/kit-router.cjs` auto-routes on triggers: eval-harness, pass@k, code-review, ocr |
| **L3: Skill** | `$HOME/.mykit/skills/code-review-eval/SKILL.md` |
| **L4: Scripts** | `$HOME/.mykit/skills/code-review-eval/scripts/eval-check.mjs` |
| **L5: References** | `$HOME/.mykit/skills/code-review-eval/references/` |
| **L6: Subagent** | `code-reviewer` |
| **L7: CLI Binary** | `mykit verify` & `mykit run -- <cmd>` |
| **L8: Harness Gate** | `node "$HOME/.mykit/skills/code-review-eval/scripts/eval-check.mjs"` & `mykit doctor --matrix` |
| **L9: Memory** | Indexed in `$HOME/.mykit/memory/` & `$HOME/.mykit/brain/{staging,canon}/` |

## 2. Standard Operating Procedure (SOP)

1. **Detect & Route**: Match user intent against triggers (`eval-harness`, `pass@k`, `code-review`, `ocr`).
2. **Inspect Reference Schema**: Read `$HOME/.mykit/skills/code-review-eval/references/eval-harness-production-playbook.md` and check `mykit memory recall "eval harness"`.
3. **Execute Bound CLI**: Run `node "$HOME/.mykit/skills/code-review-eval/scripts/eval-check.mjs"` or `mykit verify`.
4. **Verify Mechanical Gate**: Confirm `eval-check.mjs` exits `0` with zero regressions before declaring review completion.
