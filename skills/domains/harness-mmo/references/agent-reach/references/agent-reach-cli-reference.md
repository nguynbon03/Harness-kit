# Panniantong/Agent-Reach — CLI Reference & Command Schema (agent-reach)

- **Repo ID**: #4
- **Cluster**: Cluster 1 — Research, Spec & 5-Persona Planning
- **Primary Skill**: `/Users/nguynbon03/.gemini/config/skills/agent-reach/SKILL.md`
- **Bound CLI Binary**: `/Users/nguynbon03/.local/bin/agent-reach`
- **Dedicated Subagent**: `researcher`
- **Auto-Trigger Keywords**: `http://`, `https://`, `youtube`, `youtu.be`, `twitter`, `x.com`, `reddit`, `tìm hiểu`, `search`

## 1. Core Architectural Essence

- **Essence**: Đôi mắt đa kênh không tốn phí API: Tự động đọc GitHub, YouTube, X/Twitter, Reddit, Web để lấy tri thức mới nhất trước khi lập kế hoạch.
- **Mental Model Analogy**: Đội trinh sát đi khảo sát thị trường thực tế trên khắp Internet trước khi công ty tung sản phẩm.

## 2. Live CLI `--help` Output & Subcommands

```text
agent-reach — internet access for AI agents (all output is JSON)

For agents:
  agent-reach channels                    list channels, actions, params
  agent-reach <channel> <action> [args]   e.g. agent-reach bilibili search python
  agent-reach read <url>                  read a link with the matching channel
  Search/read try declared public web routes first; --backend selects a site tool
  --backend public-web                  public access only; no browser fallback

For the user:
  agent-reach setup [--text]              install defaults and skill; --text displays the capability tables
  agent-reach add <channel>               install channel dependencies and prepare its browser
  agent-reach remove <channel>            remove a channel (defaults too) and what only it used
  agent-reach login|logout <channel>      log in (the user does it) / forget the login
  agent-reach browser setup|status|stop   headless shared browser; login opens a window
  agent-reach browser profiles|use ID    choose an existing local login source
  agent-reach skill [link <skills-dir>]   where the agent skill is; link it for another AI
  agent-reach doctor [--text]             status of every channel and installed tool versions (no network)
  agent-reach check [channel] [--text]    live-test channels; --search tests search/jobs only
  agent-reach update [--check]            upgrade Agent Reach, every added channel's tools and the skill
  agent-reach configure <key> [value]     groq-key | openai-key | proxy | github-token
  agent-reach uninstall [--dry-run]       remove everything Agent Reach installed
```

## 3. CLI Implementation Header & Subcommand Router

```javascript
#!/Users/nguynbon03/.gemini/config/skills/.venv/bin/python3.14
import sys
from agent_reach.cli import main
if __name__ == '__main__':
    sys.argv[0] = sys.argv[0].removesuffix('.exe')
    sys.exit(main())

```
