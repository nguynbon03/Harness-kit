# Antigravity Tool Mapping

Skills speak in harness-agnostic actions. On Antigravity, map them as follows:

| Skill Action | Antigravity Native Tool |
|---|---|
| Read a file | `read_file` |
| Edit a file | `edit_file` |
| Create/overwrite a file | `write_file` |
| Run shell command | `run_command` |
| Search the web | `search_web` |
| Dispatch a subagent | `invoke_subagent` (`TypeName`: `research` for read-only, `self` or specialist name for execution) |
| Track multi-step progress | `update_steps` + `update_focus` (never `manage_task`, which manages background processes) |
| Ask clarifying choices | `ask_question` |
| Inspect live web UI | `invoke_subagent` with `TypeName: "browser"` (or `playwright` / `chrome-devtools` MCP) |
