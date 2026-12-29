---
name: pack-mmo-scraping
description: MMO, web scraping, browser stealth, and site-cloning pack integrating Scrapling, browser-use, Puppeteer, Playwright, ai-website-cloner-template, and Agent-Reach.
---

# Domain Pack: MMO, Scraping & Browser Automation

Enable via `harness pack enable mmo-scraping` for MMO workflows, stealth crawling, market data extraction, or multi-stage site cloning.

## Integrated Open-Source Stack (Primary URLs)
- **Scrapling**: https://github.com/D4Vinci/Scrapling — adaptive, stealthy Python scraping with anti-bot resilience and fast CSS/XPath parsing.
- **browser-use**: https://github.com/browser-use/browser-use — AI-driven browser task execution for complex multi-step web flows.
- **Puppeteer / Playwright**: https://github.com/puppeteer/puppeteer — deterministic browser automation, network interception, and screenshots.
- **AI Website Cloner**: https://github.com/JCodesMore/ai-website-cloner-template — structured 4-stage visual/layout capture & reconstruction workflow.
- **Agent-Reach**: https://github.com/Panniantong/Agent-Reach — read-only multi-platform extraction (YouTube, Reddit, X, Xiaohongshu, Bilibili, LinkedIn, V2EX).

## Engineering Guardrails
- Always bound concurrency, implement exponential backoff + checkpoint/resume state, and validate extracted schemas.
- Respect explicit compliance boundaries: never bypass CAPTCHAs or abuse other people's accounts; keep bulk curation strictly on user-owned assets.

## Done means
- Scraper/automation runs reproducibly with checkpointing, schema validation, and fresh `exit 0` verification.
