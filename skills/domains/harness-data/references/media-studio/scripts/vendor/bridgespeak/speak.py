#!/usr/bin/env python3
# bridgespeak/scripts/speak.py
#
# Speak text aloud via OpenAI's gpt-realtime-2 model.
#
# Connects to wss://api.openai.com/v1/realtime, sends text, receives streamed
# pcm16 @ 24 kHz mono, wraps it as a WAV, and plays it on the system's native
# audio player. Single round-trip; no microphone capture, no two-way dialog.
#
# Exit codes:
#   0  success
#   2  bad usage / args
#   10 missing OPENAI_API_KEY
#   11 missing Python dependency (`websockets`)
#   12 OpenAI API error (auth / rate / model / protocol)
#   13 network / WebSocket failure
#   14 no audio player found and --no-play not set

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Optional

# ----- constants ------------------------------------------------------------

DEFAULT_MODEL = "gpt-realtime-2"
DEFAULT_VOICE = "marin"
SAMPLE_RATE = 24000  # gpt-realtime-2 emits pcm16 @ 24 kHz mono
CHANNELS = 1
SAMPLE_WIDTH = 2  # 16-bit
WS_URL = "wss://api.openai.com/v1/realtime?model={model}"
CONFIG_PATH_DEFAULT = Path.home() / ".config" / "bridgespeak" / "config.json"

# ----- API key resolution ---------------------------------------------------


def resolve_api_key() -> Optional[str]:
    key = os.environ.get("OPENAI_API_KEY")
    if key:
        return key.strip()

    config_path_env = os.environ.get("BRIDGESPEAK_CONFIG")
    config_path = Path(config_path_env) if config_path_env else CONFIG_PATH_DEFAULT
    if config_path.is_file():
        try:
            mode = config_path.stat().st_mode & 0o777
            if mode & 0o077:
                print(
                    f"bridgespeak: refusing to read {config_path} — "
                    f"permissions {oct(mode)} are too open. "
                    f"Run: chmod 600 {config_path}",
                    file=sys.stderr,
                )
                return None
            data = json.loads(config_path.read_text())
            key = data.get("openai_api_key")
            if isinstance(key, str) and key.strip():
                return key.strip()
        except (OSError, json.JSONDecodeError) as e:
            print(f"bridgespeak: could not read {config_path}: {e}", file=sys.stderr)
            return None

    return None


def print_setup_instructions() -> None:
    msg = (
        "bridgespeak: OPENAI_API_KEY not found.\n"
        "\n"
        "Set it for this shell:\n"
        "  export OPENAI_API_KEY=sk-...\n"
        "\n"
        "Or persist it (chmod-600 config file):\n"
        f"  mkdir -p {CONFIG_PATH_DEFAULT.parent}\n"
        "  printf '{\"openai_api_key\":\"sk-...\"}' > "
        f"{CONFIG_PATH_DEFAULT}\n"
        f"  chmod 600 {CONFIG_PATH_DEFAULT}\n"
        "\n"
        "Get a key at https://platform.openai.com/api-keys"
    )
    print(msg, file=sys.stderr)


# ----- WAV wrapping ---------------------------------------------------------


def pcm16_to_wav_bytes(pcm: bytes) -> bytes:
    """Wrap raw PCM16 little-endian mono @ 24 kHz in a 44-byte RIFF header."""
    byte_rate = SAMPLE_RATE * CHANNELS * SAMPLE_WIDTH
    block_align = CHANNELS * SAMPLE_WIDTH
    data_size = len(pcm)
    return (
        b"RIFF"
        + struct.pack("<I", 36 + data_size)
        + b"WAVE"
        + b"fmt "
        + struct.pack("<I", 16)         # subchunk1size
        + struct.pack("<H", 1)          # audio format = PCM
        + struct.pack("<H", CHANNELS)
        + struct.pack("<I", SAMPLE_RATE)
        + struct.pack("<I", byte_rate)
        + struct.pack("<H", block_align)
        + struct.pack("<H", SAMPLE_WIDTH * 8)
        + b"data"
        + struct.pack("<I", data_size)
        + pcm
    )


# ----- audio playback -------------------------------------------------------


def detect_player() -> Optional[list[str]]:
    """Return argv prefix for a system audio player that accepts WAV by path,
    or None if nothing usable is found."""
    if sys.platform == "darwin":
        if shutil.which("afplay"):
            return ["afplay"]
    elif sys.platform.startswith("linux"):
        for tool, prefix in (
            ("paplay", ["paplay"]),
            ("aplay", ["aplay", "-q"]),
            ("ffplay", ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet"]),
            ("mpv", ["mpv", "--no-video", "--really-quiet"]),
        ):
            if shutil.which(tool):
                return prefix
    elif sys.platform == "win32":
        if shutil.which("ffplay"):
            return ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet"]
        if shutil.which("powershell"):
            # special-cased downstream; sentinel
            return ["__winsound__"]
    # Last resort: ffplay anywhere
    if shutil.which("ffplay"):
        return ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet"]
    return None


def play_wav(path: Path, player: list[str]) -> None:
    if player == ["__winsound__"]:
        ps = (
            "$p = New-Object Media.SoundPlayer "
            f"'{path}'; $p.PlaySync()"
        )
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps],
            check=True,
        )
        return
    subprocess.run([*player, str(path)], check=True)


def is_probably_headless() -> bool:
    if sys.platform == "darwin" or sys.platform == "win32":
        return False
    return (
        not os.environ.get("DISPLAY")
        and not os.environ.get("WAYLAND_DISPLAY")
    )


# ----- Realtime client ------------------------------------------------------


