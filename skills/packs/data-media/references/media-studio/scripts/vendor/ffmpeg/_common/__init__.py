"""Self-contained stdlib + ffmpeg/ffprobe runtime helpers aligned with silence.py, sync.py & waveform.py."""
import argparse
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import types
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple, Union

from . import asr, decision, emit as _emit, probe as _probe, runner

STATE = types.SimpleNamespace(
    verbose=False, dry_run=False, json=False, overwrite=False, hw=False, hw_source="auto", commands=[]
)
X264_PRESETS: List[str] = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"]
FILLER_WORDS: Dict[str, set] = {
    "en": {"um", "uh", "erm", "hmm", "ah", "er"},
    "vi": {"ờ", "à", "ừm", "ờm"},
}
FILLER_AMBIGUOUS: Dict[str, set] = {"en": {"like", "so", "well", "right", "actually"}}
FILLER_DISCOURSE_MARKERS: Dict[str, set] = {"en": {"you know", "i mean", "kind of", "sort of"}}
FILLER_PAD = 0.04


def die(msg: str, code: int = 1, kind: str = "error", **_kv: Any) -> None:
    print(f"ERROR [{kind}]: {msg}", file=sys.stderr)
    sys.exit(int(code))


def info(msg: str, *args: Any) -> None:
    if STATE.verbose:
        print(msg % args if args else str(msg), file=sys.stderr)


def emit(output_or_data: Any = None, **kwargs: Any) -> None:
    if STATE.json or kwargs:
        payload: Dict[str, Any] = dict(kwargs)
        if output_or_data is not None and "output" not in payload:
            payload["output"] = output_or_data
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    elif isinstance(output_or_data, (dict, list)):
        print(json.dumps(output_or_data, indent=2, ensure_ascii=False))
    elif output_or_data is not None:
        print(str(output_or_data))


def print_json(data: Any) -> None:
    print(json.dumps(data, indent=2, ensure_ascii=False))


def fmt_secs(seconds: Optional[float]) -> str:
    s = max(0.0, float(seconds or 0.0))
    m, rem = divmod(s, 60.0)
    h, m = divmod(m, 60.0)
    return f"{int(h):02d}:{int(m):02d}:{rem:06.3f}" if h >= 1 else f"{int(m):02d}:{rem:06.3f}"


def require_tool(name: str) -> str:
    found = shutil.which(name)
    if not found:
        die(f"Required binary '{name}' not found on PATH.", kind="tool")
    return found


def add_common(ap: argparse.ArgumentParser) -> None:
    ap.add_argument("-y", "--yes", "--overwrite", dest="overwrite", action="store_true", help="overwrite existing output")
    ap.add_argument("--dry-run", action="store_true", help="print ffmpeg command without executing")
    ap.add_argument("--json", action="store_true", help="emit JSON output")
    ap.add_argument("-v", "--verbose", action="store_true", help="verbose logging")


def apply_common(args: argparse.Namespace) -> None:
    STATE.overwrite = bool(getattr(args, "overwrite", False))
    STATE.dry_run = bool(getattr(args, "dry_run", False))
    STATE.json = bool(getattr(args, "json", False))
    STATE.verbose = bool(getattr(args, "verbose", False))
    STATE.commands = []


def child_args(args: Optional[argparse.Namespace] = None) -> List[str]:
    out: List[str] = []
    if getattr(args, "overwrite", STATE.overwrite):
        out.append("--overwrite")
    if getattr(args, "dry_run", STATE.dry_run):
        out.append("--dry-run")
    if getattr(args, "verbose", STATE.verbose):
        out.append("-v")
    return out


def ffmpeg_base(overwrite: Optional[bool] = None) -> List[str]:
    ov = STATE.overwrite if overwrite is None else overwrite
    return [require_tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-nostdin", "-y" if ov else "-n"]


def run(cmd: Sequence[str], check: bool = True, capture: bool = False) -> subprocess.CompletedProcess:
    STATE.commands.append(" ".join(str(c) for c in cmd))
    if STATE.dry_run:
        return subprocess.CompletedProcess(list(cmd), 0, "", "")
    return subprocess.run(list(cmd), check=check, text=True, capture_output=capture)


def run_analysis(cmd: Sequence[str], check: bool = False, text: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(list(cmd), check=check, text=text, capture_output=True)


def run_tool(cmd: Sequence[str]) -> subprocess.CompletedProcess:
    argv = list(cmd)
    if not argv or not os.path.exists(argv[0]):
        die(f"Helper script not found: {argv[0] if argv else ''}", kind="tool")
    return subprocess.run([sys.executable, "-B", *argv], check=False, text=True, capture_output=True)


def probe(path: str, role: str = "input") -> Dict[str, Any]:
    if not path or not os.path.exists(path):
        if STATE.dry_run and role == "output":
            return {"video": {}, "audio": {}, "duration": 0.0, "streams": [], "format": {}}
        die(f"{role} file not found: {path}", kind="input")
    require_tool("ffprobe")
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path],
        check=False, text=True, capture_output=True,
    )
    if proc.returncode != 0:
        die(f"ffprobe failed on {path}: {(proc.stderr or '').strip()[:240]}", kind="input")
    raw = json.loads(proc.stdout or "{}")
    streams = raw.get("streams") or []
    fmt = raw.get("format") or {}
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
    audio = audio_streams[0] if audio_streams else None
    try:
        dur = float(fmt.get("duration") or (audio or video or {}).get("duration") or 0.0)
    except (TypeError, ValueError):
        dur = 0.0
    return {"video": video, "audio": audio, "audio_streams": audio_streams, "duration": dur, "streams": streams, "format": fmt}


