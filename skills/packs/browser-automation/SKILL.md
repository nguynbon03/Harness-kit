---
name: pack-browser-automation
description: Browser automation pack for Playwright E2E tests, resilient scraping/crawling, and live visual QA verification.
---

# Domain Pack: Browser Automation & Crawling

Enable via `harness pack enable browser-automation` when building crawlers, E2E suites, or browser QA flows.

## Focus Areas
1. **Selector Stability**: Prefer role/label/testid locators and explicit condition-based waits over fragile CSS paths or fixed `sleep()`.
2. **Resilient Extraction**: Rate limiting, bounded retries with backoff, structured schema validation, and clean checkpoint/resume state.
3. **Visual QA**: Verify real network requests, console errors, and desktop + mobile screenshots against live rendered DOM.

## Done means
- Automation/E2E suite runs reproducibly without flaky sleeps and exits `0`.
