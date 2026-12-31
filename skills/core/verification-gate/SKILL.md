---
name: verification-gate
description: Evidence-before-claims completion gate requiring fresh exit-0 command proof before declaring work done.
---

# Verification Gate

Use before claiming any implementation, fix, refactor, or config change is complete.

## Steps
1. **Identify the proof command**: Pick the real test, typecheck, linter, build, or CLI check that exercises the changed behavior.
2. **Run fresh after the final edit**: Execute the command and inspect full stdout, stderr, and exit code.
3. **Report raw truth**: State the exact command, exit code, and any remaining warnings or untested areas. If it fails, fix all reported errors and re-run.

## Deep Playbook References & Verification Scripts
- [`references/superpowers-verification.md`](references/superpowers-verification.md), [`references/100x-engineer-verification.md`](references/100x-engineer-verification.md)
- **Full 100x Engineer Suite (`DeadInternetStudios/100x-engineer-skill`)**: [`references/100x/SKILL.md`](references/100x/SKILL.md) | [`references/100x/verification.md`](references/100x/verification.md) | 34 playbooks in `references/100x/references/` | 13 modes in `references/100x/modes/` | 6 zero-dep checkers in `references/100x/assets/` (`property-checker.mjs`, `asset-check.mjs`, `fresh-data-check.mjs`, `money-checks.test.mjs`, `economy-simulator.mjs`).
- **Project-Local Verification, Formal Verification & Benchmark Vetting (`cursor/plugins` `pstack` + `poteto/verification-skill-example`)**: [`references/pstack/create-verification-skill/SKILL.md`](references/pstack/create-verification-skill/SKILL.md) | [`references/pstack/maintain-verification-skill/SKILL.md`](references/pstack/maintain-verification-skill/SKILL.md) | [`references/pstack/create-formal-verification-skill/SKILL.md`](references/pstack/create-formal-verification-skill/SKILL.md) | [`references/pstack/maintain-formal-verification-skill/SKILL.md`](references/pstack/maintain-formal-verification-skill/SKILL.md) | [`references/pstack/benchmark-checklist/SKILL.md`](references/pstack/benchmark-checklist/SKILL.md) | **35-Feature Map Blueprint**: [`references/verification-skill-example/README.md`](references/verification-skill-example/README.md) ([`verify-atlas/SKILL.md`](references/verification-skill-example/verify-atlas/SKILL.md)) | **Deterministic Agent-Memory Hygiene Gate**: `harness script run pstack-hygiene-gate` (`scripts/pstack-hygiene-gate.mjs`).

## Done means
- A fresh `exit 0` verification run occurred *after* the last file edit.