def default_output(input_path: str, suffix: str, ext: Optional[str] = None) -> str:
    stem, cur_ext = os.path.splitext(input_path)
    out_ext = ext if ext else (cur_ext or ".mp4")
    if out_ext and not out_ext.startswith("."):
        out_ext = "." + out_ext
    return f"{stem}_{suffix}{out_ext}"


def is_audio_output(path: str) -> bool:
    return os.path.splitext(str(path).lower())[1] in {".mp3", ".wav", ".flac", ".aac", ".m4a", ".ogg", ".opus"}


def _iter_paths(paths: Union[str, Sequence[Optional[str]]]) -> List[str]:
    if isinstance(paths, (list, tuple, set)):
        return [str(p) for p in paths if p]
    return [str(paths)] if paths else []


def _check_output_path(paths: Union[str, Sequence[Optional[str]]]) -> None:
    for p in _iter_paths(paths):
        if os.path.isdir(p):
            die(f"Output path is an existing directory: {p}", kind="input")


def refuse_output_is_input(output_path: str, *inputs: Optional[str]) -> None:
    if not output_path:
        return
    out_real = os.path.realpath(output_path)
    for inp in inputs:
        if inp and os.path.realpath(inp) == out_real:
            _emit.refuse("input", "output_is_input", f"Output path matches input path: {output_path}")


def refuse_existing_outputs(paths: Union[str, Sequence[Optional[str]]], *more: Optional[str]) -> None:
    if STATE.overwrite:
        return
    all_paths = _iter_paths(paths) + [str(m) for m in more if m]
    for p in all_paths:
        if os.path.exists(p):
            _emit.refuse("output", "output_exists", f"Output already exists (pass --overwrite): {p}")


def guard_sidecar(sidecar: Optional[str], *inputs: Optional[str], siblings: Iterable[Optional[str]] = ()) -> None:
    if not sidecar:
        return
    _check_output_path([sidecar])
    refuse_output_is_input(sidecar, *inputs, *list(siblings))
    refuse_existing_outputs([sidecar])


def sibling_temp(target: str, label: str = "tmp") -> str:
    parent = os.path.dirname(os.path.abspath(target)) or "."
    stem, ext = os.path.splitext(os.path.basename(target))
    return os.path.join(parent, f".{stem}_{label}_{os.getpid()}{ext or '.mp4'}")


def read_text_or_die(path: str, label: str = "file") -> str:
    if not path or not os.path.exists(path):
        die(f"{label} not found: {path}", kind="input")
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def x264_args(crf: int = 18, preset: str = "medium") -> List[str]:
    return ["-c:v", "libx264", "-preset", str(preset), "-crf", str(crf), "-pix_fmt", "yuv420p"]


def video_args(_meta: Any = None, crf: int = 18, preset: str = "medium") -> List[str]:
    return x264_args(crf=crf, preset=preset)


def aac_args(bitrate: str = "192k") -> List[str]:
    return ["-c:a", "aac", "-b:a", bitrate]


def audio_codec_for(output_path: str, bitrate: str = "192k") -> List[str]:
    ext = os.path.splitext(str(output_path).lower())[1]
    if ext == ".wav":
        return ["-c:a", "pcm_s16le"]
    if ext == ".flac":
        return ["-c:a", "flac"]
    return aac_args(bitrate)


def still_input_args(_image_path: str) -> List[str]:
    return []


def validate_color(color: str, flag: str = "--color") -> str:
    c = str(color or "").strip()
    if not c or not re.match(r"^[A-Za-z0-9#_|@.:-]+$", c):
        die(f"Invalid FFmpeg color for {flag}: {color!r}", kind="input")
    return c


def draws_chroma(colors: Sequence[str], _meta: Any = None) -> bool:
    achromatic = {"black", "white", "gray", "grey", "#000000", "#ffffff", "#000", "#fff"}
    return any(str(c or "").strip().lower() not in achromatic for c in (colors or []))


def rgb_chain_to_bt709(_meta: Any = None, pix_fmt: str = "yuv420p") -> str:
    return f",scale=out_color_matrix=bt709,format={pix_fmt}"


