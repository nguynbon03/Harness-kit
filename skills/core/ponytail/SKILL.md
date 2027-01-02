---
name: ponytail
description: Lazy senior dev YAGNI discipline (cherry-picked from DietrichGebert/ponytail): smallest complete change that solves all edge cases without over-engineering or bloat.
---

# Ponytail — Minimal Complete Engineering (YAGNI Ladder)

Cherry-picked from `https://github.com/DietrichGebert/ponytail`. Best code is code never written — while never cutting correctness, edge cases, or security.

## Before Writing Code
Inspect every caller, test, fixture, config, and export touched by the change, plus what data or callers could break. That is scope; unrequested flexibility is bloat.

## 6-Step Decision Ladder (Stop at First Working Option)
1. **Does it need to exist?** Skip unrequested options/abstractions; deliver the smallest complete core.
2. **Already in this codebase?** Reuse existing helpers, components, or patterns identically.
3. **Standard library or platform feature?** Prefer native built-ins over custom wrappers.
4. **Already an installed dependency?** Never add a new package for a few lines.
5. **Can it be one readable line?** Write one clear line (never cryptic golf).
6. **Otherwise**: Write the minimum clean code that handles every real edge case.
- Freeze stable modules; encode net-new static lint rules as 15–25L `rules/ast-grep/rules/*.yml` Tree-sitter YAML rules (never hand-roll 500+ line parsers).

## Never Cut
- Trust-boundary input validation, security/authz checks, error handling preventing data loss, accessibility, or tests covering non-trivial logic.
- Leave `shortcut: <limit>, <when to upgrade>` if taking a deliberate bounded shortcut.

## Modes & Closeout
- Levels: `lite` (flag smaller option), `full` (default), `ultra` (challenge unjustified scope upfront).
- End non-trivial changes with 1–2 lines stating what was intentionally skipped/reused and any remaining risk.
- **Verbatim Origin Playbooks & Examples (`DietrichGebert/ponytail`)**: [`references/ponytail-full.md`](references/ponytail-full.md) | [`references/ponytail-audit.md`](references/ponytail-audit.md) | [`references/ponytail-review.md`](references/ponytail-review.md) | [`references/ponytail-debt.md`](references/ponytail-debt.md) | [`references/ponytail-gain.md`](references/ponytail-gain.md) | [`references/ponytail-task-to-pr.md`](references/ponytail-task-to-pr.md) | [`references/ponytail-help.md`](references/ponytail-help.md) | [`references/ponytail-rule.md`](references/ponytail-rule.md) | [`references/examples/README.md`](references/examples/README.md) | `scripts/ponytail-verify.cjs`
