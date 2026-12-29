"""Platform frame & safe-zone presets for vendored FFmpeg helper scripts."""
from typing import Dict, List, Optional

_SAFE_VERTICAL = {"top": 0.14, "bottom": 0.22, "left": 0.06, "right": 0.12}
_SAFE_LANDSCAPE = {"top": 0.08, "bottom": 0.12, "left": 0.05, "right": 0.05}
_SAFE_SQUARE = {"top": 0.08, "bottom": 0.14, "left": 0.06, "right": 0.06}

PLATFORMS: Dict[str, Dict[str, object]] = {
    "youtube": {"width": 1920, "height": 1080, "fps": 30.0, "label": "YouTube 16:9", "safe": _SAFE_LANDSCAPE},
    "reels": {"width": 1080, "height": 1920, "fps": 30.0, "label": "Instagram Reels 9:16", "safe": _SAFE_VERTICAL},
    "tiktok": {"width": 1080, "height": 1920, "fps": 30.0, "label": "TikTok 9:16", "safe": _SAFE_VERTICAL},
    "shorts": {"width": 1080, "height": 1920, "fps": 30.0, "label": "YouTube Shorts 9:16", "safe": _SAFE_VERTICAL},
    "square": {"width": 1080, "height": 1080, "fps": 30.0, "label": "Square 1:1", "safe": _SAFE_SQUARE},
    "x": {"width": 1280, "height": 720, "fps": 30.0, "label": "X / Twitter 16:9", "safe": _SAFE_LANDSCAPE},
    "linkedin": {"width": 1920, "height": 1080, "fps": 30.0, "label": "LinkedIn 16:9", "safe": _SAFE_LANDSCAPE},
}

PLATFORM_CHOICES: List[str] = sorted(PLATFORMS.keys())


def resolve(name: Optional[str]) -> Optional[str]:
    """Resolve platform preset key by case-insensitive name."""
    if not name:
        return None
    key = str(name).strip().lower()
    return key if key in PLATFORMS else None
