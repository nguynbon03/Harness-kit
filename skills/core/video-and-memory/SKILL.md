---
name: video-and-memory
description: Use when learning from YouTube/Bilibili videos, podcasts, long articles, or saving cross-session lessons — extracts full transcripts via Agent-Reach and persists structured knowledge into Memory/Obsidian/Cognee.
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
3. **Persist to Memory**:
   - Save project lessons to `docs/memory/YYYY-MM-DD-<slug>.md` (or Obsidian vault / `cognee` GraphRAG when configured).
   - Link durable architectural choices in `docs/GLOSSARY.md` or `docs/adr/`.

## Done means
- Full transcript/source was extracted (not guessed), distilled into actionable engineering patterns with source URL, and saved to persistent memory.
