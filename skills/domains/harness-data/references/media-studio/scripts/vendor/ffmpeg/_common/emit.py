"""Emission and diagnostic helpers for vendored FFmpeg scripts."""
import sys
from typing import Any, Dict, List, Optional

WARNINGS: List[Dict[str, Any]] = []
SKIPS: List[Dict[str, Any]] = []


def warn(msg: str, code: Optional[str] = None, **kv: Any) -> None:
    entry: Dict[str, Any] = {"message": str(msg), **({"code": code} if code else {}), **kv}
    WARNINGS.append(entry)
    prefix = f"WARN [{code}]" if code else "WARN"
    print(f"{prefix}: {msg}", file=sys.stderr)


def note(msg: str, *_args: Any, **_kv: Any) -> None:
    print(f"NOTE: {msg}", file=sys.stderr)


def refuse(kind: str, code: Optional[str] = None, msg: Optional[str] = None, exit_code: int = 2, **_kv: Any) -> None:
    text = msg or code or kind
    print(f"REFUSED [{kind}{f'/{code}' if code else ''}]: {text}", file=sys.stderr)
    sys.exit(exit_code)


def record_skip(stage_or_reason: str, detail: Any = "", **kv: Any) -> None:
    SKIPS.append({"stage": str(stage_or_reason), "detail": str(detail), **kv})


def absorb_stage_hw(stage: Any = None, doc: Any = None, *_args: Any, **_kwargs: Any) -> Dict[str, Any]:
    return {"stage": stage, "hw": (doc.get("hw") if isinstance(doc, dict) else None)}
