---
name: harness:mmo
description: Use for MMO automation, Scrapling stealth scraping, Agent-Reach, AI Website Cloner, Chrome profiles, CLI-Anything, or reverse engineering (MMO, crawl, scrape, clone web, dịch ngược).
user-invocable: true
argument-hint: "<target site, scraper, clone, or CLI wrap task>"
---

# `/harness:mmo` — MMO, Stealth Scraping, Site Cloning & CLI-Anything

Invoke for scraping pipelines, multi-platform content extraction, 4-stage website cloning, browser stealth, or wrapping tools via CLI-Anything / reverse engineering.

## Verbatim Sub-Skills, Guides & Scripts
- **Stealth Scraping & Multi-Platform Reach**: [`references/scrapling/SKILL.md`](references/scrapling/SKILL.md) | [`references/agent-reach/SKILL.md`](references/agent-reach/SKILL.md)
- **Website Cloning**: [`references/ai-website-cloner/SKILL.md`](references/ai-website-cloner/SKILL.md) | [`references/web-cloner-4stage/SKILL.md`](references/web-cloner-4stage/SKILL.md)
- **Browser Stealth & Profiles**: [`references/browser-stealth/SKILL.md`](references/browser-stealth/SKILL.md) | [`references/chrome-profile/SKILL.md`](references/chrome-profile/SKILL.md)
- **CLI-Anything, CLI Creator & Reverse Engineering**: [`references/cli-anything/HARNESS.md`](references/cli-anything/HARNESS.md) (`QUICKSTART.md`, `PUBLISHING.md`, `cli-hub-meta-skill/SKILL.md`, `templates/SKILL.md.template`) | [`references/cli-creator/SKILL.md`](references/cli-creator/SKILL.md) | [`references/rea-reverse/SKILL.md`](references/rea-reverse/SKILL.md)
- **Executable Scripts, Gates & Examples**: `references/browser-stealth/scripts/qa-mmo-gate.mjs`, `references/web-cloner-4stage/scripts/clone-check.mjs`, `references/rea-reverse/scripts/rea-reverse-gate.mjs`, `references/scrapling/examples/`, `references/cli-anything/{skill_generator.py,verify-plugin.sh}`, `references/agent-reach/scripts/agent-reach-verify.cjs`

## Installed CLIs & Gate
- Bound CLIs: `scrapling`, `browser-use`, `agent-reach`. Dispatch `backend-architect`/`researcher`/`ui-qa`/`debugger` per sub-skill and execute matching gate scripts (`exit 0`).
