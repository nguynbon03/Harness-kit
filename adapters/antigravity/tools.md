# Antigravity & Orca Tool Mapping

Skills speak in harness-agnostic actions. On Antigravity (`agy`) and Orca, map them as follows:

| Skill Action | Antigravity / Orca Native Tool |
|---|---|
| Read / Write / Edit file | `read_file`, `write_file`, `edit_file` |
| Run shell command / web search | `run_command`, `search_web` |
| Dispatch read-only scouts / auditors (parallel) | `invoke_subagent` (`TypeName`: `researcher`, `code-reviewer`, `security-auditor`, `ui-qa`, `Workspace: "inherit"`) in ONE turn |
| Dispatch parallel code writers (2–4/wave) | `invoke_subagent` (matching specialist `TypeName`, **`Workspace: "share"`** or **`"branch"`** — never concurrent writers on `"inherit"`) |
| Algorithmic fan-out pipeline | `run_workflow` (Python `agent`, `parallel`, `pipeline`, `phase`) |
| Multi-worktree / multi-model Orca wave (**Orca TUI ONLY**) | `orca agent launch --agent <agent> --surface terminal --worktree <selector>` · `orca worktree create --name <slug> --agent <agent> --surface terminal` · `orca orchestration worker-start --environment local --worktree new-child --spec-file <f>` (NEVER `--surface chat`; NEVER silent fallback to `invoke_subagent` when Orca is requested) |
| Track multi-step progress | `update_steps` + `update_focus` (never `manage_task`, which manages background processes) |
| Ask clarifying choices | `ask_question` |
| Inspect live web UI | `invoke_subagent` (`TypeName: "browser"`, `Model: "flash"`) or `playwright` / `chrome-devtools` MCP |
