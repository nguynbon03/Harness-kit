---
name: writing-for-agents
description: Authoring lean skills, AGENTS.md, CLAUDE.md, semantic prompt compression, and runtime harness gotchas without context rot or bloat.
---

# Writing for Agents

Use when creating or editing skills, workflows, agent prompts, or `AGENTS.md`/`CLAUDE.md`.

## Principles
1. **Respect two budgets**: Always-loaded text (`AGENTS.md`, model-invoked skill descriptions) spends *context load* every turn. User-invoked commands (`disable-model-invocation: true`) spend zero context load.
2. **Front-load context pointers**: Put the leading trigger word first, one trigger per distinct branch, no synonym padding.
3. **Progressive disclosure**: Keep `SKILL.md` focused on ordered steps and completion criteria (<= 80 lines); push branch-specific details into sibling `references/` files behind clear pointers.
4. **Prompt the positive**: State the exact desired behavior directly; reserve prohibitions for hard safety boundaries paired with the safe alternative.
5. **Single source of truth**: Keep each rule in one file and let the environment (`package.json`, `--help`, directory tree) answer lookup facts.

## Deep Playbook References
- [`references/matt-writing-for-agents.md`](references/matt-writing-for-agents.md), [`references/matt-skill-mechanics.md`](references/matt-skill-mechanics.md), [`references/superpowers-writing-skills.md`](references/superpowers-writing-skills.md) (`scripts/render-graphs.js`, `references/CLAUDE_MD_TESTING.md`), [`references/openai-skill-creator/SKILL.md`](references/openai-skill-creator/SKILL.md), [`references/matt-perfect-docs/SKILL.md`](references/matt-perfect-docs/SKILL.md)
- [`references/claude-howto-claude-md.md`](references/claude-howto-claude-md.md) | [`references/doc-generator/SKILL.md`](references/doc-generator/SKILL.md) | [`references/claude-howto-clean-code-rules.md`](references/claude-howto-clean-code-rules.md) | [`references/claude-mem-mode-creator/SKILL.md`](references/claude-mem-mode-creator/SKILL.md)
- [`references/centminmod-core-rules.md`](references/centminmod-core-rules.md) | [`references/centminmod-cleanup-context.md`](references/centminmod-cleanup-context.md) | [`references/centminmod-claude-docs-consultant/SKILL.md`](references/centminmod-claude-docs-consultant/SKILL.md)
- **Prompt Engineering & Compression (`can1357/oh-my-pi`)**: [`references/omp-prompt-engineering/system-prompts.md`](references/omp-prompt-engineering/system-prompts.md), [`references/omp-prompt-engineering/small-models.md`](references/omp-prompt-engineering/small-models.md), [`references/omp-prompt-engineering/semantic-compression.md`](references/omp-prompt-engineering/semantic-compression.md), [`references/omp-prompt-engineering/tool-prompt-optimization.md`](references/omp-prompt-engineering/tool-prompt-optimization.md) (`scripts/probe*.ts`, `commands/`, `robo/`, `docs/`, `edit-prompts/`).
- **Harness Runtime Gotchas (`walkinglabs/learn-harness-engineering`)**: [`references/harness-runtime-gotchas/SKILL.md`](references/harness-runtime-gotchas/SKILL.md), [`references/harness-runtime-gotchas/gotchas.md`](references/harness-runtime-gotchas/gotchas.md), [`references/harness-runtime-gotchas/tool-registry-pattern.md`](references/harness-runtime-gotchas/tool-registry-pattern.md), [`references/harness-runtime-gotchas/lifecycle-bootstrap-pattern.md`](references/harness-runtime-gotchas/lifecycle-bootstrap-pattern.md).
- **ECC Guides, Compliance & Governance (`affaan-m/ECC`)**: [`references/ecc-guides/the-shortform-guide.md`](references/ecc-guides/the-shortform-guide.md) | [`references/ecc-guides/the-longform-guide.md`](references/ecc-guides/the-longform-guide.md) | [`references/ecc-guides/MCP-CONNECTOR-POLICY.md`](references/ecc-guides/MCP-CONNECTOR-POLICY.md) | [`references/ecc-guides/docs-governance/SKILL.md`](references/ecc-guides/docs-governance/SKILL.md) (`scripts/audit-docs.py`) | [`references/ecc-guides/skill-comply/SKILL.md`](references/ecc-guides/skill-comply/SKILL.md) | [`references/ecc-guides/skill-stocktake/SKILL.md`](references/ecc-guides/skill-stocktake/SKILL.md) | [`references/ecc-guides/rules-distill/SKILL.md`](references/ecc-guides/rules-distill/SKILL.md).
- **Prose Ablation, Technical Writing & Field Guide (`cursor/plugins` `pstack`)**: [`references/pstack/no-prose/SKILL.md`](references/pstack/no-prose/SKILL.md) (4-step prose audit + blinded A/B/C ablation) | [`references/pstack/technical-writing/SKILL.md`](references/pstack/technical-writing/SKILL.md) | [`references/pstack/poteto-help/references/prompting.md`](references/pstack/poteto-help/references/prompting.md) | [`references/pstack/poteto-help/references/recipes.md`](references/pstack/poteto-help/references/recipes.md) | [`references/pstack/docs/guide/README.md`](references/pstack/docs/guide/README.md) (10 chapters).

## Done means
- File is concise, non-duplicative, uses harness-agnostic actions, and ends with a binary `Done means` check.
