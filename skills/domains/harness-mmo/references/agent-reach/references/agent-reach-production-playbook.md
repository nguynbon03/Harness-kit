# Panniantong/Agent-Reach — Production Playbook & 9-Layer Integration

## 1. 9-Layer System Wiring

| Layer | Artifact / Binding |
|---|---|
| **L1: Rule** | `AGENTS.md` (Cluster 1 — Research, Spec & 5-Persona Planning) |
| **L2: Hook** | `ck-agy-adapter.cjs` auto-routes on triggers: http://, https://, youtube, youtu.be, twitter, x.com, reddit, tìm hiểu, search |
| **L3: Skill** | `/Users/nguynbon03/.gemini/config/skills/agent-reach/SKILL.md` |
| **L4: Scripts** | `/Users/nguynbon03/.gemini/config/skills/agent-reach/scripts/` |
| **L5: References** | `/Users/nguynbon03/.gemini/config/skills/agent-reach/references/` |
| **L6: Subagent** | `researcher` |
| **L7: CLI Binary** | `/Users/nguynbon03/.local/bin/agent-reach` |
| **L8: Harness Gate** | `harness-ctl` & `arsenal-doctor` verified |
| **L9: Memory** | Indexed in `recall.db` & `ceo-mind` |

## 2. Standard Operating Procedure (SOP)

1. **Detect & Route**: Match user intent against triggers (http://, https://, youtube, youtu.be, twitter, x.com, reddit, tìm hiểu, search).
2. **Inspect Reference Schema**: Run `$ skill-ctl inspect agent-reach` or read `/Users/nguynbon03/.gemini/config/skills/agent-reach/references/agent-reach-cli-reference.md`.
3. **Execute Bound CLI**: Run `$ /Users/nguynbon03/.local/bin/agent-reach --help` or invoke `/Users/nguynbon03/.gemini/config/skills/agent-reach/scripts/agent-reach-runner.sh`.
4. **Verify Mechanical Gate**: Run `/Users/nguynbon03/.gemini/config/skills/agent-reach/scripts/agent-reach-audit.cjs` to confirm zero regressions.
