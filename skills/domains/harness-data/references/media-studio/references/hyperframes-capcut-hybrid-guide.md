# HyperFrames + CapCut JSON Hybrid Playbook (`media-studio`)

> Operational playbook distilled from 2026 production video-as-code workflows (`heygen-com/hyperframes`, `renezander030/capcut-cli`, `OpenCode` + `OpenCut`, and `Remotion`).

## 1. 🇻🇳 Ma Trận Chọn Engine Dựng Video | 🇬🇧 Video Engine Selection Matrix

| 📌 Mục / Khái niệm | 🇻🇳 Tiếng Việt (Đọc hiểu nhanh) | 🇬🇧 English (Đối chiếu cùng hàng) | 🔑 Từ vựng & Cấu trúc (Native Chunks) |
| :--- | :--- | :--- | :--- |
| **1. HyperFrames**<br>*(`heygen-com/hyperframes`)* | **Dùng khi:** Cần AI agent tự viết video SaaS/Motion Graphics bằng HTML/CSS/GSAP, giấy phép **Apache 2.0** (miễn phí cho công ty mọi quy mô). Cài package đã ghim version trong `package.json`; kiểm duyệt commit SHA trước khi nạp `SKILL.md` từ nguồn ngoài. | **Best for:** Agent-authored SaaS/motion videos in plain HTML/CSS/GSAP under **Apache 2.0** (free at any team size). Pin the exact package version in `package.json`, and review/pin the commit SHA before importing any upstream `SKILL.md`. | • `agent-authored` *(Adj)*: do AI agent tự viết<br>• `pin a commit SHA` *(Dev)*: ghim cứng mã commit |
| **2. Remotion**<br>*(`remotion-video-director`)* | **Dùng khi:** Team đã dùng React/TypeScript, cần render phân tán cloud (**AWS Lambda fan-out**) đã thử lửa từ 2021. Lưu ý: công ty `>= 4` nhân sự phải mua **Company License**. | **Best for:** React/TS teams that need battle-tested cloud scale (**AWS Lambda fan-out**) and shared UI components. Caveat: companies with `4+` seats require a paid **Company License**. | • `battle-tested` *(Adj)*: đã qua thử lửa thực chiến<br>• `caveat` *(N)*: điểm cần lưu ý trước khi chốt |
| **3. CapCut JSON Hybrid**<br>*(`capcut-cli` / `capcut-mcp`)* | **Dùng khi:** Dựng video Talking-head / Shorts / Faceless cần tận dụng SFX, font, hiệu ứng sẵn có của CapCut. Để AI tạo **80% bản nháp thô** qua JSON cục bộ rồi mở CapCut **kéo tay 20% cuối** đỡ đốt token. | **Best for:** Talking-head, Shorts, or Faceless videos reusing native CapCut SFX/fonts/effects. Let AI build the **80% rough cut** in local JSON, then **hand-tweak the last 20%** in CapCut's GUI to save tokens. | • `rough cut` *(Film/Dev)*: bản dựng thô đầu tiên<br>• `hand-tweak` *(V)*: chỉnh tay tinh gọn |
| **4. OpenCode + OpenCut**<br>*(`$0` OSS Stack)* | **Dùng khi:** Muốn stack mã nguồn mở `$0` không watermark (thay thế CapCut Pro paywall). Lưu ý: model miễn phí hay chạm rate-limit và dễ làm lỗi schema JSON nếu không qua bước guard. | **Best for:** Zero-cost, zero-watermark open-source editing (bypassing CapCut Pro paywalls). Watch out for free-tier rate limits and malformed JSON without strict schema guards. | • `zero-watermark` *(Adj)*: không đóng dấu bản quyền<br>• `watch out for` *(Phr.V)*: coi chừng |

---

## 2. CapCut JSON Hybrid — Non-Negotiable Safety Invariants

1. **Always Run Guard Before Mutating a Draft**:
   ```bash
   node "$HOME/.mykit/skills/media-studio/scripts/capcut-hyperframes-guard.mjs" --capcut "<path/to/draft_dir>"
   ```
2. **Atomic Backup First (`.bak`)**: Never mutate `draft_content.json` or `draft_info.json` in place without first copying a timestamped or `.bak` backup inside the draft folder, and always write via temp file + atomic rename. Reject symlinked draft/backup paths (`O_NOFOLLOW`).
3. **Respect Nested `Timelines/<id>/draft_info.json`**: Newer CapCut Desktop builds store the active timeline inside `Timelines/<timeline_id>/draft_info.json`. If a nested timeline is newer than root `draft_content.json`, writing only to root will be silently discarded on CapCut load.
4. **Fail Closed on JianYing v6.0+ AES Encryption**: JianYing v6.0+ encrypts `draft_content.json` as binary/AES. Never attempt blind overwrite or heuristic decryption — abort cleanly and pin a compatible desktop version or switch to OpenCut/HyperFrames.
5. **Version Pinning & Crash Recovery**:
   - Pin your CapCut Desktop version (`app_version` / `new_version`) once a production channel workflow is stable.
   - If a CapCut crash leaves a 0-byte `draft_content.json`, recover from `template.tmp` / `template-2.tmp` or your `.bak` snapshot before re-running agents.

---

## 3. HyperFrames (`heygen-com/hyperframes`) — Supply-Chain, Determinism & Runtime Isolation

Pin the exact HyperFrames package version in your project `package.json` (`devDependencies` + lockfile, install via `npm ci`), then run pinned local binaries (`--no-install`):
```bash
npx --no-install hyperframes init
npx --no-install hyperframes preview
npx --no-install hyperframes lint
npx --no-install hyperframes render --output out.mp4 --fps 30 --quality high
```

Before rendering any agent-generated HyperFrames composition in headless Chrome, run the local guard:
```bash
node "$HOME/.mykit/skills/media-studio/scripts/capcut-hyperframes-guard.mjs" --hyperframes "<project_dir>"
```

Mandatory composition & runtime invariants:
- **Static Guard + Runtime Isolation (Defense in Depth)**: Static regex checks catch accidental/common hazards, but cannot defeat obfuscated JS (`\u0065val`, string splitting). Always pair `capcut-hyperframes-guard.mjs` with **runtime network isolation** during headless Chrome render (offline/egress-blocked container or CDP request interception blocking all external origins) plus strict CSP (`default-src 'self'; script-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'`).
- **Zero Remote Code / SSRF / Symlink Masking**: Vendor GSAP, fonts, and media locally under `./vendor/` and `./assets/`. Ban remote `src`/`href`/`@import`/`import()`/`importmap`, `<base>`, `<iframe>`, `<object>`, `<embed>`, `javascript:`/`data:`/`blob:`/`file://`, `../` or absolute filesystem paths, inline `on*=` handlers, `eval`/`Function`, network sinks (`fetch`/`XHR`/`WebSocket`/`sendBeacon`/`Worker`), and symlinks inside the project tree.
- **Deterministic Virtual-Time Frame Capture**: Ban `Math.random()`, `Date.now()`, `new Date()`, `setInterval()`, and CSS `transition:`. Drive every visual state from `data-start`, `data-duration`, and seekable GSAP timelines.
- **Root Duration Ceiling**: Raise the root `<div data-composition-id="..." data-duration="...">` BEFORE extending any child clip past the root boundary (`start + duration <= rootDuration`, both finite non-negative numbers).
