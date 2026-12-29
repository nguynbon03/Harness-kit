---
name: harness:retro
description: Session retrospective converting agent friction into cost-ordered rules, checks, or skill upgrades (Matt Pocock retro + gstack retro + Harness2 refinement).
user-invocable: true
disable-model-invocation: true
argument-hint: "[focus area]"
---

# `/harness:retro` — Session Friction to Cost-Ordered Deterministic Upgrades

Use after finishing a tricky session to permanently improve the agent environment without bloating always-on context.

## Verbatim Playbooks
- **Environment-over-code retro**: [`references/matt-retro.md`](references/matt-retro.md)
- **Engineering velocity & team retro**: [`references/gstack-retro.md`](references/gstack-retro.md)
- **Session diagnosis & redaction audit (`obra/superpowers`)**: [`references/superpowers-diagnosing/SKILL.md`](references/superpowers-diagnosing/SKILL.md)
- **Cost-ordered lever ladder, `INV`/`DOM` split & `KEEP_BASE` (`google-research/harness2`)**: [`references/harness2-refinement.md`](references/harness2-refinement.md) | Verbatim author `prompts.py`, `core/*.py` & `EXPERIMENTS.md`: [`references/harness2/prompts.py`](references/harness2/prompts.py) | [`references/harness2/EXPERIMENTS.md`](references/harness2/EXPERIMENTS.md)

## Steps
1. **Extract real friction (`INV` vs `DOM`)**: Separate procedure/tool failures (`INV`) from subject-matter craft gaps (`DOM`), and workspace-only facts from reusable procedures.
2. **Choose the cheapest effective lever** (Skill $\rightarrow$ Script $\rightarrow$ Subagent $\rightarrow$ Hook $\rightarrow$ Always-On `CORE.md` LAST):
   - Recurring trigger $\rightarrow$ on-demand skill + trigger pointer.
   - Machine-catchable mistake $\rightarrow$ deterministic script, test, or hook guard.
   - Verified lesson/scar $\rightarrow$ `harness memory learn "<trigger>" "<rule>"`.
   - No recurring trajectory proof $\rightarrow$ choose **`KEEP_BASE`** (do not bloat).
3. **Preserve deliverable shape & verify**: Never mutate requested output shapes; apply approved upgrades and verify `exit 0`.

## Done means
- Approved upgrades (or explicit `KEEP_BASE`) are recorded, linted, and verified with `exit 0`.
