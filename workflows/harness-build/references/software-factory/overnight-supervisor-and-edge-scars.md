# Overnight Supervisor Watchdog, Edge Production Scars & Quota Resilience

> Distilled from Tony Bui (`arealisticdreamer.com` `tdrive` & Cloudflare/Astro 6 post-mortems), `mrgoonie/maskara`, and `itsddvn` (`dws` & `goclaw-deploy`).

## 1. External Overnight Supervisor (`tdrive` Pattern)
An orchestrator LLM inside a coding session cannot rescue itself when the host machine runs out of swap, leaks zombie Chromium/Node processes, or passes tests only because untracked files pollute the working tree.
- **External Watchdog Checks** (lightweight shell/Node daemon outside the LLM session):
  1. Free disk (`> 5 GB`) and swap pressure check before each task slice.
  2. Clean worktree verification (`git status --porcelain`) + fresh clean-clone test run before marking green.
  3. Wall-clock stall timeout + runaway token/loop circuit breaker.
  4. **Anti-Overengineering Rule**: Keep personal supervisors under ~300 LOC; writing 950+ tests for a 1-person script before running real night shifts is premature complexity.

## 2. Real-World Cloud & Vietnam ISP Production Scars
1. **Cloudflare Worker 10MB Bundle Ceiling (Astro 6 Scar)**: Static content collections bundled into server chunks can blow a 9MB markdown store into a 53MB Worker (`> 10MB` limit). **Fix**: Offload read-only content/media stores to **Cloudflare R2** and fetch/cache at edge (`53MB -> ~6.25MB`).
2. **`build pass != runtime pass`**: Framework upgrades (e.g., removed `locals.runtime.env` bindings) pass `npm run build` cleanly and crash at edge runtime. Always verify with `wrangler dev --remote` or staging canary smoke tests.
3. **Vietnam ISP (VNPT) TLS Drops on Cloudflare**: Encrypted Client Hello (**ECH**) on Cloudflare frequently causes intermittent connection resets on VNPT residential/fiber lines. Disable ECH on Cloudflare zones serving Vietnam traffic when TLS drops appear.
4. **Multi-Account Quota Rotation (`dws` Pattern)**: Isolate CLI home/auth profiles and rotate cleanly at task boundaries rather than losing in-flight state on rate-limit 429s.

## 3. Session Log Secret Redaction (`Maskara` 11 Rules)
Scan coding-agent transcripts (`~/.claude`, `~/.codex`, `~/.gemini`, `handoffs/`) offline; create `*.maskara.bak` before redacting `OpenAI`, `Anthropic`, `GitHub PAT`, `AWS AKIA`, `Google AIza`, `Slack xox*`, `Stripe sk_live`, `JWT`, `DB DSNs`, `PEM Private Keys`, and `env` secret assignments, and output a SHA-256 rotation report.
