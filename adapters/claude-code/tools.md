# Claude Code Tool Mapping

Skills speak in harness-agnostic actions. On Claude Code, map them as follows:

| Skill Action | Claude Code Native Tool |
|---|---|
| Read a file | `Read` |
| Edit a file | `Edit` / `MultiEdit` |
| Create/overwrite a file | `Write` |
| Search files / content | `Glob` / `Grep` |
| Run shell command | `Bash` |
| Search the web | `WebSearch` / `WebFetch` |
| Dispatch a subagent | `Agent` / `Task` (`subagent_type`: specialist name or `Explore`) |
| Track multi-step progress | `TaskCreate` / `TaskUpdate` / `TodoWrite` |
| Ask clarifying choices | `AskUserQuestion` |
