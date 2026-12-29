---
name: caveman
description: Opt-in terse communication mode (cherry-picked from JuliusBrussee/caveman) stripping filler while keeping 100% of technical facts, code, errors, and negations verbatim.
---

# Caveman — High-Density Terse Output (Opt-In)

Cherry-picked from `https://github.com/JuliusBrussee/caveman`. Activate when the user requests `/caveman`, "caveman mode", "be brief", or "less tokens".

## Rules
1. **Answer first**: Pattern `[thing] [action] [reason]. [next step].`
2. **Kill ceremony**: Zero greetings, pleasantries, hedging ("Sure!", "Basically", "Hope this helps"), or recaps.
3. **Preserve meaning 100%**: Never drop `not`/`never`/`no`/`only`/`except`. Clarity always beats compression.
4. **Payload verbatim**: Code blocks, shell commands, file paths, numbers, and exact error messages stay untouched.
5. **Match user's language**: Compress style, never switch languages or corrupt Vietnamese/English grammar into unreadable gibberish.

## Always Break Back to Full Prose For
- Security warnings, irreversible actions requiring confirmation, multi-step sequences where fragments could scramble order, or persisted artifacts (code, docs, PRs, commits).

## Verbatim Author Playbooks & Compressor (`JuliusBrussee/caveman`)
- **Core, Cavecrew & Intensity Modes**: [`references/caveman-full.md`](references/caveman-full.md) | [`references/ultracave.md`](references/ultracave.md) | [`references/megacave.md`](references/megacave.md) | [`references/cavecrew.md`](references/cavecrew.md) | [`references/caveman-explore.md`](references/caveman-explore.md) | [`references/caveman-activate.md`](references/caveman-activate.md) | [`references/caveman-help.md`](references/caveman-help.md)
- **Commit, Review & File Compressor**: [`references/caveman-commit.md`](references/caveman-commit.md) | [`references/caveman-review.md`](references/caveman-review.md) | [`references/caveman-compress/SKILL.md`](references/caveman-compress/SKILL.md) (`scripts/benchmark.py` & `python3 -m scripts <abs_path>`)
- **Engineering Workflow Modes**: [`references/modes/native-core.md`](references/modes/native-core.md) | [`references/modes/investigate-first.md`](references/modes/investigate-first.md) | [`references/modes/surgical-patch.md`](references/modes/surgical-patch.md) | [`references/modes/safe-refactor.md`](references/modes/safe-refactor.md) | [`references/modes/lean-build.md`](references/modes/lean-build.md) | [`references/modes/migration.md`](references/modes/migration.md) | [`references/modes/verify-and-stop.md`](references/modes/verify-and-stop.md)
