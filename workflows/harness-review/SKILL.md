---
name: harness:review
description: Independent multi-axis diff audit (Spec + Standards + Security + Anti-Churn) combining Matt Pocock code-review, gstack review, Superpowers review, and ClaudeKit anti-churn rules.
user-invocable: true
argument-hint: "[base-ref or branch]"
---

# `/harness:review` — Independent Multi-Layer Diff Audit (`Hunter != Verifier`)

Use after `/harness:build` or `/harness:fix` and before `/harness:ship`.

## Verbatim Playbooks
- **Two-axis review (Spec + Standards)**: [`references/matt-code-review.md`](references/matt-code-review.md)
- **Production staff-engineer review**: [`references/gstack-review.md`](references/gstack-review.md)
- **Requesting & receiving review**: [`references/superpowers-requesting-review.md`](references/superpowers-requesting-review.md), [`references/superpowers-receiving-review.md`](references/superpowers-receiving-review.md)
- **Anti-churn governance rules**: [`references/claudekit-anti-churn-rules.md`](references/claudekit-anti-churn-rules.md)
- **Structured checklist & finding template (`luongnv89/claude-howto`)**: [`references/claude-howto-review/review-checklist.md`](references/claude-howto-review/review-checklist.md), [`references/claude-howto-review/finding-template.md`](references/claude-howto-review/finding-template.md)

## Steps
1. **Collect real diff**: Inspect `git status` and `git diff` plus originating spec/plan.
2. **Dispatch independent read-only reviewers in parallel**:
   - `code-reviewer`: Spec fidelity, edge cases, concurrency, error paths, test quality.
   - `security-auditor`: OWASP, authz/IDOR, secrets, shell/SQL injection, webhooks.
   - `ui-qa`: Live browser verification if UI/frontend changed.
3. **Rank findings**: Order by `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` with exact `file:line` and concrete minimal fix.

## Done means
- Zero unresolved `CRITICAL` or `HIGH` defects remain, verified by fresh `exit 0` tests after fixes.