def pad_filters(width: int, height: int, mode: str = "color", bg: str = "black", _blur: int = 20) -> str:
    col = "black" if mode == "blur" else bg
    return f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color={col},setsar=1"


def load_brand(_path: Optional[str] = None) -> Dict[str, Any]:
    return {}


def detect_silences(path: str, threshold_db: float = -35.0, min_duration: float = 0.6) -> List[Tuple[float, float]]:
    require_tool("ffmpeg")
    proc = run_analysis(
        ["ffmpeg", "-hide_banner", "-i", path, "-af", f"silencedetect=noise={threshold_db}dB:d={min_duration}", "-f", "null", "-"]
    )
    spans: List[Tuple[float, float]] = []
    start: Optional[float] = None
    for line in (proc.stderr or "").splitlines():
        m1 = re.search(r"silence_start:\s*([0-9.]+)", line)
        if m1:
            start = float(m1.group(1))
            continue
        m2 = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m2 and start is not None:
            spans.append((start, float(m2.group(1))))
            start = None
    return spans


def measured_level_dbfs(
    path: str,
    start: float = 0.0,
    duration: Optional[float] = None,
    *,
    seconds: Optional[float] = None,
    audio_stream: int = 0,
) -> Optional[Dict[str, float]]:
    require_tool("ffmpeg")
    cmd = ["ffmpeg", "-hide_banner", "-nostdin"]
    if start:
        cmd += ["-ss", str(start)]
    dur = seconds if seconds is not None else duration
    if dur:
        cmd += ["-t", str(dur)]
    cmd += ["-i", path, "-map", f"0:a:{audio_stream}", "-af", "volumedetect", "-f", "null", "-"]
    proc = run_analysis(cmd)
    stderr = proc.stderr or ""
    mean_m = re.search(r"mean_volume:\s*(-?[0-9.]+)\s*dB", stderr)
    max_m = re.search(r"max_volume:\s*(-?[0-9.]+)\s*dB", stderr)
    if not mean_m and not max_m:
        return None
    mean_db = float(mean_m.group(1)) if mean_m else float(max_m.group(1))
    peak_db = float(max_m.group(1)) if max_m else mean_db
    return {"mean_dbfs": mean_db, "peak_dbfs": peak_db}


def decode_pcm_mono(path: str, sample_rate: int = 8000, seconds: Optional[float] = None, start: float = 0.0) -> List[float]:
    require_tool("ffmpeg")
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin"]
    if start:
        cmd += ["-ss", str(start)]
    cmd += ["-i", path]
    if seconds:
        cmd += ["-t", str(seconds)]
    cmd += ["-ac", "1", "-ar", str(sample_rate), "-f", "s16le", "-"]
    proc = subprocess.run(cmd, check=False, capture_output=True)
    if proc.returncode != 0:
        die(f"ffmpeg PCM decode failed for {path}", kind="input")
    raw = proc.stdout
    count = len(raw) // 2
    if count == 0:
        return []
    return [s / 32768.0 for s in struct.unpack(f"<{count}h", raw[: count * 2])]


def rms_envelope(samples: Sequence[float], window: int = 160, full_blocks_only: bool = False, remove_mean: bool = False) -> List[float]:
    if not samples or window <= 0:
        return []
    limit = (len(samples) // window) * window if full_blocks_only else len(samples)
    out: List[float] = []
    for i in range(0, limit, window):
        chunk = samples[i : i + window]
        if chunk:
            out.append(math.sqrt(sum(x * x for x in chunk) / len(chunk)))
    if remove_mean and out:
        mean = sum(out) / len(out)
        out = [x - mean for x in out]
    return out


def filler_spans(_words: Any = None, _targets: Any = None, pad: float = 0.0, stats: Optional[Dict[str, Any]] = None) -> List[Tuple[float, float]]:
    if isinstance(stats, dict):
        stats.setdefault("matched", 0)
    return []


__all__ = [
    "STATE", "X264_PRESETS", "FILLER_WORDS", "FILLER_AMBIGUOUS", "FILLER_DISCOURSE_MARKERS", "FILLER_PAD",
    "asr", "decision", "runner", "die", "info", "emit", "print_json", "fmt_secs", "require_tool",
    "add_common", "apply_common", "child_args", "ffmpeg_base", "run", "run_analysis", "run_tool",
    "probe", "default_output", "is_audio_output", "_check_output_path", "refuse_output_is_input",
    "refuse_existing_outputs", "guard_sidecar", "sibling_temp", "read_text_or_die", "x264_args",
    "video_args", "aac_args", "audio_codec_for", "still_input_args", "validate_color", "draws_chroma",
    "rgb_chain_to_bt709", "pad_filters", "load_brand", "detect_silences", "measured_level_dbfs",
    "decode_pcm_mono", "rms_envelope", "filler_spans",
]
