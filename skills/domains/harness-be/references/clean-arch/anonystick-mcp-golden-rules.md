# Anonystick (`@anonystick`) — Claude Code, Skills, Hooks & MCP Database 5 Golden Rules

1. **Skills ≠ Hooks**: Skills (`SKILL.md`) hold on-demand procedures; Hooks (`PreToolUse`, `PostToolUse`, `Stop`) are **deterministic scripts**, NOT probabilistic prompts — enforce linters, guards, and test loops in code.
2. **MCP Least Privilege**: Expose read-only or scoped queries by default; block raw `DROP`/`TRUNCATE`/unbounded `DELETE` at hook/gateway level.
3. **Parameterized & Schema-Validated I/O**: Never interpolate LLM strings into SQL/shell queries; validate schemas strictly at boundary.
4. **Zero Secret Leakage in MCP/Env**: Never pass `.env`, API tokens, or credentials into prompt context or untrusted tool outputs.
5. **Observe & Gate Every DB/API Mutation**: Log tool calls, verify migrations/queries with real execution (`EXPLAIN` / test suite), and separate builder from reviewer.
