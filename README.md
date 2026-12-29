# Harness Kit (`v1.0.0`)

Lean, multi-harness AI engineering kit unifying proven patterns from **ClaudeKit**, **Superpowers**, **gstack**, and **Matt Pocock's skills** across **Antigravity**, **Claude Code**, **Codex CLI**, and **Orca**.

## Architecture

- **`rules/CORE.md`**: Single concise engineering constitution (< 50 lines) symlinked to `CLAUDE.md` / `AGENTS.md`.
- **`workflows/` (8 user-invoked slash commands, 0 Layer-1 context bloat)**: `/research`, `/grill`, `/plan`, `/build`, `/fix`, `/review`, `/ship`, `/retro`.
- **`agents/` (6 focused specialists)**: `planner`, `researcher`, `debugger`, `code-reviewer`, `security-auditor`, `ui-qa` — automatically rendered into native Antigravity `.md`, Claude Code `.md`, and Codex `.toml`.
- **`skills/core/` (7 always-on core skills)**: `tdd`, `systematic-debugging`, `verification-gate`, `domain-modeling`, `writing-for-agents`, `security-floor`, `git-worktree`.
- **`skills/packs/` (6 opt-in industry packs, off by default)**: `web-saas`, `ecommerce`, `browser-automation`, `growth-content`, `devops-cloud`, `data-media`.
- **`hooks/` (4 lean hooks)**: `session-start.cjs`, `pre-tool-guard.cjs` (fail-closed secrets + destructive shell guard), `post-tool-receipt.cjs` (HMAC-SHA256 `exit 0` receipts), `stop-handoff.cjs`.

## Usage

```bash
chmod +x ./bin/harness
./bin/harness verify          # Lint all skills, workflows, agents, and CORE.md
npm test                      # Run full automated test suite
./bin/harness install         # Install & sync across Antigravity, Claude Code, Codex, Orca
./bin/harness doctor          # Verify health & parity across all harnesses
./bin/harness pack list       # View opt-in industry packs
./bin/harness pack enable web-saas
```
