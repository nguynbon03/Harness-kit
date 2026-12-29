# github/spec-kit — CLI Reference & Command Schema (specify)

- **Repo ID**: #1
- **Cluster**: Cluster 1 — Research, Spec & 5-Persona Planning
- **Primary Skill**: `$HOME/.mykit/skills/spec-discovery/SKILL.md`
- **Bound CLI Binary**: `$HOME/.local/bin/specify`
- **Dedicated Subagent**: `planner` (verifier: `code-reviewer`)
- **Auto-Trigger Keywords**: `spec`, `đặc tả`, `thiết kế hệ thống`, `plan`, `kiến trúc mới`, `specify`

## 1. Core Architectural Essence

- **Essence**: Spec-Driven Development (SDD): Mọi tính năng phức tạp phải khóa Đặc tả (SPEC.md / plan.md) và tiêu chí nghiệm thu trước khi viết code.
- **Mental Model Analogy**: Vẽ bản thiết kế nhà có chữ ký chủ nhà trước khi đổ móng bê tông.

## 2. Live CLI `--help` Output & Subcommands

```text
███████╗██████╗ ███████╗ ██████╗██╗███████╗██╗   ██╗              
              ██╔════╝██╔══██╗██╔════╝██╔════╝██║██╔════╝╚██╗ ██╔╝              
              ███████╗██████╔╝█████╗  ██║     ██║█████╗   ╚████╔╝               
              ╚════██║██╔═══╝ ██╔══╝  ██║     ██║██╔══╝    ╚██╔╝                
              ███████║██║     ███████╗╚██████╗██║██║        ██║                 
              ╚══════╝╚═╝     ╚══════╝ ╚═════╝╚═╝╚═╝        ╚═╝                 
                                                                                
               GitHub Spec Kit - Spec-Driven Development Toolkit                

                                                                                
 Usage: specify [OPTIONS] COMMAND [ARGS]...                                     
                                                                                
 Setup tool for Specify spec-driven development projects                        
                                                                                
╭─ Options ────────────────────────────────────────────────────────────────────╮
│ --version  -V        Show version and exit.                                  │
│ --help               Show this message and exit.                             │
╰──────────────────────────────────────────────────────────────────────────────╯
╭─ Commands ───────────────────────────────────────────────────────────────────╮
│ init         Initialize a new Specify project.                               │
│ check        Check that all required tools are installed.                    │
│ version      Display version and system information.                         │
│ mcp          Run the experimental MCP server over stdio.                     │
│ self         Manage the specify CLI itself: check for newer releases,        │
│              preview upgrades with --dry-run, and upgrade in place.          │
│ extension    Manage spec-kit extensions                                      │
│ integration  Manage coding agent integrations                                │
│ event        Manage and execute event-driven commands                        │
│ preset       Manage spec-kit presets                                         │
│ artifact     Introspect commands, templates, scripts, and hooks Spec Kit     │
│              exposes.                                                        │
│ bundle       Discover, install, and author Spec Kit bundles                  │
│ workflow     Manage and run automation workflows                             │
╰──────────────────────────────────────────────────────────────────────────────╯
```

## 3. CLI Implementation Header & Subcommand Router

```javascript
#!$HOME/.local/share/uv/tools/specify-cli/bin/python3
# -*- coding: utf-8 -*-
import sys
from specify_cli import main
if __name__ == "__main__":
    if sys.argv[0].endswith("-script.pyw"):
        sys.argv[0] = sys.argv[0][:-11]
    elif sys.argv[0].endswith(".exe"):
        sys.argv[0] = sys.argv[0][:-4]
    sys.exit(main())

```
