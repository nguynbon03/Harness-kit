# 6-Layer Anti-Detect MMO Browser Automation, CDP Lock & Stealth Scars (2025–2026)

> Synthesizes real-world production lessons from anti-detect fleet operations, `playwright-cli`, `browser-use`, and `jev-ultrafast`.

## 1. 6-Layer Stealth Stack (Mandatory Checklist)
1. **CDP Surface Hygiene**: Plain Playwright/Puppeteer exposes `Runtime.enable` and `Target.setAutoAttach` probes to Cloudflare Turnstile / DataDome. Attach over `--cdp-endpoint` to a hardened/anti-detect browser (KikiLogin / GomuBrowser / Patchright / Camoufox) or run `python3 skills/mmo-browser-stealth/scripts/vendor/jev-ultrafast/check_guards.py`.
2. **Profile & Proxy 1:1 Coupling**: Never reuse a blank profile or datacenter IP for sensitive flows. Bind **1 Profile = 1 Residential/4G Proxy**, matching Geo, Timezone, Locale, and WebRTC policy.
3. **3-Stage Pre-Flight Gate Before Any Fleet Action**:
   - **Proxy Gate**: Confirm the browser profile actually opens via local API/proxy.
   - **Cookie Integrity Gate**: Verify required session cookies (e.g., `c_user` + `xs`) exist in vault/browser before running downstream actions.
   - **Live Health Gate**: Probe target session silently or via CDP before marking healthy.
4. **Window Bounds & Multi-Node Reuse**: Lock window geometry (`Browser.setWindowBounds`) once on open so nodes do not close and reopen browsers mid-workflow; clamp coordinates within safe screen bounds (`fitScale` when compact).
5. **Humanized Input & Scroll Cadence**: Use curved pointer motion, randomized keystroke/typing delays, natural scroll-before-click, and explicit dwell telemetry.
6. **Fleet Kill-Switch & Bounded Cancellation**: Attach an automatic circuit breaker when checkpoint/challenge rates cross threshold, and stop workflow cancellation strictly on the active node without mutating downstream idle steps.

## 2. Deterministic Verification
- Run `node skills/mmo-browser-stealth/scripts/qa-mmo-gate.mjs <dir>` after editing test specs or browser automation scripts.
- Never synthesize DOM selectors or pass interactive checks without real browser snapshots / console checks.
