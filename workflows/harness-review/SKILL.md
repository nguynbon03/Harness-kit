---
name: harness:review
description: Independent multi-axis diff audit (Spec + Standards + Security + Anti-Churn) combining Matt Pocock code-review, gstack review, Superpowers review, and PR review-thread triage.
user-invocable: true
argument-hint: "[base-ref or branch]"
---

# `/harness:review` — Independent Multi-Layer Diff Audit (`Hunter != Verifier`)

Use after `/harness:build` or `/harness:fix` and before `/harness:ship`.

## Verbatim Playbooks & Scripts
- **Two-axis review (Spec + Standards)**: [`references/matt-code-review.md`](references/matt-code-review.md)
- **Production staff-engineer review**: [`references/gstack-review.md`](references/gstack-review.md)
- **Requesting & receiving review**: [`references/superpowers-requesting-review.md`](references/superpowers-requesting-review.md), [`references/superpowers-receiving-review.md`](references/superpowers-receiving-review.md)
- **Anti-churn, OCR & 8-stage ThinkRail review**: [`references/claudekit-anti-churn-rules.md`](references/claudekit-anti-churn-rules.md), [`references/open-code-review/SKILL.md`](references/open-code-review/SKILL.md) (`scripts/review_pr.py`, `open-code-review-delegate/SKILL.md`, `prompts/`), [`references/thinkrail-reviewing-a-pr/SKILL.md`](references/thinkrail-reviewing-a-pr/SKILL.md), [`references/anti-pattern-czar.md`](references/anti-pattern-czar.md), [`references/claudekit-code-simplifier.md`](references/claudekit-code-simplifier.md)
- **Structured checklist & complexity diff (`luongnv89/claude-howto`)**: [`references/claude-howto-review/SKILL.md`](references/claude-howto-review/SKILL.md) (`scripts/{analyze-metrics,compare-complexity}.py`), [`references/claude-howto-review/review-checklist.md`](references/claude-howto-review/review-checklist.md), [`references/claude-howto-review/finding-template.md`](references/claude-howto-review/finding-template.md)
- **GitHub PR review-thread triage (`openai/skills`)**: [`references/gh-address-comments/SKILL.md`](references/gh-address-comments/SKILL.md) + `python3 workflows/harness-review/references/gh-address-comments/scripts/fetch_comments.py`
- **ECC Dual-Review & Specialized Lenses (`affaan-m/ECC`)**: [`references/ecc-review/santa-method/SKILL.md`](references/ecc-review/santa-method/SKILL.md) | [`references/ecc-lenses/silent-failure-hunter.md`](references/ecc-lenses/silent-failure-hunter.md) | [`references/ecc-lenses/pr-test-analyzer.md`](references/ecc-lenses/pr-test-analyzer.md) | [`references/ecc-lenses/type-design-analyzer.md`](references/ecc-lenses/type-design-analyzer.md) | [`references/ecc-lenses/performance-optimizer.md`](references/ecc-lenses/performance-optimizer.md) | [`references/ecc-lenses/comment-analyzer.md`](references/ecc-lenses/comment-analyzer.md) | [`references/ecc-lenses/gan-evaluator.md`](references/ecc-lenses/gan-evaluator.md)
- **Empirical blast-radius, run-proven adversarial review & comment purge (`cursor/plugins` `pstack`)**: [`references/pstack/blast-radius/SKILL.md`](references/pstack/blast-radius/SKILL.md) | [`references/pstack/interrogate/SKILL.md`](references/pstack/interrogate/SKILL.md) | [`references/pstack/no-comments/SKILL.md`](references/pstack/no-comments/SKILL.md) ([`agents/comment-sicko.md`](references/pstack/agents/comment-sicko.md))

## Steps
1. **Collect real diff & PR threads**: Inspect `git status`, `git diff`, originating spec/plan, and live PR review threads via `fetch_comments.py` when on an open PR.
2. **Dispatch independent read-only reviewers in parallel**:
   - `code-reviewer`: Spec fidelity, edge cases, concurrency, error paths, test quality.
   - `security-auditor`: OWASP, authz/IDOR, secrets, shell/SQL injection, webhooks.
   - `ui-qa`: Live browser verification if UI/frontend changed.
3. **Rank findings**: Order by `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` with exact `file:line` and concrete minimal fix.

## Done means
- Zero unresolved `CRITICAL` or `HIGH` defects remain, verified by fresh `exit 0` tests after fixes.
