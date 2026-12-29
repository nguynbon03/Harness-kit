# Alibaba OCR (Open-Code-Review AST + Multi-Perspective) — CLI Reference & Command Schema (ocr)

- **Repo ID**: #23
- **Cluster**: Cluster 5 — Purple-Team Security, AST Review & 80/80 Harness
- **Primary Skill**: `$HOME/.mykit/skills/code-review-eval/SKILL.md`
- **Bound CLI Binary**: `$HOME/.local/bin/ocr`
- **Dedicated Subagent**: `ocr-code-reviewer`
- **Auto-Trigger Keywords**: `review`, `code smell`, `ocr`, `kiểm tra code`, `chất lượng code`

## 1. Core Architectural Essence

- **Essence**: Kiểm tra cây cú pháp AST tìm mùi code xấu (Code Smells) và soi lỗi tiềm ẩn dưới góc nhìn Bảo mật, Hiệu năng và Bảo trì.
- **Mental Model Analogy**: Hội đồng 3 giám khảo cùng chấm một bài thi lập trình bằng máy quét tự động.

## 2. Live CLI `--help` Output & Subcommands

```text
OpenCodeReview - AI-Powered Code Review CLI

An AI-powered code review tool that reads git diffs, sends them to a
configurable LLM service, and generates review comments.

Usage:
  ocr [flags]
  ocr [command]

Available Commands:
  auth        Manage Sign in with ChatGPT authentication
  completion  Generate shell completion scripts
  config      Manage configuration settings
  delegate    Output review spec for host-agent delegation (no LLM required)
  help        Help about any command
  llm         LLM utility commands
  review      Start a diff-based code review
  rules       Inspect and debug review rules
  scan        Scan entire files (no diff required)
  session     List and inspect saved review sessions
  version     Show version information
  viewer      Start the WebUI session viewer

Flags:
      --color string   when to emit ANSI color: auto (only when stdout is a terminal), always, or never (default "auto")
  -h, --help           help for ocr
  -V, --version        version for ocr

Use "ocr [command] --help" for more information about a command.
```

## 3. CLI Implementation Header & Subcommand Router

```javascript
#!/usr/bin/env node

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 alibaba/open-code-review Contributors

"use strict";

const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const { resolveNativeBinary } = require("../scripts/platform");
const { version: packageVersion } = require("../package.json");
const { shouldShowUpdateHint } = require("../scripts/version");

// Maps a child process result to the launcher exit code.
// A child killed by a signal has status = null, which must not fall through
// to a clean 0 — pipelines gating on the exit code would read an OOM kill
// (or any signal death) as success. Conventional 128+signo is used instead.
function launcherExitCode(result) {
  if (result.signal) {
    return 128 + (os.constants.signals[result.signal] ?? 1);
  }
  return result.status ?? (result.error ? 1 : 0);
}

// Returns a signal handler that forwards the signal to a child process.
function forwardSignal(child, signal) {
  return () => {
    child.kill(signal);
  };
}

function installSignalHandlers(child, platform, signalTarget) {
  const handlers = [];
  function add(signal, handler) {
    handlers.push([signal, handler]);
    signalTarget.on(signal, handler);
  }

  // Windows sends console Ctrl+C to both attached processes. Keep the wrapper
  // alive so it can wait for the binary, but do not call child.kill("SIGINT"):
  // Node maps that operation to an abrupt TerminateProcess call on Windows.
  if (platform === "win32") {
    add("SIGINT", () => {});
  } else {
    for (const signal of ["SIGINT", "SIGTERM"]) {
      add(signal, forwardSignal(child, signal));
    }
  }

  return () => {
    for (const [signal, handler] of handlers) {
      signalTarget.removeListener(signal, handler);
    }
  };
}

module.exports = { launcherExitCode, forwardSignal, installSignalHandlers };

if (require.main !== module) {
  // Required as a module (tests); the launcher body below must not run.
  return;
}

const resolved = resolveNativeBinary();
if (!resolved) {
  console.error(
    "[ERROR] OpenCodeReview binary not found. Run: npm install -g @alibaba-group/open-code-review"
  );
  process.exit(1);
}
const binaryPath = resolved.path;

const hintFile = path.join(os.homedir(), ".opencodereview", "update-available");
try {
  const hint = JSON.parse(fs.readFileSync(hintFile, "utf8"));
  if (hint.pkg && shouldShowUpdateHint(hint.version, packageVersion)) {
    console.error(
      `\x1b[33m[ocr] A new version (v${hint.version}) is available. Run to update:\x1b[0m\n` +
      `\x1b[33m  npm i -g ${hint.pkg}@${hint.version}\x1b[0m\n`
    );
  } else {
    fs.unlinkSync(hintFile);
  }
} catch (_) {}

if (!process.env.OCR_NO_UPDATE) {
  const stateDir = path.join(os.homedir(), ".opencodereview");
  const tsFile = path.join(stateDir, "last-update-check");
  const cooldownMs =
    (parseInt(process.env.OCR_UPDATE_INTERVAL, 10) || 18) * 60 * 1000;

  let shouldCheck = true;
  try {
    const mt = fs.statSync(tsFile).mtimeMs;
    if (Date.now() - mt < cooldownMs) shouldCheck = false;
  } catch (_) {}

  if (shouldCheck) {
    const updateScript = path.join(__dirname, "..", "scripts", "update.js");
    const child = spawn(process.execPath, [updateScript], {
      detached: true,
      stdio: "ignore",
      env: Object.assign({}, process.env, { OCR_NO_UPDATE: "1" }),
    });
    child.unref();
  }
}

const child = spawn(binaryPath, process.argv.slice(2), {
  stdio: "inherit",
  env: process.env,
});

const removeSignalHandlers = installSignalHandlers(
  child,
  process.platform,
  process
);

let settled = false;
function settle(result) {
  if (settled) return;
  settled = true;
  removeSignalHandlers();
  process.exitCode = launcherExitCode(result);
}

// Spawn failures surface through "error", not "close" alone. Setting
// exitCode lets a piped diagnostic drain before the wrapper terminates.
child.on("error", (err) => {
  console.error(`[ERROR] Failed to start ${binaryPath}: ${err.message}`);
  settle({ error: err });
});

// Wait for child to exit and propagate its exit status
child.on("close", (code, signal) => {
  settle({ status: code, signal: signal });
```
