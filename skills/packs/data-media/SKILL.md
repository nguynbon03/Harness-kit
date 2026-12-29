---
name: pack-data-media
description: Data & media production pack for Polars ETL pipelines, FFmpeg audio/video processing, and Remotion programmatic video.
---

# Domain Pack: Data Analytics & Media Production

Enable via `harness pack enable data-media` when building data pipelines or automated video/audio workflows.

## Focus Areas
1. **Data ETL (Polars)**: Lazy frames (`scan_parquet`/`scan_csv`), vectorized expressions over Python row loops, schema assertions on outputs.
2. **Media (FFmpeg / Remotion)**: Deterministic filter graphs, lossless intermediate checks, audio loudness normalization, frame-accurate renders.

## Done means
- Output dataset or rendered media artifact is validated on disk (schema/duration/resolution) with `exit 0`.
