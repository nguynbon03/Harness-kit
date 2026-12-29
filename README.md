# Harness Kit (`v1.1.0`)

Lean, zero-happy-path, multi-harness AI engineering kit unifying proven mechanisms across **Antigravity**, **Claude Code**, **Codex CLI**, and **Orca**.

## Cherry-Picked Sources (Primary URLs)

- **ClaudeKit**: local `~/claude-kit` (`claudekit-engineer` v2.19.1) — multi-agent roles, plan discipline, portable manifest
- **Superpowers**: https://github.com/obra/superpowers — SessionStart auto-bootstrap, action-vocabulary skills, per-harness tool maps, TDD & systematic debugging
- **Garry Tan (`gstack`)**: https://github.com/garrytan/gstack — explicit opt-in `packs/`, CEO/Eng review, ship & QA discipline
- **Matt Pocock (`skills`)**: https://github.com/mattpocock/skills — Context Load vs Cognitive Load (`disable-model-invocation: true`), `/grill`, `/spec`, `/retro`, `writing-for-agents`
- **Ponytail**: https://github.com/DietrichGebert/ponytail — 6-step YAGNI decision ladder without cutting security or edge cases
- **Caveman**: https://github.com/JuliusBrussee/caveman — opt-in terse output mode keeping 100% of technical payload and negations verbatim
- **Graphify**: https://github.com/graphify-labs/graphify — local AST knowledge graph
- **Context Mode**: https://github.com/mksglu/context-mode — SQLite FTS5 output virtualization
- **RTK**: https://github.com/rtk-ai/rtk — Rust Token Killer CLI output compression
- **Cognee**: https://github.com/topoteretes/cognee — GraphRAG persistent memory

## Architecture

- **`rules/CORE.md`**: Single engineering constitution enforcing Zero Happy-Path (4 flows), Auto-Pipeline (no slash required), Mandatory Cited Web Research, and Fail-Closed Safety.
- **`workflows/` (9 user-invoked slash commands, 0 Layer-1 context bloat)**: `/research`, `/grill`, `/spec`, `/plan`, `/build`, `/fix`, `/review`, `/ship`, `/retro`.
- **`agents/` (6 specialists)**: `planner`, `researcher`, `debugger`, `code-reviewer`, `security-auditor`, `ui-qa` — auto-rendered to Antigravity `.md`, Claude Code `.md`, and Codex `.toml`.
- **`skills/core/` (12 always-on core skills)**: `using-harness`, `web-research-cited`, `tdd`, `systematic-debugging`, `verification-gate`, `domain-modeling`, `writing-for-agents`, `security-floor`, `git-worktree`, `ponytail`, `caveman`, `power-tools`.
- **`skills/packs/` (6 opt-in industry packs, off by default)**: `web-saas`, `ecommerce`, `browser-automation`, `growth-content`, `devops-cloud`, `data-media`.
- **`hooks/` (4 lean fail-closed hooks)**: `session-start.cjs`, `pre-tool-guard.cjs` (blocks Read & Bash secret leaks, symlinks, obfuscated quotes/escapes, and destructive shell ops), `post-tool-receipt.cjs` (HMAC-SHA256 `exit 0` receipts), `stop-handoff.cjs`.

## Quick Start

```bash
chmod +x ./bin/harness
npm test                        # 9/9 automated integrity, security & installer tests
./bin/harness install           # Sync symlinks, native agents & hooks across all harnesses
./bin/harness doctor            # Audit parity across Antigravity, Claude Code, Codex, Orca
./bin/harness pack list         # View opt-in industry packs
./bin/harness pack enable web-saas
```
