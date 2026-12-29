# rtk-ai/rtk (Rust Token Killer) — CLI Reference & Command Schema (rtk)

- **Repo ID**: #15
- **Cluster**: Cluster 3 — AST Code Navigation & Token Compression
- **Primary Skill**: `$HOME/.mykit/skills/debug-ast-compress/SKILL.md`
- **Bound CLI Binary**: `$HOME/.local/bin/rtk`
- **Dedicated Subagent**: `performance-optimizer`
- **Auto-Trigger Keywords**: `rtk`, `nén log`, `token`, `chậm`, `terminal`

## 1. Core Architectural Essence

- **Essence**: Nén kết quả chạy lệnh Terminal/Log giảm 60%–94% dung lượng rác trước khi đưa vào bộ nhớ AI để phản hồi siêu tốc.
- **Mental Model Analogy**: Máy ép chân không ép gọn chăn bông cồng kềnh chỉ còn bằng chiếc gối nhỏ.

## 2. Live CLI `--help` Output & Subcommands

```text
A high-performance CLI proxy designed to filter and summarize system outputs before they reach your LLM context.

Usage: rtk [OPTIONS] <COMMAND>

Commands:
  ls             List directory contents with token-optimized output (proxy to native ls)
  tree           Directory tree with token-optimized output (proxy to native tree)
  read           Read file with intelligent filtering
  smart          Generate 2-line technical summary (heuristic-based)
  git            Git commands with compact output
  gh             GitHub CLI (gh) commands with token-optimized output
  aws            AWS CLI with compact output (force JSON, compress)
  psql           PostgreSQL client with compact output (strip borders, compress tables)
  pnpm           pnpm commands with ultra-compact output
  err            Run command and show only errors/warnings
  test           Run tests and show only failures
  json           Show JSON (compact values by default, or keys-only with --keys-only)
  deps           Summarize project dependencies
  env            Show environment variables (filtered, sensitive masked)
  find           Find files with compact tree output (accepts native find flags like -name, -type)
  diff           Ultra-condensed diff (only changed lines)
  log            Filter and deduplicate log output
  dotnet         .NET commands with compact output (build/test/restore/format)
  docker         Docker commands with compact output
  kubectl        Kubectl commands with compact output
  summary        Run command and show heuristic summary
  grep           Compact grep - strips whitespace, truncates, groups by file
  init           Initialize rtk instructions for assistant CLI usage
  wget           Download with compact output (strips progress bars)
  wc             Word/line/byte count with compact output (strips paths and padding)
  gain           Show token savings summary and history
  cc-economics   Claude Code economics: spending (ccusage) vs savings (rtk) analysis
  config         Show or create configuration file
  jest           Jest commands with compact output
  vitest         Vitest commands with compact output
  prisma         Prisma commands with compact output (no ASCII art)
  tsc            TypeScript compiler with grouped error output
  next           Next.js build with compact output
  lint           ESLint with grouped rule violations
  prettier       Prettier format checker with compact output
  format         Universal format checker (prettier, black, ruff format)
  playwright     Playwright E2E tests with compact output
  cargo          Cargo commands with compact output
  npm            npm run with filtered output (strip boilerplate)
  npx            npx with intelligent routing (tsc, eslint, prisma -> specialized filters)
  curl           Curl with auto-JSON detection and schema output
  discover       Discover missed RTK savings from Claude Code history
  session        Show RTK adoption across Claude Code sessions
  telemetry      Manage telemetry consent and data (RGPD/GDPR)
  learn          Learn CLI corrections from Claude Code error history
  run            Execute a shell command via sh -c (raw, no filtering or tracking)
  proxy          Execute command without filtering but track usage
  pipe           Read stdin, apply filter, print filtered output (Unix pipe mode)
  trust          Trust project-local TOML filters in current directory
  untrust        Revoke trust for project-local TOML filters
  verify         Verify hook integrity and run TOML filter inline tests
  ruff           Ruff linter/formatter with compact output
  pytest         Pytest test runner with compact output
  mypy           Mypy type checker with grouped error output
  rake           Rake/Rails test with compact Minitest output (Ruby)
  rubocop        RuboCop linter with compact output (Ruby)
  rspec          RSpec test runner with compact output (Rails/Ruby)
  pip            Pip package manager with compact output (auto-detects uv)
  
```

