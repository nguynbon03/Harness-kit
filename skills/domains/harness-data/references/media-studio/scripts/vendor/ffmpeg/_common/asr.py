"""Optional ASR shim for filler detection in silence.py."""
from typing import Any, Dict, List, Optional, Tuple

ENGINE_CHOICES: List[str] = ["whisper", "faster-whisper", "parakeet"]
PARAKEET_ENGINES = frozenset({"parakeet"})


def transcribe(*_args: Any, **_kwargs: Any) -> List[Tuple[float, float, str]]:
    return []


def transcribe_words_result(*_args: Any, **_kwargs: Any) -> Dict[str, Any]:
    return {"words": [], "engine": "whisper", "available": False}


def available() -> bool:
    return False
