"""Subprocess error classification helper for FFmpeg tools."""
import sys
from typing import Any


def fail_if_classified(proc: Any, context: str = "ffmpeg") -> None:
    rc = getattr(proc, "returncode", 0)
    if rc and rc != 0:
        stderr = getattr(proc, "stderr", "") or ""
        print(f"ERROR ({context}, exit {rc}): {str(stderr).strip()[:400]}", file=sys.stderr)
        sys.exit(rc)
