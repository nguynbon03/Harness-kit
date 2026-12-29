"""Media probe constants and pixel-aspect helpers."""
from typing import Any, Dict, Optional

SILENT_PEAK_DBFS = -90.0


def _extract_video(data: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not isinstance(data, dict):
        return None
    if data.get("codec_type") == "video" or "sample_aspect_ratio" in data:
        return data
    if isinstance(data.get("video"), dict):
        return data["video"]
    for s in data.get("streams", []) or []:
        if isinstance(s, dict) and s.get("codec_type") == "video":
            return s
    return None


def square_pixels(video_or_probe: Optional[Dict[str, Any]]) -> str:
    """Return FFmpeg filter fragment to square non-square pixels, or '' when already square."""
    v = _extract_video(video_or_probe)
    if not v:
        return ""
    sar = str(v.get("sample_aspect_ratio") or "1:1")
    if sar in ("1:1", "0:1", "", "N/A"):
        return ""
    return "scale=iw*sar:ih,setsar=1"


def square_pixels_note(video_or_probe: Optional[Dict[str, Any]], flag: str = "--input") -> str:
    v = _extract_video(video_or_probe) or {}
    sar = v.get("sample_aspect_ratio") or "non-1:1"
    return f"{flag} has non-square SAR ({sar}); squared to 1:1 display aspect"
