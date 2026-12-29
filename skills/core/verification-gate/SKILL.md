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

## Deep Playbook References
- [`references/superpowers-verification.md`](references/superpowers-verification.md), [`references/100x-engineer-verification.md`](references/100x-engineer-verification.md)

## Done means
- A fresh `exit 0` verification run occurred *after* the last file edit.
