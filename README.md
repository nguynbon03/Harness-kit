# Harness Kit (`v4.0.0`)

Full-stack, zero-happy-path, multi-harness AI engineering system with unified **`/harness:*`** commands across **Antigravity**, **Claude Code**, **Codex CLI**, and **Orca**.

## 20 First-Class `/harness:*` Commands

### 11 Engineering Workflows (`workflows/harness-*`)
`/harness:init` · `/harness:research` · `/harness:grill` · `/harness:spec` · `/harness:plan` · `/harness:build` · `/harness:fix` · `/harness:review` · `/harness:ship` · `/harness:retro` · `/harness:absorb`

### 9 First-Class Industry Domains (`skills/domains/harness-*` — 1,218+ verbatim operational files)
| Command | Files | Absorbed Verbatim Playbooks & Scripts |
|---|---:|---|
| `/harness:fe` | 233 | `unslop`, `taste-skill`, `ui-ux-pro-max`, `frontend-design`, `react-best-practices`, `web-design-guidelines`, `tanstack`, `mobile-development`, `threejs`, `shader`, `web-testing`, `agent-browser` |
| `/harness:be` | 90 | `backend-development`, `web-frameworks`, `better-auth`, `payment-integration`, `payment-vietqr-stripe`, `shopify` |
| `/harness:db` | 31 | `databases`, `db-sql-tuning` (ESR indexing, EXPLAIN, locks, expand-contract migrations) |
| `/harness:devops` | 51 | `devops`, `deploy`, `cloudflare-docker-deploy`, 7-tier `scripts/resolve_env.py` |
| `/harness:security` | 225 | `cloudflare/security-audit-skill`, `SnailSploit/Claude-Red`, `ck-security`, `security-scan`, `cti-expert`, `owasp-defense`, `prompt-guard` |
| `/harness:mmo` | 166 | `D4Vinci/Scrapling` (+ examples), `agent-reach`, `ai-website-cloner`, `web-cloner-4stage`, `browser-stealth`, `chrome-profile`, `CLI-Anything`, `rea-reverse` |
| `/harness:growth` | 53 | `blader/humanizer` (EN), `humanizer-tieng-viet` (VI), `copywriting`, `growth-seo-cro`, `cro-playbook`, `solopreneur-work-intel` |
| `/harness:data` | 226 | `polars-analytics`, `colab-operator`, `media-processing`, `media-studio`, `remotion`, `office-docs` (`docx`/`pdf`/`pptx`/`xlsx`), `mermaidjs-v11`, `excalidraw`, `obsidian-skills` |
| `/harness:ai` | 134 | `mcp-builder`, `use-mcp`, `codemode-mcp`, `context-engineering`, `sequential-thinking`, `google-adk-python`, `agentize`, `llms`, `ai-multimodal`, `ai-artist`, `cognee-graphrag`, `autoresearch`, `ck-graphify`, `repomix`, `gkg` |

## Cross-Harness Rendering
- **Antigravity**: `/harness:<cmd>` natively in `~/.gemini/config/skills/harness-*` + plugin `~/.gemini/config/plugins/HarnessKit`
- **Claude Code**: `/harness:<cmd>` natively via `~/.claude/commands/harness/<cmd>.md` + 14 native agents (`~/.claude/agents/*.md`) + 5 hooks
- **Codex CLI**: Spec-compliant `$harness-<cmd>` skills (`^[a-z0-9-]{1,64}$`, no colon) in `~/.codex/skills/harness-*` + 14 `.toml` agents + 4 hooks
- **Orca**: Synced `CLAUDE.md` mirror + full multi-model review (`claude-opus-5-5`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-helium`, `gemini-4-hydrogen`)

## CLI Commands
```bash
npm test                        # Automated integrity, security & installer tests
node scripts/verify-refs.cjs    # Verify 0 broken links across all 34 SKILL.md entrypoints
harness install                 # Sync across Antigravity, Claude Code, Codex CLI, and Orca
harness doctor                  # 12/12 full health, parity & 15-CLI check
harness domain list             # List all 9 /harness:<domain> commands
```
