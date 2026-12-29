---
name: mmo-browser-stealth
description: 6-layer anti-detect MMO browser automation, CDP Fast-DOM QA, and Playwright checks. Use when automating stealth browsers or E2E flows. Not for database migrations.
layer: skill
kit: qa-mmo-browser-kit
trigger_keywords: playwright, puppeteer, cdp, proxy, captcha, turnstile, cloudflare, bypass, stealth, fingerprint, anti-detect, mmo, e2e, nuôi nick
user-invocable: false
---

# `mmo-browser-stealth`

> Department: `qa-mmo-browser-kit` | 6-layer anti-detect browser hygiene, 1:1 profile-proxy coupling, CDP Fast-DOM readiness, and deterministic Playwright E2E checks.

## Inputs
- Target Playwright/CDP test specs, browser profile/proxy configuration, target web app routes, and task context from `_ai/tasks/TASK-XX/spec.md` and `_ai/HANDOFF.md`.

## References
| Reference | When to read |
| :--- | :--- |
| [6-Layer Anti-Detect & CDP Scars (2026)](references/community-scars-2026.md) | Configuring CDP attachment, 1:1 profile-to-proxy binding, 3-stage pre-flight gates, window bounds, or fleet circuit breakers. |

## Procedure
1. Look: Recall prior browser/E2E lessons via `mykit memory recall "playwright cdp stealth"` and `~/.mykit/brain/canon/`, inspect live DOM/network telemetry with `playwright` (`browser_snapshot`, `browser_console_messages`) or `chrome-devtools` (`list_network_requests`), and read [6-Layer Anti-Detect & CDP Scars (2026)](references/community-scars-2026.md).
2. Enforce 1:1 profile & 6-layer coherence: Reuse persistent user-authenticated profiles over `--cdp-endpoint` rather than pasting raw session cookies into chat; align 1 profile to 1 residential/4G proxy with coherent Geo, timezone, locale, WebGL, WebRTC, and locked window geometry (`Browser.setWindowBounds`).
3. Run 3-stage pre-flight & condition-based waits: Verify Proxy open -> Session cookie presence -> Live CDP health before fleet actions (`scripts/vendor/jev-ultrafast/check_guards.py`), and replace fixed `waitForTimeout(>=3000)` / `time.sleep(>=3)` calls with explicit DOM/network readiness (`scripts/vendor/jev-ultrafast/fast-dom-bridge.py` or Playwright locator assertions).
4. Fail closed on anti-bot & login gates: Attach a circuit breaker for challenge spikes; if a CAPTCHA, Cloudflare Turnstile, or account security checkpoint appears, halt automation immediately and report the block to the user.
5. Separate E2E authoring from audit (`Hunter != Verifier`): `tester` authors and runs the Playwright/CDP specs; `code-reviewer` (or `ui-finish-gate-reviewer` on visual flows) audits test determinism and evidence.
6. Verify: Run `node "$HOME/.mykit/skills/mmo-browser-stealth/scripts/qa-mmo-gate.mjs" <target-dir>`. Check "Done means" (fix failures and re-run, max 2 rounds).

## Anti-Patterns to Flag
| Anti-pattern | Consequence & Preferred Pattern |
| :--- | :--- |
| Hardcoded `waitForTimeout(5000)` or `time.sleep(5)` in E2E specs | Causes flaky CI timeouts and slow suites; instead wait on deterministic locator visibility, network state, or `fast-dom-bridge.py`. |
| Pasting raw session cookies into chat or sharing 1 datacenter IP across profiles | Leaks auth tokens to logs and triggers account bans; instead reuse persistent local profiles bound `1:1` to geo-matched proxies. |
| Attempting to click through, solve, or circumvent CAPTCHA / Turnstile gates | Violates safety boundaries and locks accounts; always stop immediately on human-verification challenges and notify the user. |
| Synthesizing guessed DOM selectors or leaving `.only` in committed specs | Produces false-green tests that break in production; always capture live ARIA snapshots first and pass `scripts/qa-mmo-gate.mjs`. |

## Done means
- [ ] Browser E2E/automation scripts use condition-based DOM/network waits with zero `waitForTimeout(>=3000)` or `.only` test leaks.
- [ ] Authenticated flows reuse persistent profiles with coherent 6-layer locale/timezone/viewport settings and zero raw cookies in code or chat.
- [ ] Automation halts cleanly with an explicit blocker report whenever a CAPTCHA, Turnstile, or login checkpoint is encountered.
- [ ] `node "$HOME/.mykit/skills/mmo-browser-stealth/scripts/qa-mmo-gate.mjs" <target-dir>` exited `0` after the final edit.

## Guard
- Alone: Captures read-only ARIA snapshots/console logs on authorized targets and runs `scripts/qa-mmo-gate.mjs`.
- Asks first: Before running multi-profile fleet mutations, submitting live forms on external sites, or altering saved browser profile configs.
- Never: Solve or bypass CAPTCHA/Turnstile/anti-bot gates, paste session cookies into prompts, or claim verified before `scripts/qa-mmo-gate.mjs` exits `0`.

## Changelog
- 2026-12-21 v4.1.0: Upgraded to Cloudflare/Anthropic progressive-disclosure format with relative reference routing, Tool/MCP/Brain/Agent workflow, and Anti-Patterns.
- 2026-11-17 v3.12.0: Embedded distilled Author Playbook rules & portable `$HOME/.mykit/skills/mmo-browser-stealth/...` execution paths.
- 2026-11-17 v3.0.0: Extracted standalone modular skill from `kits/qa-mmo-browser-kit` so agents compose multiple skills.
