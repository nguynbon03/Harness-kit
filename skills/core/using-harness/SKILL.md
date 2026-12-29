---
name: using-harness
description: Use on every session start — auto-routes ideas, bugs, URLs, 9 industry domains (FE/BE/DB/DevOps/Security/MMO/Growth/Data/AI), and repos to /harness:* commands autonomously.
---

# Using Harness Kit v4.4 (Auto-Trigger, `/harness:*` Routing, Auto-MCPs & Autonomous Execution)

Even a 1% chance a skill or `/harness:*` workflow applies means you MUST read and follow it before acting. Core MCPs (`graphify`, `serena`, `context-mode`), Auto-Memory, and the Lesson-Everyday YouTube Vault (`317+` lessons) are always active on startup — never rationalize skipping a skill, and **never pause waiting for human `"ok"`** inside Orca or subagents once a mission is underway.

## Automatic Intent Routing Table
| User Intent / Trigger Words (EN / VI) | Required `/harness:*` Command or Skill |
|---|---|
| **New GitHub repo to learn / nhặt vào harness kit / absorb** | `/harness:absorb` (`workflows/harness-absorb/SKILL.md`) — 7-Layer Full-Stack Absorption Law. |
| **New project / khởi tạo dự án / công ty / MMO / tạo repo mới** | `/harness:init` (`workflows/harness-init/SKILL.md`) — `LAW.md`, `ARCHITECTURE.md` (Mermaid), `WBS.md`, `OPENAPI_V1.md`, dated plan. |
| **Vague idea / ý tưởng mới / mơ hồ / xây app / làm SaaS** | Auto-Pipeline: `/harness:research` (+URLs) $\rightarrow$ `/harness:grill` $\rightarrow$ `/harness:spec` (4 flows) $\rightarrow$ `architecture-diagrams` $\rightarrow$ `/harness:plan` $\rightarrow$ `/harness:build` (`tdd` + `ponytail`) $\rightarrow$ `/harness:review` $\rightarrow$ `/harness:ship`. |
| **Frontend / UI / React / Mobile / 3D / thiết kế giao diện** | `/harness:fe` (`skills/domains/harness-fe/SKILL.md` — Unslop, Taste-Skill, UI-UX-Pro-Max, Playwright QA). |
| **Backend / API / Auth / Stripe / VietQR / Shopify** | `/harness:be` (`skills/domains/harness-be/SKILL.md` — Clean Arch, Better-Auth, Payments, Shopify). |
| **Database / SQL / index / migration / EXPLAIN** | `/harness:db` (`skills/domains/harness-db/SKILL.md` — ESR indexes, locks, expand-contract). |
| **DevOps / Cloudflare Workers / Docker / CI/CD / Deploy** | `/harness:devops` (`skills/domains/harness-devops/SKILL.md` — Workers, Docker, `resolve_env.py`). |
| **Security / OWASP / IDOR / audit bảo mật / redteam** | `/harness:security` (`skills/domains/harness-security/SKILL.md` — Cloudflare Audit, Claude-Red, OWASP). |
| **MMO / Scraping / Clone Web / CLI-Anything / dịch ngược** | `/harness:mmo` (`skills/domains/harness-mmo/SKILL.md` — Scrapling, Agent-Reach, AI Cloner, CLI-Anything). |
| **SEO / Copywriting / Humanizer EN & VI / bán hàng** | `/harness:growth` (`skills/domains/harness-growth/SKILL.md` — `blader/humanizer`, `humanizer-tieng-viet`, CRO). |
| **Data ETL / Polars / FFmpeg / Remotion / Office docs / Colab** | `/harness:data` (`skills/domains/harness-data/SKILL.md` — Polars, FFmpeg, Remotion, docx/pdf/pptx/xlsx, Obsidian). |
| **AI / MCP server / RAG / Cognee / Graphify / Autoresearch** | `/harness:ai` (`skills/domains/harness-ai/SKILL.md` — MCP Builder, CodeMode, Context Eng, Autoresearch). |
| **Bug / lỗi / crash / flaky test / hỏng / không chạy** | `/harness:fix` + `systematic-debugging` (red reproduction first, `file:line` root cause, regression test). |
| **YouTube / Bilibili / Reddit / X / Xiaohongshu link** | `web-research-cited` + `video-and-memory` (`agent-reach read <url>`). |
| **Done / xong rồi / review / merge / push / release** | `verification-gate` (`exit 0`) $\rightarrow$ `/harness:review` $\rightarrow$ `/harness:ship` $\rightarrow$ `/harness:retro`. |

## Deep Playbook References
- [`references/NAME-MAP.md`](references/NAME-MAP.md) | [`references/superpowers-using.md`](references/superpowers-using.md) | [`references/claudekit-orchestration-protocol.md`](references/claudekit-orchestration-protocol.md)
- Tool maps: [`references/antigravity-tools.md`](references/antigravity-tools.md), [`references/claude-code-tools.md`](references/claude-code-tools.md), [`references/codex-tools.md`](references/codex-tools.md).
