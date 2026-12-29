---
name: media-studio
description: FFmpeg audio/video processing, waveform/silence tools, Remotion/HyperFrames rendering, CapCut JSON hybrid safety, and BridgeSpeak TTS. Use when cutting video or generating speech. Not for database migrations.
layer: skill
kit: memory-media-kit
trigger_keywords: remotion, hyperframes, capcut, opencut, draft_content.json, ffmpeg, video, tts, voice, subtitle, dựng video, giọng đọc
user-invocable: false
---

# `media-studio`

> Department: `memory-media-kit` | Non-destructive FFmpeg pipelines, BridgeSpeak offline TTS, HyperFrames deterministic rendering, and CapCut JSON hybrid safety.

## Inputs
- Source audio/video media, HyperFrames composition directory, CapCut draft folder (`draft_content.json` / `draft_info.json`), and task spec from `_ai/tasks/TASK-XX/spec.md` and `_ai/HANDOFF.md`.

## References
| Reference | When to read |
| :--- | :--- |
| [FFmpeg, Audio Sync & BridgeSpeak Guide](references/ffmpeg-remotion-guide.md) | Probing streams, trimming silence (`silence.py`), aligning waveforms (`sync.py`/`waveform.py`), or generating offline TTS (`speak.py`). |
| [HyperFrames + CapCut JSON Hybrid Playbook](references/hyperframes-capcut-hybrid-guide.md) | Choosing video engines, mutating local CapCut JSON drafts (`80/20` hybrid), or hardening HyperFrames HTML/GSAP compositions. |

## Procedure
1. Look: Recall prior media render scars via `mykit memory recall "ffmpeg capcut hyperframes"` and `~/.mykit/brain/canon/`, inspect stream metadata with `ffprobe`, and open only the matching guide in `## References`.
2. Process audio & FFmpeg non-destructively: Measure sample rate, codec, and `-16 LUFS` loudness first; synthesize voiceovers with `scripts/vendor/bridgespeak/speak.py` and trim dead air via `scripts/vendor/ffmpeg/silence.py` while preserving `120–180ms` breath margins.
3. Lock visual cuts to measured audio: Compute exact frame counts (`Math.ceil(audioSec * fps)`) via `scripts/vendor/ffmpeg/sync.py` and `scripts/vendor/ffmpeg/waveform.py` before sequencing subtitles or scene transitions; keep intermediate chunks in scratch directories.
4. Guard CapCut drafts & HyperFrames compositions: For CapCut drafts, run `scripts/capcut-hyperframes-guard.mjs` first, write `.bak` backups + atomic renames (`O_NOFOLLOW`), update nested `Timelines/<id>/draft_info.json` when newer, and abort on JianYing v6.0+ AES binary encryption. For HyperFrames, pin versions (`npx --no-install`), vendor all assets locally, keep `start + duration <= rootDuration`, and render under offline/CSP isolation.
5. Hand off for independent review (`Hunter != Verifier`): `media-producer` builds the pipeline or draft mutation; `code-reviewer` audits guard compliance and asset hygiene.
6. Verify: Run `node "$HOME/.mykit/skills/media-studio/scripts/media-memory-gate.mjs"` (passing the target CapCut/HyperFrames directory when applicable). Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| :--- | :--- |
| Estimating subtitle or scene timestamps from word counts | Causes cumulative lip/caption drift; instead measure rendered TTS/audio duration and align frames via `scripts/vendor/ffmpeg/sync.py`. |
| Editing root `draft_content.json` in place without `.bak` or nested timeline check | Corrupts CapCut projects or gets overwritten by `Timelines/<id>/draft_info.json`; always run `scripts/capcut-hyperframes-guard.mjs` and atomic rename backups first. |
| Loading remote CDN JS, web fonts, or `Math.random()` inside HyperFrames HTML | Introduces SSRF/supply-chain risk and non-deterministic frames; always vendor `./vendor/` + `./assets/` locally and enforce offline CSP during render. |
| Attempting heuristic overwrites on JianYing v6.0+ encrypted drafts | Destroys binary AES payloads; instead fail closed immediately and switch to a pinned desktop version, OpenCut, or HyperFrames. |

## Done means
- [ ] Audio streams are probed before transcoding, trimmed with natural breath margins, and frame-locked to measured durations.
- [ ] Any CapCut draft edit preserves `.bak` snapshots, respects nested `Timelines/`, and passes `scripts/capcut-hyperframes-guard.mjs`.
- [ ] Any HyperFrames project uses pinned `--no-install` binaries, vendored local assets, and deterministic seekable timelines within root `data-duration`.
- [ ] `node "$HOME/.mykit/skills/media-studio/scripts/media-memory-gate.mjs"` exited `0` after the final edit with zero stray media chunks in source folders.

## Guard
- Alone: Probes media files, inspects CapCut/HyperFrames trees via `scripts/capcut-draft-inspector.mjs` and `scripts/hyperframes-inspector.mjs`, and runs `scripts/media-memory-gate.mjs`.
- Asks first: Before overwriting original source recordings, mutating user CapCut draft directories, or installing unpinned media binaries.
- Never: Mutate encrypted JianYing v6.0+ drafts, allow remote network fetches inside HyperFrames renders, or claim done before `scripts/media-memory-gate.mjs` exits `0`.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-12-01 v3.13.0: Added HyperFrames + CapCut JSON Hybrid playbook (`references/hyperframes-capcut-hybrid-guide.md`), deterministic safety/security guard (`scripts/capcut-hyperframes-guard.mjs`), and unit tests.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/media-studio/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/memory-media-kit` so agents compose multiple skills.
