# Media Studio Guide — FFmpeg Processing, Audio-Synced Remotion & Offline BridgeSpeak TTS

> Operational playbook for `skills/media-studio/scripts/` tools.

## 1. Bundled Deterministic Scripts (`scripts/vendor/`)
- **Silence Detection & Trimming**: `python3 skills/media-studio/scripts/vendor/ffmpeg/silence.py <input>` — detect dead air ranges cleanly before cutting so speech syllables are never clipped.
- **Audio/Video Lip & Timeline Sync**: `python3 skills/media-studio/scripts/vendor/ffmpeg/sync.py` — align narration tracks to scene keyframes deterministically instead of guessing frame offsets.
- **Waveform Visualization**: `python3 skills/media-studio/scripts/vendor/ffmpeg/waveform.py` — inspect amplitude peaks when matching captions or sound effects.
- **Offline TTS Synthesis (`BridgeSpeak`)**: `python3 skills/media-studio/scripts/vendor/bridgespeak/speak.py` — synthesize clean narration locally with zero external API lock-in.

## 2. Remotion Audio-Driven Scene Timing Workflow
1. Generate or clean voiceover track first (`silence.py` + `speak.py`), then measure exact duration in seconds/frames (`durationInFrames = Math.ceil(audioSec * fps)`).
2. Lock scene transitions (`<Sequence from={...} durationInFrames={...}>`) directly to measured audio cue points rather than hardcoded guesses.
3. Preview props in Remotion Studio before running full MP4 encode; isolate assets cleanly outside source folders.

## 3. Verification Gate
- Run `node skills/media-studio/scripts/media-memory-gate.mjs` after every edit to media automation scripts to validate Python AST syntax and `ffmpeg` availability (`exit 0`).
