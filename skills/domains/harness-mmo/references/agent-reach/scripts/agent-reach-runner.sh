#!/usr/bin/env bash
# Executable CLI Runner for Panniantong/Agent-Reach (agent-reach)
set -euo pipefail
CLI_BIN="$(command -v agent-reach 2>/dev/null || echo "$HOME/.local/bin/agent-reach")"
if [ -x "$CLI_BIN" ]; then
  if [ $# -eq 0 ]; then
    exec "$CLI_BIN" help
  else
    exec "$CLI_BIN" "$@"
  fi
else
  echo "[agent-reach] Bound CLI not found at $CLI_BIN"
  exit 1
fi
