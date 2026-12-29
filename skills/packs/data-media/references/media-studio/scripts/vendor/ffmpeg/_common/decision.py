"""Stream timing and frame-rate extraction helpers."""
from typing import Any, Dict, Optional, Tuple


def frame_rate(probe_data: Dict[str, Any]) -> Optional[float]:
    for s in probe_data.get("streams", []) or []:
        if s.get("codec_type") != "video":
            continue
        raw = s.get("avg_frame_rate") or s.get("r_frame_rate") or ""
        if "/" in str(raw):
            num, den = str(raw).split("/", 1)
            try:
                n, d = float(num), float(den)
                if d > 0 and n > 0:
                    return n / d
            except ValueError:
                continue
    return None


def stream_starts(probe_data: Dict[str, Any]) -> Tuple[float, float]:
    v_start, a_start = 0.0, 0.0
    for s in probe_data.get("streams", []) or []:
        try:
            st = float(s.get("start_time") or 0.0)
        except (TypeError, ValueError):
            st = 0.0
        if s.get("codec_type") == "video" and v_start == 0.0:
            v_start = st
        elif s.get("codec_type") == "audio" and a_start == 0.0:
            a_start = st
    return v_start, a_start
