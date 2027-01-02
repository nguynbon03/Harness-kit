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
3. **Deduplicate, Persist & Recall via Lesson-Everyday Vault (`~/.harness-kit/lesson-vault`)**:
   - **MANDATORY Pre-Write Dedup Gate**: BEFORE creating a new canon lesson in `Lesson Everyday`, ALWAYS run `harness vault check-dup "<url-or-title>" --keywords "<k1,k2,...>"` to detect exact YouTube/URL duplicates (`EXACT_DUP`) or overlapping topic coverage (`NEAR_DUP`) — merge net-new deltas into the existing file instead of creating duplicate prose. Periodically audit vault health via `harness vault dedup`.
   - **Compact Trigger-Ready Frontmatter**: Every new canon file MUST include non-empty `keywords:` (6–12 concrete technical terms), concise 1-line actionable `repo_fit:`, `verdict: ADOPT_NOW | WATCHLIST`, and canonical `source:` URL so `PreInvocation` auto-triggering stays razor-sharp without prose bloat.
   - Search existing curated YouTube/GitHub lessons first: `harness vault search "<topic>" [--domain fe|be|db|devops|security|growth|ai]` or `harness memory recall "<topic>"`.
   - Save new durable rules to Auto-Memory via `harness memory learn "<trigger>" "<rule>"` and new distilled YouTube lessons into `~/.harness-kit/lesson-vault/canon/<topic>/` (`https://github.com/nguynbon03/lesson-everyday`), then run `harness vault pull` / `status`.

## Deep Memory Playbooks (`agentmemory`, `ai-memory`, `claude-mem`, `mattpocock`)
- **`rohitg00/agentmemory`**: [`references/agentmemory/memory-discipline.md`](references/agentmemory/memory-discipline.md) | [`references/agentmemory/lesson.md`](references/agentmemory/lesson.md) | [`references/agentmemory/handoff.md`](references/agentmemory/handoff.md) | [`references/agentmemory/recall.md`](references/agentmemory/recall.md) | `remember.md`, `forget.md`, `recap.md`, `session-history.md`, `commit-{context,history}.md`, `write-agentmemory-skill/`
- **`akitaonrails/ai-memory` & `thedotmack/claude-mem`**: [`references/ai-memory/ai-memory-durable-pages.md`](references/ai-memory/ai-memory-durable-pages.md) | [`references/ai-memory/ai-memory-retrieval.md`](references/ai-memory/ai-memory-retrieval.md) | [`references/claude-mem/mem-search.md`](references/claude-mem/mem-search.md) | [`references/claude-mem/smart-explore.md`](references/claude-mem/smart-explore.md) | `timeline-report.md`, `weekly-digests.md`, `standup.md`
- **Handoff & Teaching (`mattpocock/skills`)**: [`references/matt-handoff.md`](references/matt-handoff.md) | [`references/matt-teach/SKILL.md`](references/matt-teach/SKILL.md)
- **Instinct Evolution v2 (`affaan-m/ECC`)**: [`references/ecc-learning/continuous-learning-v2/SKILL.md`](references/ecc-learning/continuous-learning-v2/SKILL.md) (`scripts/instinct-cli.py` project-scoped instincts, confidence evolution & 30d prune)
- **Vault Audit & Transcript Mining (`poteto/brainmaxxing`)**: [`references/brainmaxxing/skills/meditate/SKILL.md`](references/brainmaxxing/skills/meditate/SKILL.md) (`scripts/snapshot.sh` + parallel skill-vs-memory contradiction audit) | [`references/brainmaxxing/skills/ruminate/SKILL.md`](references/brainmaxxing/skills/ruminate/SKILL.md) (`scripts/extract-conversations.py`) | [`references/brainmaxxing/skills/reflect/SKILL.md`](references/brainmaxxing/skills/reflect/SKILL.md) | `hooks/{auto-index-brain,inject-brain}.sh`

## Done means
- Full transcript/source was extracted (not guessed), distilled into actionable engineering patterns with source URL, and saved to persistent memory.
