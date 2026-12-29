---
name: using-harness
description: Use on every session start — routes ideas, bugs, URLs, UI work, reviews, and new projects to the exact Harness Kit workflow, core skill, or power-tool automatically without requiring slash commands.
---

# Using Harness Kit (Auto-Trigger & Routing Protocol)

Even a 1% chance a skill or workflow applies means you MUST read and follow it before acting. Never rationalize skipping a skill.

## Automatic Intent Routing Table
| User Intent / Trigger Words (EN / VI) | Required Action & Skill |
|---|---|
| **New GitHub repo to learn from / nhặt vào harness kit / absorb** | Invoke `/absorb <url>` (`workflows/absorb/SKILL.md`) to inspect real files, Keep/Drop triage, verbatim cherry-pick without junk, and verify `exit 0`. |
| **New project / khởi tạo dự án / công ty / MMO / tạo repo mới** | Run `/init` (`workflows/init/SKILL.md`) to scaffold `LAW.md`, `ARCHITECTURE.md` (Mermaid), `WBS.md`, `api/OPENAPI_V1.md`, `GLOSSARY.md`, `_ai/{TASKS,DECISIONS,HANDOFF}.md`, and dated `docs/plans/YYYY-MM-DD-<slug>/plan.md`. |
| **Vague idea / ý tưởng mới / mơ hồ / xây app / làm SaaS** | Auto-Pipeline: `web-research-cited` (search + clickable URLs) $\rightarrow$ `/grill` $\rightarrow$ `/spec` (4 flows, zero happy-path) $\rightarrow$ `architecture-diagrams` $\rightarrow$ `/plan` $\rightarrow$ `/build` (`tdd` + `ponytail`) $\rightarrow$ `/review` $\rightarrow$ `/ship`. |
| **YouTube / Bilibili / Reddit / X / Xiaohongshu / LinkedIn URL or video learning** | Invoke `web-research-cited` + `video-and-memory` using `agent-reach read <url>` or `agent-reach <channel> search`. |
| **Bug / lỗi / crash / flaky test / hỏng / không chạy** | Invoke `systematic-debugging` (red reproduction first, `file:line` root cause, regression test) $\rightarrow$ `/fix`. |
| **UI / frontend / landing page / giao diện / design** | Read `skills/packs/web-saas/references/unslop/SKILL.md` + `taste-skill` to eliminate AI slop and verify live UI. |
| **Scraping / crawl / clone website / chống bot / MMO** | Read `skills/packs/mmo-scraping/SKILL.md` (`references/scrapling/SKILL.md`, `references/ai-website-cloner/SKILL.md`). |
| **Wrap GUI/API into CLI / reverse-engineer / autoresearch loop** | Read `skills/packs/reverse-cli/SKILL.md` (`references/cli-anything/HARNESS.md`, `references/autoresearch/program.md`). |
| **Copywriting / viết bài / tiếng Việt / blog / SEO** | Read `skills/packs/growth-content/references/humanizer/SKILL.md` (EN) or `humanizer-tieng-viet` (VI). |
| **Done / xong rồi / review / merge / push / release** | Invoke `verification-gate` (fresh `exit 0` proof) $\rightarrow$ `/review` (`code-reviewer` + `security-auditor`) $\rightarrow$ `/ship`. |
| **Large codebase / token bloat / memory across sessions** | Invoke `power-tools` (`graphify`, `context-mode`, `rtk`, `cognee`). |

## Anti-Rationalization Floor
- "Just a quick question" $\rightarrow$ Check `web-research-cited` if facts depend on external tools/internet.
- "Simple feature, skip spec" $\rightarrow$ Any `>= 3` file change requires Spec (4 flows) + Architecture diagram + Plan first.
- "Tests probably pass" $\rightarrow$ Never claim done without fresh `exit 0` command output after the final edit.

## Deep Playbook References
- [`references/superpowers-using.md`](references/superpowers-using.md)
- [`references/claudekit-orchestration-protocol.md`](references/claudekit-orchestration-protocol.md)
- Per-harness tool maps: [`references/antigravity-tools.md`](references/antigravity-tools.md), [`references/claude-code-tools.md`](references/claude-code-tools.md), [`references/codex-tools.md`](references/codex-tools.md).
