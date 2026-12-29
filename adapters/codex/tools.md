# Codex CLI Tool Mapping

Skills speak in harness-agnostic actions. On Codex CLI, map them as follows:

| Skill Action | Codex CLI Native Tool |
|---|---|
| Read / search / edit files | Native file tools or shell commands (`rg`, `sed`, `apply_patch`) |
| Run shell command | Shell execution tool |
| Dispatch a subagent | Multi-agent subagent config (`~/.codex/agents/*.toml`) when enabled; otherwise execute sequentially inline |
| Track multi-step progress | Update plan/checklist in `docs/plans/` or `update_plan` |
| Verify completion | Run real test/build command and confirm `exit 0` |
