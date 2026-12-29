---
name: devops-rea-reverse
description: Static and runtime reverse-engineering workflows via REA CLI across binaries and web bundles. Use when inspecting compiled artifacts or JS bundles. Not for greenfield UI.
layer: skill
kit: devops-rea-kit
trigger_keywords: reverse engineer, rea, binary, apk, decompile, dịch ngược
user-invocable: false
---

# `devops-rea-reverse`

> Department: `devops-rea-kit` | Owner: `devops-automator` | Verifier: `security-auditor` (`Hunter != Verifier`).

## Inputs
- Authorized compiled binary, APK, or minified web bundle path, analysis questions, and sandbox constraints.
- Active task contract from `_ai/tasks/TASK-XX/spec.md` and session context in `_ai/HANDOFF.md` when present.

## References
| Reference | When to read |
| --- | --- |
| [CLI Commands Reference](references/cli-commands.md) | Checking global flags, subcommand syntax, and non-interactive CLI options |

## Procedure
1. Look: Check `~/.mykit/brain/canon/` (or `mykit memory recall "rea-reverse"`) for prior artifact analysis notes, verify file type and hashes (`file`, `shasum -a 256`), and open [CLI Commands Reference](references/cli-commands.md) when invoking CLI helpers.
2. Triage metadata first: inspect Mach-O/ELF/PE headers, entitlements, symbol tables, and string tables (`otool`, `nm`, `strings`, or `rg` on formatted JS chunks) before diving into deep decompilation.
3. Correlate static call-graph disassembly (`rea`/`rizin`) with dynamic runtime observation strictly inside isolated local sandboxes; compress noisy >12KB disassembler dumps with `rtk`.
4. Maintain an evidence ledger citing exact symbol addresses, file offsets, or bundle chunk IDs for every reconstructed behavior claim (`OBSERVED` vs `DERIVED`), staying strictly within authorized targets.
5. Hand off any reconstructed protocol/security findings to `security-auditor` for independent verification (`Hunter != Verifier`).
6. Run `node "$HOME/.mykit/skills/devops-rea-reverse/scripts/rea-reverse-gate.mjs"`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| --- | --- |
| Jumping straight into full binary decompilation before metadata triage | Wastes time on packed/encrypted blobs; inspect headers, entitlements, symbols, and strings first. |
| Executing untrusted binaries directly on the host OS outside a sandbox | Risks host compromise or telemetry leaks; run dynamic observation exclusively inside isolated sandboxes. |
| Reporting reconstructed logic without exact offsets or chunk IDs | Produces unverifiable speculation; anchor every claim to symbol addresses, offsets, or JS chunk locations. |
| Attempting to bypass live CAPTCHAs, anti-bot gates, or unauthorized hosts | Violates legal and safety boundaries; restrict analysis strictly to authorized local artifacts. |

## Done means
- [ ] Artifact triage records file format, SHA-256 hash, headers/entitlements, and key string/symbol findings.
- [ ] Every reconstructed claim cites exact symbol addresses, offsets, or bundle chunk IDs with `OBSERVED`/`DERIVED` tags.
- [ ] Any dynamic inspection ran strictly inside an isolated sandbox with zero unauthorized host interaction.
- [ ] `node "$HOME/.mykit/skills/devops-rea-reverse/scripts/rea-reverse-gate.mjs"` exited `0` after the final edit.

## Guard
- Alone: Reads local references, runs static metadata/string/disassembly inspection on authorized local artifacts, and runs `scripts/rea-reverse-gate.mjs`.
- Asks first: Before executing any unknown binary in a sandbox, attaching debuggers to running processes, or querying external endpoints.
- Never: Bypass live anti-bot/CAPTCHA gates, modify unauthorized production hosts, or claim verified before running `rea-reverse-gate.mjs` after the last edit.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/devops-rea-reverse/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/devops-rea-kit` so agents compose multiple skills.
