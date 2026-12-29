# Harness Kit (`v4.4.0`)

Full-stack, zero-happy-path, autonomous multi-harness AI engineering system with unified **`/harness:*`** commands across **Antigravity**, **Claude Code**, **Codex CLI**, and **Orca**.

## 20 First-Class `/harness:*` Commands

### 11 Engineering Workflows (`workflows/harness-*`)
`/harness:init` · `/harness:research` · `/harness:grill` · `/harness:spec` · `/harness:plan` · `/harness:build` · `/harness:fix` · `/harness:review` · `/harness:ship` · `/harness:retro` · `/harness:absorb`

### 9 First-Class Industry Domains (`skills/domains/harness-*` — 1,218 verbatim operational files)
| Command | Files | Absorbed Verbatim Playbooks & Scripts |
|---|---:|---|
| `/harness:fe` | 234 | `unslop`, `taste-skill`, `ui-ux-pro-max`, `frontend-design`, `react-best-practices`, `web-design-guidelines`, `tanstack`, `mobile-development`, `threejs`, `shader`, `web-testing`, `agent-browser` |
| `/harness:be` | 91 | `backend-development`, `web-frameworks`, `better-auth`, `payment-integration`, `payment-vietqr-stripe`, `shopify` |
| `/harness:db` | 32 | `databases`, `db-sql-tuning` (ESR indexing, EXPLAIN, locks, expand-contract migrations) |
| `/harness:devops` | 52 | `devops`, `deploy`, `cloudflare-docker-deploy`, 7-tier `scripts/resolve_env.py` |
| `/harness:security` | 226 | `cloudflare/security-audit-skill`, `SnailSploit/Claude-Red`, `ck-security`, `security-scan`, `cti-expert`, `owasp-defense`, `prompt-guard` |
| `/harness:mmo` | 167 | `D4Vinci/Scrapling` (+ examples), `agent-reach`, `ai-website-cloner`, `web-cloner-4stage`, `browser-stealth`, `chrome-profile`, `CLI-Anything`, `rea-reverse` |
| `/harness:growth` | 54 | `blader/humanizer` (EN), `humanizer-tieng-viet` (VI), `copywriting`, `growth-seo-cro`, `cro-playbook`, `solopreneur-work-intel` |
| `/harness:data` | 227 | `polars-analytics`, `colab-operator`, `media-processing`, `media-studio`, `remotion`, `office-docs` (`docx`/`pdf`/`pptx`/`xlsx`), `mermaidjs-v11`, `excalidraw`, `obsidian-skills` |
| `/harness:ai` | 135 | `mcp-builder`, `use-mcp`, `codemode-mcp`, `context-engineering`, `sequential-thinking`, `google-adk-python`, `agentize`, `llms`, `ai-multimodal`, `ai-artist`, `cognee-graphrag`, `autoresearch`, `ck-graphify`, `repomix`, `gkg` |

## Cross-Harness Rendering & Autonomous Law
- **Antigravity**: `/harness:<cmd>` natively in `~/.gemini/config/skills/harness-*` + plugin `~/.gemini/config/plugins/HarnessKit` + protojson hooks
- **Claude Code**: `/harness:<cmd>` natively via `~/.claude/commands/harness/<cmd>.md` (all relative reference links auto-rewritten to verified absolute paths) + 14 native agents (`~/.claude/agents/*.md`, read-only strictly `Read, Grep, Glob`) + 5 hooks
- **Codex CLI**: Spec-compliant `$harness-<cmd>` skills (`^[a-z0-9-]{1,64}$`, symlinked `references/` & `scripts/`) in `~/.codex/skills/harness-*` + 14 `.toml` agents + 4 hooks
- **Orca**: Synced `CLAUDE.md` & `config/{CLAUDE,GEMINI}.md` mirror + autonomous multi-model review (`claude-opus-5-5`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-helium`, `gemini-4-hydrogen` — zero idle `"ok"` loops)

## CLI Commands
```bash
npm test                                    # Integrity, security, installer, deep-refs, auto-memory & intent routing tests
node scripts/verify-refs.cjs                # Deep recursive audit: 34 SKILL.md + all nested references & vendor/gstack (0 broken)
node scripts/live-e2e-probe.cjs             # Live multi-harness SessionStart, PreToolUse, HMAC & reference probe
harness install                             # Sync across Antigravity, Claude Code, Codex CLI, Orca + Core MCPs + Auto-Memory & Vault
harness update                              # One-command auto-sync: pull Lesson Vault, auto-enable graphify/serena/context-mode MCPs & verify
harness doctor                              # 14/14 full health, zero-404 link audit, Core MCPs, Auto-Memory, Vault & 15-CLI check
harness domain list                         # List all 9 /harness:<domain> commands
harness memory status|digest|learn|recall   # Always-on cross-harness Auto-Memory & Daily Learning CLI
harness vault status|search|topics|pull     # Live connector to 317+ YouTube/GitHub lessons in lesson-everyday
```
