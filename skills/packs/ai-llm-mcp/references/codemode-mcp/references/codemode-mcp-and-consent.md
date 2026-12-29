# Code-Mode MCP, Dry-Run Writes & Out-of-Band Secret Hygiene

> Distilled from `vibery-studio/gws-mcp` (Tony Bui / Cloudflare Code Mode) and `Buildflow` Human-in-the-Loop Checkpoints.

## 1. Why Raw MCP Tool Lists Fail at Scale (Context Bloat)
Exposing 50–100 individual CRUD tools in an MCP server burns 25,000–60,000 tokens on every turn before the user says a word.
- **Two-Tool Code Mode Pattern (`search` + `execute`)**:
  1. `search(query)`: Searches typed SDK definitions (generated from pinned OpenAPI / Discovery schemas with Zod validation) and returns compact TypeScript signatures + side-effect labels (`read`, `write`, `destructive`).
  2. `execute(code, { apply?: boolean })`: Runs a short JS/TS snippet inside a zero-network Dynamic Worker / V8 isolate where the ONLY globals are `sdk` and `console`, bounded by hard resource limits (e.g., `45s` wall time, `<= 50` SDK calls per turn).

## 2. Dry-Run by Default (`apply: true`) & Risk Checkpoints
- Any `write` call inside `execute(code)` without `apply: true` **must not mutate upstream state**; instead, it returns a deterministic **Request Plan** showing target resource, diff/payload, and destructive flags (deletes, public shares, ad spend, customer emails).
- **Mandatory Human Checkpoints (`Buildflow` Law)**: Agent execution MUST pause for explicit human approval before:
  1. Touching real customer PII or production records.
  2. Spending money, issuing refunds, or altering pricing/ad budgets.
  3. Publishing public posts/pages or sending external emails/messages.
  4. Deleting data or revoking permissions.

## 3. Never Accept Secrets Through Chat (`One-Time 10-Minute Link`)
Anything pasted into an AI chat remains permanently in chat transcripts and provider logs.
- **Rule**: `sdk.settings.set` MUST refuse sensitive tokens in chat; `sdk.settings.get` returns only `{ configured: boolean }`.
- **Local Mode**: Read secrets strictly via `--stdin` or hidden terminal prompt (`settings set key --stdin`), encrypted at rest (`AES-GCM` / OS Keychain).
- **Remote Mode**: Return a **single-use, 10-minute URL** (`/settings/set?token=...`) bound to the authenticated user session so the human enters the secret directly into the encrypted vault out-of-band.

## 4. Measured Token Benchmark (`22x`), `AI Undo` & Two-Tier Access Ceiling (`Vibery Sites` + `TOSE`)
- **Measured Proof (`45` Claude Sonnet Runs)**: Two-tool `search` + `execute` completed WordPress/WooCommerce SEO & order tasks in **`9,342–15,692` tokens (`3/3` pass)** vs **`66,493–274,518` tokens (`0/3` pass)** on multi-tool raw JSON MCPs (where 10-row pagination silently miscalculated 14 orders / `$747` as 10 orders / `$549.50`!). Filter & aggregate inside server `execute`, returning compact summaries.
- **`AI Undo (change_id)` + Human-Edit Supremacy**: Before any AI mutation, snapshot the prior record and return a `change_id` for 1-command Undo. **Rule**: If a human modified the record *after* `change_id`, Undo MUST skip overwriting the human's newer edit.
- **Two-Tier Scope Ceiling & Zero-Token Git Proxy**: Combine OAuth action groups with a hard per-resource ceiling (`Read-Only` -> `Read-Edit` -> `Full`), and route agent Git push/PR calls through a **PR Proxy** so the agent container never holds a raw GitHub token and can never self-merge its own PR.

## 5. Human-Only Stage Script (`read -s` -> `gh secret set` / `.env`)

When provisioning requires human clicks (OAuth dashboards, webhooks, billing secrets), generate an ephemeral interactive bash script (`bash -n` checked) rather than asking the user to paste credentials in chat:
```bash
read -r -s -p "Enter STRIPE_WEBHOOK_SECRET: " VAL; echo ""
printf '%s\n' "STRIPE_WEBHOOK_SECRET=${VAL}" >> .env
printf '%s' "$VAL" | gh secret set STRIPE_WEBHOOK_SECRET
unset VAL
```
Keep secrets out of stdout, logs, and agent context at every step.

