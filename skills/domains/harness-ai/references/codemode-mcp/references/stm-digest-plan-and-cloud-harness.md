# Digest-Bound Lifecycle Plans & Control/Execution Plane Isolation

> Distilled from `itsddvn/stm` (Smart Tools Management) + `cpp.ai.vn` (Enterprise HITL) + `bestagentkits/cloud-harness-mcp`.

## 1. Immutable Digest-Bound Consent & Durable Receipts (`STM` Pattern)
When an agent or tool manager mutates host packages, global skills, or MCP client configs:
1. **Immutable Expiring Plan**: Normalize requested changes into a reviewed `operation-plan` with a SHA-256 digest and TTL expiry.
2. **Digest-Bound Consent**: User approval signs the exact plan digest; if underlying files or versions drift before execution, fail closed and require a fresh plan.
3. **Write `in_progress` Receipt First**: Persist an `in_progress` receipt with owner/child PIDs *before* spawning mutating processes so crashes are reported as `recoverable` rather than falsely successful.
4. **Encrypted Config Backups**: Use cross-process file locks, atomic file replacement, and OS-keychain-backed `XChaCha20-Poly1305` / `AES-GCM` backups for MCP configs. Health checks send bounded `initialize` probes only — never invoking domain tools.

## 2. Northbound Control Plane vs TTL Execution Plane (`Cloud Harness` Pattern)
Never place Docker authority, database master keys, or GitHub App private keys inside the container where the coding agent executes arbitrary shell commands:
- **Control Plane (Trusted)**: Terminates OAuth 2.1 / API keys, enforces policy & lifecycle in SQLite/PostgreSQL, and brokers short-lived tokens.
- **Execution Plane (TTL-Bound Non-Root Sandbox)**: Runs in an isolated repository clone. Git push/fetch receives a **short-lived token over `stdin`** via an ephemeral Git transfer helper restricted to the validated HTTPS origin — zero persistent credentials inside the workspace.
