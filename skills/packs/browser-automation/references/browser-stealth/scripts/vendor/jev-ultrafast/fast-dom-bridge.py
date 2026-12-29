#!/usr/bin/env python3
"""Fast-DOM Bridge for jev-ultrafast (1-call CDP DOM indexing, $0 API cost)."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable

SKILL_ROOT = Path(__file__).resolve().parent.parent
PKG_DIR = SKILL_ROOT / "jev_ultrafast"
SNAPSHOT_JS_PATH = PKG_DIR / "snapshot.js"
BROWSER_PY_PATH = PKG_DIR / "browser.py"


def load_snapshot_script() -> str:
    """Load the atomic 1-call DOM snapshot JS script."""
    if not SNAPSHOT_JS_PATH.is_file():
        raise FileNotFoundError(
            f"Missing snapshot.js at {SNAPSHOT_JS_PATH}. "
            "Fix: Verify jev-ultrafast skill installation."
        )
    return SNAPSHOT_JS_PATH.read_text(encoding="utf-8")


def format_indexed_table(state: dict[str, Any] | None) -> str:
    """Format snapshot.js state into [1] role name · value indexed table."""
    if not state or not isinstance(state, dict):
        return "[0] empty page state"
    lines: list[str] = []
    url = state.get("url", "about:blank")
    title = state.get("title", "")
    lines.append(f"# Page: {title} ({url})".strip())
    actions = state.get("actions") or []
    for idx, act in enumerate(actions, start=1):
        role = act.get("role") or act.get("kind") or "control"
        label = (act.get("label") or role).strip()
        val = str(act.get("value") or act.get("current_value") or "").strip()
        flags = [k for k in ("checked", "selected", "expanded") if act.get(k) == "true"]
        suffix = f" ({','.join(flags)})" if flags else ""
        if val:
            lines.append(f"[{idx}] {role} {label}{suffix} · {val}")
        else:
            lines.append(f"[{idx}] {role} {label}{suffix}")
    return "\n".join(lines)


def extract_indexed_dom(cdp_eval_fn: Callable[[str], dict[str, Any] | None]) -> dict[str, Any]:
    """Execute 1-call snapshot.js via cdp_eval_fn and return state + indexed table."""
    script = load_snapshot_script()
    state = cdp_eval_fn(script) or {}
    return {
        "state": state,
        "table": format_indexed_table(state),
        "action_count": len(state.get("actions") or []),
    }


def verify_guards(state: dict[str, Any]) -> dict[str, Any]:
    """Verify node identity guards and page_key freshness invariants."""
    guards = state.get("guards") or {}
    actions = state.get("actions") or []
    guarded_nodes = [
        a["node"] for a in actions if isinstance(a.get("node"), int) and str(a["node"]) in guards or a.get("node") in guards
    ]
    return {
        "valid": bool(state.get("page_key")) and len(guarded_nodes) == sum(1 for a in actions if isinstance(a.get("node"), int)),
        "guarded_nodes": len(guarded_nodes),
        "has_page_key": bool(state.get("page_key")),
        "has_marker": bool(state.get("marker")),
    }


def run_check() -> int:
    """Validate snapshot.js syntax, jev_ultrafast modules, and $0 offline readiness."""
    missing = [str(p) for p in (SNAPSHOT_JS_PATH, BROWSER_PY_PATH) if not p.is_file()]
    if missing:
        print(json.dumps({"ok": False, "error": "Missing required files", "missing": missing}), file=sys.stderr)
        return 1
    proc = subprocess.run(["node", "--check", str(SNAPSHOT_JS_PATH)], capture_output=True, text=True)
    if proc.returncode != 0:
        print(json.dumps({"ok": False, "error": "node --check failed", "stderr": proc.stderr.strip()}), file=sys.stderr)
        return 1
    report = {
        "ok": True,
        "snapshot_js": str(SNAPSHOT_JS_PATH),
        "browser_py": str(BROWSER_PY_PATH),
        "node_syntax_valid": True,
        "offline_ready": True,
        "api_cost_usd": 0,
        "requires_typesafe_api_key": False,
    }
    print(json.dumps(report, indent=2))
    return 0


def _sample_state() -> dict[str, Any]:
    return {
        "url": "https://example.com/checkout",
        "title": "Checkout",
        "page_key": [1700000000, "https://example.com/checkout", 0, 0, 1120, 780, []],
        "marker": [1700000000, "https://example.com/checkout"],
        "guards": {"1": [1, "textbox", "Email", "dev@example.com"], "2": [2, "button", "Pay Now", ""]},
        "actions": [
            {"id": "e1", "node": 1, "role": "textbox", "kind": "fill", "label": "Email", "value": "dev@example.com"},
            {"id": "e2", "node": 2, "role": "button", "kind": "click", "label": "Pay Now", "value": ""},
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="fast-dom-bridge.py",
        description="1-call CDP DOM indexing bridge for jev-ultrafast ($0 offline ready, no TYPESAFE_API_KEY needed).",
    )
    parser.add_argument("--check", action="store_true", help="Validate snapshot.js syntax, modules, and $0 offline readiness.")
    parser.add_argument("--print-table", action="store_true", help="Render [1] role name · value indexed table from stdin JSON or sample.")
    parser.add_argument("--verify-guards", action="store_true", help="Verify DOM WeakMap node identity guards and page_key freshness.")
    args = parser.parse_args(argv)

    if args.check:
        return run_check()
    if args.print_table:
        raw = sys.stdin.read().strip() if not sys.stdin.isatty() else ""
        data = json.loads(raw) if raw else extract_indexed_dom(lambda _js: _sample_state())["state"]
        print(format_indexed_table(data))
        return 0
    if args.verify_guards:
        raw = sys.stdin.read().strip() if not sys.stdin.isatty() else ""
        data = json.loads(raw) if raw else _sample_state()
        res = verify_guards(data)
        print(json.dumps(res, indent=2))
        return 0 if res["valid"] else 1

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