async def synthesize(
    text: str,
    voice: str,
    model: str,
    instructions: Optional[str],
    api_key: str,
) -> bytes:
    """Open a WebSocket, request audio for `text`, return raw PCM16 bytes."""
    try:
        import websockets
        from websockets.exceptions import WebSocketException
    except ImportError:
        print(
            "bridgespeak: missing dependency `websockets`.\n"
            "Install it with:\n"
            "  python3 -m pip install --user websockets\n"
            "  (or: pip install websockets)",
            file=sys.stderr,
        )
        sys.exit(11)

    url = WS_URL.format(model=model)
    headers = [("Authorization", f"Bearer {api_key}")]

    audio_chunks: list[bytes] = []

    try:
        async with websockets.connect(
            url, additional_headers=headers, max_size=None
        ) as ws:
            session_update = {
                "type": "session.update",
                "session": {
                    "type": "realtime",
                    "model": model,
                    "output_modalities": ["audio"],
                    "audio": {
                        "output": {
                            "format": "pcm16",
                            "voice": voice,
                        },
                    },
                },
            }
            if instructions:
                session_update["session"]["instructions"] = instructions

            await ws.send(json.dumps(session_update))

            await ws.send(
                json.dumps(
                    {
                        "type": "conversation.item.create",
                        "item": {
                            "type": "message",
                            "role": "user",
                            "content": [{"type": "input_text", "text": text}],
                        },
                    }
                )
            )
            await ws.send(
                json.dumps(
                    {
                        "type": "response.create",
                        "response": {"output_modalities": ["audio"]},
                    }
                )
            )

            async for raw in ws:
                evt = json.loads(raw)
                etype = evt.get("type", "")

                # The GA event name is response.output_audio.delta.
                # Older snapshots emit response.audio.delta as an alias.
                if etype in (
                    "response.output_audio.delta",
                    "response.audio.delta",
                ):
                    delta = evt.get("delta")
                    if delta:
                        audio_chunks.append(base64.b64decode(delta))
                elif etype in (
                    "response.output_audio.done",
                    "response.audio.done",
                ):
                    pass  # audio stream ended; wait for response.done
                elif etype == "response.done":
                    break
                elif etype == "error":
                    err = evt.get("error", {})
                    print(
                        f"bridgespeak: OpenAI API error: "
                        f"{err.get('type', '?')}: {err.get('message', evt)}",
                        file=sys.stderr,
                    )
                    sys.exit(12)
    except WebSocketException as e:
        print(f"bridgespeak: WebSocket failure: {e}", file=sys.stderr)
        sys.exit(13)
    except OSError as e:
        print(f"bridgespeak: network failure: {e}", file=sys.stderr)
        sys.exit(13)

    return b"".join(audio_chunks)


# ----- CLI ------------------------------------------------------------------


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="speak",
        description="Speak text aloud via OpenAI gpt-realtime-2.",
    )
    parser.add_argument("text", help="Text to speak.")
    parser.add_argument(
        "--voice",
        default=DEFAULT_VOICE,
        help=f"Voice name (default: {DEFAULT_VOICE}). "
        "Choices include alloy, ash, ballad, coral, echo, sage, shimmer, "
        "verse, marin, cedar.",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_MODEL,
        help=f"Realtime model id (default: {DEFAULT_MODEL}).",
    )
    parser.add_argument(
        "--instructions",
        default=None,
        help="Free-text style guidance, e.g. 'speak slowly and warmly'.",
    )
    parser.add_argument(
        "--no-play",
        action="store_true",
        help="Do not play audio. Write the WAV to disk and print its path.",
    )
    parser.add_argument(
        "--output",
        default=None,
        help="Write WAV to this path. Implies --no-play unless a player is "
        "available and --play is set.",
    )

    args = parser.parse_args()

    if not args.text.strip():
        print("bridgespeak: empty text.", file=sys.stderr)
        return 2

    api_key = resolve_api_key()
    if not api_key:
        print_setup_instructions()
        return 10

    pcm = asyncio.run(
        synthesize(
            text=args.text,
            voice=args.voice,
            model=args.model,
            instructions=args.instructions,
            api_key=api_key,
        )
    )

    if not pcm:
        print(
            "bridgespeak: no audio returned from API "
            "(empty response).",
            file=sys.stderr,
        )
        return 12

    wav = pcm16_to_wav_bytes(pcm)

    # Determine output path
    out_path: Path
    if args.output:
        out_path = Path(args.output).expanduser().resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(wav)
        keep_file = True
    else:
        fd, tmpname = tempfile.mkstemp(prefix="bridgespeak-", suffix=".wav")
        os.close(fd)
        out_path = Path(tmpname)
        out_path.write_bytes(wav)
        keep_file = False

    # Decide whether to play
    headless = is_probably_headless()
    player = None if (args.no_play or headless) else detect_player()

    try:
        if player:
            try:
                play_wav(out_path, player)
            except subprocess.CalledProcessError as e:
                print(
                    f"bridgespeak: playback failed ({e}). "
                    f"WAV written to {out_path}",
                    file=sys.stderr,
                )
                keep_file = True
                return 14
        else:
            if args.output or args.no_play:
                print(str(out_path))
            else:
                # Auto-fell-back to file mode (no player / headless).
                print(
                    "bridgespeak: no audio player detected (or headless "
                    "environment). WAV written to:",
                    file=sys.stderr,
                )
                print(str(out_path))
                keep_file = True
    finally:
        if not keep_file and out_path.exists():
            try:
                out_path.unlink()
            except OSError:
                pass

    return 0


if __name__ == "__main__":
    sys.exit(main())
