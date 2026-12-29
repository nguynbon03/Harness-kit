---
name: video-and-memory
description: Use when learning from YouTube/Bilibili videos, podcasts, or saving cross-session lessons — extracts full transcripts via Agent-Reach and persists structured Memory/Obsidian/Cognee.
---

# Video Learning & Persistent Memory Pipeline

Never skim a video title or guess from snippets. Extract full content, distill actionable lessons, and store them so future sessions inherit the knowledge.

## Steps
1. **Extract Full Source**:
   - Videos/Podcasts/Threads: run `agent-reach read <url>` to pull full transcripts, subtitles, or thread comments.
   - Code/Repos: inspect actual source tree and key files (`README.md`, `SKILL.md`, `package.json`, tests).
2. **Distill Structured Lesson**:
   - **Core Problem Solved** (1–2 lines)
   - **Exact Mechanism / Commands / Patterns** (verbatim commands, architecture diagram, edge cases)
   - **What to Apply vs Skip** (concrete Keep/Drop verdict for our stack)
   - **Primary Source URL** (`https://...`)
3. **Persist & Recall via Lesson-Everyday Vault (`~/.harness-kit/lesson-vault`)**:
   - Search existing 317+ curated YouTube/GitHub lessons first: `harness vault search "<topic>" [--domain fe|be|db|devops|security|growth|ai]` or `harness memory recall "<topic>"`.
   - Save new durable rules to Auto-Memory via `harness memory learn "<trigger>" "<rule>"` and new distilled YouTube lessons into `~/.harness-kit/lesson-vault/canon/<topic>/` (`https://github.com/nguynbon03/lesson-everyday`), then run `harness vault pull` / `status`.

## Deep Memory Playbooks (`rohitg00/agentmemory`)
- [`references/agentmemory/memory-discipline.md`](references/agentmemory/memory-discipline.md) — recall before work, save decision + reason, never dump raw transcripts.
- [`references/agentmemory/lesson.md`](references/agentmemory/lesson.md) — confidence-weighted behavioral lessons (trigger + imperative action + consequence).
- [`references/agentmemory/handoff.md`](references/agentmemory/handoff.md) — directory-boundary session handoff and unresolved-question-first resume.
- [`references/agentmemory/recall.md`](references/agentmemory/recall.md) — scoped, token-budgeted recall with provenance verification.
- [`references/matt-handoff.md`](references/matt-handoff.md) — crisp cross-session handoff contract (`mattpocock/skills`).

## Done means
- Full transcript/source was extracted (not guessed), distilled into actionable engineering patterns with source URL, and saved to persistent memory.
