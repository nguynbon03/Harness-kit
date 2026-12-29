# Harness Kit (`v3.0.0`)

Full-stack, zero-happy-path, multi-harness AI engineering system unifying **ClaudeKit**, **Superpowers**, **Garry Tan (`gstack`)**, **Matt Pocock (`skills`)**, **Unslop**, **Taste-Skill**, **Humanizer (EN+VI)**, **Cloudflare Security Audit**, **Claude-Red**, **Scrapling**, **Agent-Reach**, **CLI-Anything**, **Karpathy Autoresearch**, **Ponytail**, **Caveman**, **Graphify**, **Context-Mode**, **RTK**, **Cognee**, **Obsidian-Skills**, and **Google Colab CLI** across **Antigravity**, **Claude Code**, **Codex CLI**, and **Orca**.

## Complete 7-Layer Architecture

1. **Constitution (`rules/CORE.md`)**: Single source of truth enforcing Zero Happy-Path (4 flows), Auto-Pipeline (no slash required), Mandatory Cited Web Research, Fail-Closed Safety, and the **Mandatory 7-Layer Full-Stack Absorption Law**.
2. **11 Workflows (`workflows/`)**: `/init`, `/research`, `/grill`, `/spec`, `/plan`, `/build`, `/fix`, `/review`, `/ship`, `/retro`, `/absorb` — each backed by verbatim upstream playbooks & scripts.
3. **14 Core Skills (`skills/core/`)**: `using-harness`, `web-research-cited`, `architecture-diagrams`, `video-and-memory`, `tdd`, `systematic-debugging`, `verification-gate`, `domain-modeling`, `writing-for-agents`, `security-floor`, `git-worktree`, `ponytail`, `caveman`, `power-tools`.
4. **10 Full-Depth Industry Packs (`skills/packs/` — 1,218+ clean operational files)**:
   - `web-saas` (316 files) · `data-media` (227) · `security-redteam` (226) · `mmo-scraping` (130) · `ai-llm-mcp` (118) · `devops-cloud` (52) · `browser-automation` (48) · `growth-content` (47) · `reverse-cli` (38) · `ecommerce` (16).
5. **14 Full Specialist Agents (`agents/` — 1,700+ LOC)**: `planner`, `researcher`, `docs-manager`, `backend-architect`, `database-optimizer`, `devops-automator`, `ui-qa`, `debugger`, `tester`, `git-manager`, `growth-strategist`, `media-producer`, `code-reviewer` (read-only), `security-auditor` (read-only) — auto-rendered for Antigravity, Claude Code (`.md`), and Codex (`.toml`).
6. **4 Fail-Closed Cross-Harness Hooks (`hooks/`)**: `session-start.cjs` (Antigravity protojson + Claude/Codex `hookSpecificOutput`), `pre-tool-guard.cjs` (Read/Bash/apply_patch/symlink secret guard + destructive shell guard), `post-tool-receipt.cjs` (HMAC-SHA256 ledger), `stop-handoff.cjs`.
7. **MCP & CLI Registry (`mcp/mcp-profiles.json`, `scripts/check-clis.cjs`, `scripts/verify-refs.cjs`, `bin/harness`)**: Unified registry of 9 MCP servers + automated checks for all 15 power-tool CLIs (`graphify`, `context-mode`, `rtk`, `cognee`, `agent-reach`, `orca`, `claude`, `codex`, `agy`, `bun`, `uv`, `gh`, `repomix`, `scrapling`, `browser-use`).

## Commands

```bash
npm test                        # 12/12 automated integrity, security & installer tests
node scripts/verify-refs.cjs    # Verify 0 broken links across all 35 SKILL.md entrypoints
harness install                 # Sync across Antigravity, Claude Code, Codex CLI, and Orca
harness doctor                  # 12/12 full health & CLI parity check
harness pack list               # Inspect all 10 industry packs
harness pack enable <name>      # Enable any industry pack
```
