# Antigravity (`agy`) & Orca Parallel Execution Tool Mapping

Skills speak in harness-agnostic actions ("dispatch a subagent", "parallel wave", "track steps"). On Antigravity (`agy`) and Orca, map them strictly as follows:

| Skill Action | Antigravity Native Tool | Parallel Isolation Rule |
|---|---|---|
| Read / Write / Edit files | `read_file`, `write_file`, `edit_file` | Always scope writers to disjoint owned files |
| Run shell / web search | `run_command`, `search_web` | Use `&&` chaining; never poll background tasks |
| Dispatch read-only scout / auditor | `invoke_subagent` (`TypeName`: `researcher`, `code-reviewer`, `security-auditor`, `ui-qa`) | **`Workspace: "inherit"`** — issue multiple calls in ONE turn to run in parallel |
| Dispatch parallel code-writing specialists | `invoke_subagent` (`TypeName`: `backend-architect`, `database-optimizer`, `devops-automator`, `debugger`, `tester`, `docs-manager`, `git-manager`, `growth-strategist`, `media-producer`, `planner`) | **`Workspace: "share"`** (lightweight isolated working copy) or **`Workspace: "branch"`** (isolated branch clone) — NEVER run 2+ concurrent writers in `"inherit"` on the same repo |
| Fan-out across many files/angles in code | `run_workflow` (Python `parallel`, `pipeline`, `phase`) | Use when orchestration itself is algorithmic fan-out across 5+ independent units |
| Multi-model / multi-worktree Orca workers (**Orca TUI ONLY**) | `orca agent launch --agent <agent> --surface terminal --worktree <selector> --model <id> --effort <level>` · `orca worktree create --name <slug> --agent <agent> --surface terminal` · `orca orchestration worker-start --environment local --worktree new-child --name <slug> --agent <agent> --spec-file <f>` | **ALWAYS `--surface terminal` (Orca TUI)** — NEVER pass `--surface chat` and NEVER silently fall back to `invoke_subagent` when Orca is requested; launch up to 4/wave in ONE shell command (`& ... wait`) and cite observed `term_*` handles |
| Live web UI inspection | `invoke_subagent` (`TypeName: "browser"`, `Model: "flash"`) or `playwright` / `chrome-devtools` MCP | Reuse the same `conversationId` via `send_message` for follow-ups |
| Track multi-step progress | `update_steps` + `update_focus` (NOT `manage_task`, which manages background shell processes) | Update in parallel with the first tool call of each step |
| Resume / steer existing subagent | `send_message(Recipient, Message)` | Never spawn a duplicate subagent for the same ongoing slice |

## Parallel vs. Sequential Decision Gate (Avoid the 7–15x Token Tax & Shared-File Trap)

1. **Stay Single-Agent (Sequential)** when:
   - Task touches `<= 2` files, or edits overlap on the same file/schema/config (`Wave 0` contracts).
   - Step 2 depends tightly on the micro-output of Step 1 (exploratory bug repro, coupled refactor).
2. **Fan Out Parallel Wave (2–4 agents/wave)** when:
   - **Read-only scouting / auditing**: 2–5 parallel `researcher` scouts or `code-reviewer` + `security-auditor` + `ui-qa` (`Workspace: "inherit"`).
   - **Independent build slices**: `>= 2` slices with strictly **disjoint owned files** & locked Wave-0 interfaces (`Workspace: "share"`/`"branch"` on AGY; `--worktree new-child` on Orca; `isolation: "worktree"` on Claude Code).
   - **Multi-model cross-verification**: Dispatch Orca workers across different providers (e.g. Claude + Codex + Gemini) on separate read-only or child-worktree lanes.
3. **Coordinator Integration Rule**:
   - Never let parallel workers touch shared lockfiles (`package-lock.json`), shared barrel exports, or DB migrations concurrently — own those in **Wave 0** or **Coordinator Merge Wave**, then run the full test suite (`exit 0`) once merged.
