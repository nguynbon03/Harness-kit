# oraios/serena (LSP Semantic Code Engine) — CLI Reference & Command Schema (serena)

- **Repo ID**: #13
- **Cluster**: Cluster 3 — AST Code Navigation & Token Compression
- **Primary Skill**: `$HOME/.mykit/skills/debug-ast-compress/SKILL.md`
- **Bound CLI Binary**: `$HOME/.local/bin/serena`
- **Dedicated Subagent**: `lsp-index-engineer`
- **Auto-Trigger Keywords**: `serena`, `lsp`, `symbol`, `kế thừa`, `extends`, `gọi ở đâu`, `tham chiếu`

## 1. Core Architectural Essence

- **Essence**: Tìm kiếm ngữ nghĩa Symbol (find_symbol, find_referencing_symbols) để biết sửa 1 hàm sẽ ảnh hưởng tới những file nào xung quanh.
- **Mental Model Analogy**: Máy chụp X-quang mạch máu cho thấy rút 1 sợi dây thần kinh sẽ tác động tới những ngón tay nào.

## 2. Live CLI `--help` Output & Subcommands

```text
Usage: serena [OPTIONS] COMMAND [ARGS]...

  Main serena CLI commands. Note that you also have access to `serena-hooks`
  CLI commands which are kept under that separate entrypoint for performance
  reasons, see `serena-hooks --help`. You can run `<command> --help` for more
  info on each command.

Options:
  -V, --version  Show the version and exit.
  --help         Show this message and exit.

Commands:
  config                    Manage Serena configuration.
  context                   Manage Serena contexts.
  dashboard-viewer          Open the Serena dashboard viewer for a given...
  download-ls-dependencies  Download language-server dependencies ahead...
  init                      Initialize Serena by creating a global config...
  memories                  Inspect, read, write, and validate Serena...
  mode                      Manage Serena modes.
  print-system-prompt       Print the system prompt for a project.
  project                   Manage Serena projects.
  prompts                   Commands related to Serena's prompts that are...
  setup                     Set up Serena for use with a specific client...
  start-mcp-server          Starts the Serena MCP server.
  start-project-server      Starts the Serena project server, which...
  tools                     Commands related to Serena's tools.
```

## 3. CLI Implementation Header & Subcommand Router

```javascript
#!$HOME/.local/share/uv/tools/serena-agent/bin/python
# -*- coding: utf-8 -*-
import sys
from serena.cli import top_level
if __name__ == "__main__":
    if sys.argv[0].endswith("-script.pyw"):
        sys.argv[0] = sys.argv[0][:-11]
    elif sys.argv[0].endswith(".exe"):
        sys.argv[0] = sys.argv[0][:-4]
    sys.exit(top_level())

```
