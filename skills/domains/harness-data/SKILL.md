---
name: harness:data
description: Use for Polars ETL analytics, FFmpeg/Remotion video, Office docs (docx/pdf/pptx/xlsx), Mermaid/Excalidraw diagrams, Obsidian, or Colab GPU (data, video, ffmpeg, pdf, excel, obsidian).
user-invocable: true
argument-hint: "<ETL, video, office doc, diagram, or Colab task>"
---

# `/harness:data` — Data ETL, Media Production, Office Docs, Tech Diagrams & Obsidian

Invoke for high-speed Polars analytics, FFmpeg/Remotion media workflows, polished Office documents, diagrams, or Colab notebooks.

## Verbatim Sub-Skills & Scripts
- **Data & GPU Notebooks**: [`references/polars-analytics/SKILL.md`](references/polars-analytics/SKILL.md) | [`references/colab-operator/SKILL.md`](references/colab-operator/SKILL.md) (`examples/finetune_run.py`, `references/01..07_*.md`) | [`references/ecc-data/data-throughput-accelerator/SKILL.md`](references/ecc-data/data-throughput-accelerator/SKILL.md) | [`references/ecc-data/metric-reconciliation/SKILL.md`](references/ecc-data/metric-reconciliation/SKILL.md) (`scripts/bridge_check.py`)
- **Video, Audio & Image Production**: [`references/media-processing/SKILL.md`](references/media-processing/SKILL.md) | [`references/media-studio/SKILL.md`](references/media-studio/SKILL.md) | [`references/remotion/SKILL.md`](references/remotion/SKILL.md) | [`references/ai-image-creator/SKILL.md`](references/ai-image-creator/SKILL.md) | `references/remotion-director/references/{component-library,video-archetypes}.md`
- **Office Docs & Viewers**: [`references/office-docs/docx/SKILL.md`](references/office-docs/docx/SKILL.md) | [`references/office-docs/pdf/SKILL.md`](references/office-docs/pdf/SKILL.md) | [`references/office-docs/pptx/SKILL.md`](references/office-docs/pptx/SKILL.md) | [`references/office-docs/xlsx/SKILL.md`](references/office-docs/xlsx/SKILL.md) | [`references/markdown-novel-viewer/SKILL.md`](references/markdown-novel-viewer/SKILL.md) | [`references/preview/SKILL.md`](references/preview/SKILL.md)
- **Diagrams & Knowledge Vault**: [`references/mermaidjs-v11/SKILL.md`](references/mermaidjs-v11/SKILL.md) | [`references/excalidraw/SKILL.md`](references/excalidraw/SKILL.md) | [`references/tech-graph/SKILL.md`](references/tech-graph/SKILL.md) | `references/tech-diagramming/scripts/` | [`references/obsidian-skills/`](references/obsidian-skills/) (7 official Obsidian skills)
- **Executable Scripts & Gates**: `references/polars-analytics/scripts/polars-check.mjs`, `references/media-studio/scripts/{media-memory-gate,capcut-hyperframes-guard}.mjs`, `references/media-processing/scripts/{video_optimize,media_convert,batch_resize}.py`, `references/tech-diagramming/scripts/diagram_renderers.py`, `references/office-docs/{docx/ooxml/scripts/validate,pptx/ooxml/scripts/validate,xlsx/recalc}.py`, `references/excalidraw/references/render_excalidraw.py`

## Specialist & Gate
- Pair with `media-producer` (video/Office) or `database-optimizer` (Polars/Colab); execute matching gates/validators and verify output artifacts on disk (`exit 0`).
