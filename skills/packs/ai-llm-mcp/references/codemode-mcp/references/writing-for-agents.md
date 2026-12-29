# Writing for Agents (Context Load, Pointers & Pruning)

> Attribution: Adapted from `mattpocock/skills` (`writing-for-agents`, `SKILL-MECHANICS.md`, MIT).

## 1. Two Budgets: Context Load vs Cognitive Load

- **Context load**: anything loaded at every turn (`AGENTS.md`, `CLAUDE.md`, model-invoked `SKILL.md` `description:` fields). Every byte steals attention whether it fires or not.
- **Cognitive load**: how many docs or slash commands the human must remember. Spend cognitive load on human judgment checkpoints; pull domain playbooks behind context pointers so context load stays lean.

## 2. Information Hierarchy & Progressive Disclosure

1. **In-file step**: ordered actions executed on every run of the document.
2. **In-file reference**: shared constraints consulted across branches.
3. **Disclosed reference** (`references/*.md`): loaded behind a context pointer *only* when that branch triggers.

A **context pointer** succeeds on wording clarity: front-load the leading word (`design-it-twice`, `tracer bullet`, `red loop`), list one trigger per branch, and keep duplicated identity out of the pointer line.

## 3. Prompt the Positive & Prune No-Ops

- **Avoid elephant negation**: bans ("do NOT do X") summon X into model attention. Prompt the concrete positive target instead, reserving `Never:` lines for behaviors backed by a deterministic hook (`exit 2`).
- **Environment is the source of truth**: read `package.json` scripts, CI files, and `--help` dynamically instead of caching static command tables in `AGENTS.md`.
- **Model-relative no-op test**: delete sentences the model already obeys by default; settle disagreements by running an eval, not debating prose.
