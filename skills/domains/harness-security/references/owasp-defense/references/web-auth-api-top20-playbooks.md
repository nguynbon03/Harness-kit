# Top 20 Web, Auth & API Offensive-to-Defensive Playbooks

> **Source**: Distilled & sanitized from `SnailSploit/Claude-Red` (`Skills/web/*`, `Skills/auth/*`, `Skills/api/*`).
> Every playbook provides: **Offensive Attack Vectors & Edge-Case Bypasses**, **CVSS v3.1 Baseline**, and **Surgical Defensive Auto-Patch**.

---

## 1. Injection & Server-Side Execution (`sqli`, `rce`, `ssti`, `xxe`, `deserialization`)

### 1.1 `offensive-sqli` — SQL & NoSQL/JSONB Operator Injection
- **Vectors & Edge Cases**:
  - Classic error/UNION (`' UNION SELECT null,version()--`), boolean blind (`' AND 1=1--`), time-based blind (`pg_sleep(5)`, `SLEEP(5)`, `WAITFOR DELAY`).
  - **Modern Stack Blindspots**: PostgreSQL JSONB operators (`{"a":1}::jsonb ? 'a'`), MySQL `JSON_EXTRACT`, dynamic `ORDER BY` / `GROUP BY` identifiers, Prisma `$queryRawUnsafe`, TypeORM `.where("user.name = '" + name + "'")`, GraphQL filter resolvers, and MongoDB `$where` / `$gt: ""` operator injection.
- **CVSS v3.1**: `9.8 Critical` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` — CWE-89)
- **Surgical Auto-Patch**:
  ```ts
  // ✅ Parameterized query + strict identifier allowlist for ORDER BY
  const ALLOWED_SORT = new Set(['created_at', 'price', 'name']);
  const sortCol = ALLOWED_SORT.has(req.query.sort) ? req.query.sort : 'created_at';
  const rows = await prisma.$queryRaw`SELECT id, name FROM products WHERE category = ${req.query.cat} ORDER BY ${Prisma.raw(sortCol)} DESC`;
  ```

### 1.2 `offensive-rce` — Command & Code Injection
- **Vectors & Edge Cases**: Shell metacharacters (`;`, `|`, `&&`, `` ` ``, `$()`, `\n`) passed into `child_process.exec`, `execSync`, Python `os.system` / `subprocess.Popen(shell=True)`, `eval()`, `new Function()`, or argument injection (`--checkpoint-action=exec=sh` in `tar`/`git`).
- **CVSS v3.1**: `9.8 Critical` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` — CWE-78 / CWE-94)
- **Surgical Auto-Patch**: Replace `exec` with `execFile` / `spawn` (`shell: false`), pass arguments as an explicit string array, prefix user filenames with `./` or `--` to prevent flag injection, and validate against a strict regex (`^[a-zA-Z0-9._-]{1,64}$`).

### 1.3 `offensive-ssti` — Server-Side Template Injection
- **Vectors & Edge Cases**: Rendering user-supplied strings directly as template source (`Handlebars.compile(userInput)`, `nunjucks.renderString(userInput)`, Jinja2 `Template(user_input).render()`, EJS/Pug). Probes: `{{7*7}}`, `${7*7}`, `<%= 7*7 %>`, `__class__.__mro__` gadget traversal.
- **CVSS v3.1**: `9.8 Critical` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` — CWE-1336)
- **Surgical Auto-Patch**: Never compile or interpolate untrusted text into template strings; pass user values strictly as context data (`res.render('invoice', { customerName: req.body.name })`) with auto-escaping enabled.

### 1.4 `offensive-xxe` — XML External Entity Injection
- **Vectors & Edge Cases**: `<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>`, blind OOB parameter entities (`%xxe;`), SVG/DOCX/XLSX XML uploads, SOAP/SAML parsers with `resolveExternals: true`.
- **CVSS v3.1**: `8.6 High` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:N/A:N` — CWE-611)
- **Surgical Auto-Patch**: Disable DTDs and external entities completely (`libxmljs: { noent: false, dtdload: false }`, Python `defusedxml`, Java `disallow-doctype-decl = true`).

### 1.5 `offensive-deserialization` — Insecure Object Deserialization
- **Vectors & Edge Cases**: `node-serialize` IIFE (`_$$ND_FUNC$$_`), `js-yaml.load()` prior to v4 (`!!js/function`), Python `pickle.loads()`, PHP `unserialize()` / `phar://`, Java `ObjectInputStream` gadget chains.
- **CVSS v3.1**: `9.8 Critical` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` — CWE-502)
- **Surgical Auto-Patch**: Use pure data formats (`JSON.parse` + Zod validation, `yaml.load` with `FAILSAFE_SCHEMA`/`JSON_SCHEMA`) and HMAC-sign any state cookies before parsing.

---

## 2. Broken Access Control, Auth & Identity (`idor`, `jwt`, `oauth`, `api-security`, `api-abuse`)

### 2.1 `offensive-idor` — Insecure Direct Object Reference (BOLA)
- **Vectors & Edge Cases**:
  - Horizontal (`user_A` reads/edits `user_B` resource via `/api/orders/1002`) & Vertical privilege escalation.
  - **Protection Bypasses**: HTTP verb switching (`GET` checks auth, `PUT`/`DELETE` skips check), parameter pollution (`?user_id=attacker&user_id=victim`), JSON array wrapping (`{"id": [1002]}`), wildcard IDs (`*`), predictable UUIDv1/sequential IDs, and indirect export/webhook leaks.
- **CVSS v3.1**: `8.1 High` (`CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N` — CWE-639 / API1:2023)
- **Surgical Auto-Patch**:
  ```ts
  // ✅ Always scope query by authenticated session owner/tenant at the DB query layer
  const order = await db.order.findFirst({
    where: { id: req.params.orderId, userId: req.session.userId, tenantId: req.session.tenantId }
  });
  if (!order) return res.status(404).json({ error: 'Not found' });
  ```

### 2.2 `offensive-jwt` — JWT Algorithm Confusion & Header Injection
- **Vectors & Edge Cases**:
  - `alg: "none"` / `"None"` signature stripping; **RS256 -> HS256 confusion** (signing token with server's public RSA key as HMAC secret).
  - Header injection: `kid` SQLi or path traversal (`../../../../dev/null` signed with empty string), `jwk` inline attacker key, `jku`/`x5u` SSRF to attacker JWKS, missing `exp`/`aud`/`iss` validation, `jwt.decode()` used instead of `jwt.verify()`.
- **CVSS v3.1**: `9.1 Critical` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N` — CWE-347)
- **Surgical Auto-Patch**:
  ```ts
  // ✅ Pin algorithm, issuer, audience, and validate kid against strict allowlist
  const payload = jwt.verify(token, PUBLIC_KEY, {
    algorithms: ['RS256'],
    issuer: 'https://auth.example.com',
    audience: 'api.example.com',
    maxAge: '15m'
  });
  ```

### 2.3 `offensive-oauth` — OAuth 2.0 / OIDC Flow Abuse
- **Vectors & Edge Cases**: Partial/regex `redirect_uri` match (`https://app.com.attacker.com`, path traversal `/callback/../../open-redirect`), missing `state` parameter (CSRF account takeover/linking), PKCE downgrade (`code_challenge_method` omitted), implicit flow token leakage via `Referer`, unverified email claim takeover on social login.
- **CVSS v3.1**: `8.8 High` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H` — CWE-352 / CWE-601)
- **Surgical Auto-Patch**: Enforce exact `===` URI matching against pre-registered `redirect_uri` allowlist, require PKCE (`S256`), bind cryptographically random `state` to an `HttpOnly` session cookie, and require `email_verified === true` before linking accounts.

### 2.4 `offensive-api-security` — OWASP API Top 10 (BOPLA, BFLA, Rate Limits, gRPC/WS)
- **Vectors & Edge Cases**:
  - **BOPLA / Mass Assignment**: Injecting `"role":"admin"`, `"balance":99999`, `"isVerified":true` in `POST`/`PATCH` body.
  - **BFLA**: Calling `/api/admin/*` or `DELETE` with regular user token; `X-Original-URL` / `X-Rewrite-URL` header override.
  - **gRPC & WebSocket**: Unauthenticated gRPC server reflection, missing `Origin` check on WebSocket handshake (CSWSH).
- **CVSS v3.1**: `8.8 High` (`CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H` — API3:2023 / API5:2023)
- **Surgical Auto-Patch**: Validate inputs with `.strict()` Zod schemas (never pass `req.body` directly to ORM), enforce role middleware per HTTP method, disable gRPC reflection in production, and verify WebSocket `Origin` + auth token on upgrade.

### 2.5 `offensive-api-abuse` — Endpoint Chaining, Batching & Webhook Hijacking
- **Vectors & Edge Cases**: Bypassing per-request rate limits via batch arrays (`POST /api/batch` with 500 OTP guesses), X-Forwarded-For IP rotation (`127.0.0.1`), GraphQL alias multiplication, unverified incoming payment webhooks.
- **CVSS v3.1**: `7.5 High` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N` — API4:2023 / API6:2023)
- **Surgical Auto-Patch**: Rate-limit by authenticated user/account ID (not spoofable `X-Forwarded-For`), cap batch size (`<= 20` items), and verify webhook HMAC signatures (`crypto.timingSafeEqual`) with timestamp replay window (`<= 300s`).

---

## 3. Client/Server Trust, Concurrency & Protocol Attacks (`xss`, `ssrf`, `race-condition`, `business-logic`, `file-upload`, `graphql`, `open-redirect`, `parameter-pollution`, `request-smuggling`, `waf-bypass`)

| Skill | Primary Attack Vectors & Edge Cases | CVSS v3.1 | Surgical Auto-Patch Recipe |
|---|---|---|---|
| **`offensive-xss`** | Stored/Reflected/DOM XSS, `dangerouslySetInnerHTML`, `javascript:` in `href`, SVG upload, mXSS (`DOMPurify` bypass via namespace confusion), postMessage without `event.origin` check. | `7.1 High` (CWE-79) | Escape contextually, sanitize HTML with `DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })`, validate `href` protocol (`^https?:`), and deploy strict nonce-based `Content-Security-Policy`. |
| **`offensive-ssrf`** | Cloud IMDS (`http://169.254.169.254/latest/meta-data/`), IPv6/octal/decimal IP bypass (`0x7f000001`, `[::ffff:127.0.0.1]`), DNS rebinding, HTTP 302 redirect hop to internal Redis/Kubelet. | `9.1 Critical` (CWE-918) | Parse URL, allow only `https:`, resolve hostname via DNS once, reject RFC1918/loopback/link-local (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`), and set `redirect: 'error'`. |
| **`offensive-race-condition`** | Single-packet HTTP/2 burst (`20-50` parallel requests arriving in `<1ms`) exploiting check-then-act (TOCTOU) on balance transfers, coupon redemption, or one-time invites. | `8.1 High` (CWE-362) | Use single-statement atomic SQL (`UPDATE wallets SET balance = balance - $1 WHERE id = $2 AND balance >= $1 RETURNING balance`), `SELECT ... FOR UPDATE`, or Redis distributed lock + unique `Idempotency-Key` constraint. |
| **`offensive-business-logic`** | Negative quantity/price (`qty: -5`), currency rounding arbitrage, skipping multi-step checkout states (`step 1 -> step 4`), self-referral loops, timezone/replay coupon reuse. | `8.6 High` (CWE-840) | Enforce positive integer/decimal domain invariants (`z.number().int().positive()`), recalculate prices server-side from DB catalog, and validate server-side state-machine transitions. |
| **`offensive-file-upload`** | Double extensions (`shell.php.png`), null byte/path traversal (`../../etc/cron.d/pwn`), polyglot GIF/JS, SVG stored XSS, ImageMagick `mvg`/`svg` SSRF/RCE, zip slip (`../` in archive entries). | `8.8 High` (CWE-434) | Verify magic bytes (`file-type`), strip path & rename to `<UUID>.<ext>`, store outside webroot on S3/R2, serve from isolated CDN domain with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. |
| **`offensive-graphql`** | Production introspection dump, nested circular query DoS (`user { friends { user { friends } } }`), 100x alias batching brute-force, field suggestion harvesting, resolver-level BOLA. | `7.5 High` (CWE-200) | Disable introspection in prod, enforce max query depth (`<= 7`) & query complexity/cost limits, cap aliases per request (`<= 10`), and apply per-resolver authorization guards. |
| **`offensive-open-redirect`** | `?next=//evil.com`, `?redirect=https:evil.com`, `\t`/`\r\n` bypass, OAuth `code`/`token` Referer exfiltration, SSRF filter bypass chaining. | `6.1 Medium` (CWE-601) | Restrict redirect targets to relative paths matching `^\/[a-zA-Z0-9_\-\/]*$` (reject `//` or `\\`) or validate against an exact hostname allowlist. |
| **`offensive-parameter-pollution`** | Supplying duplicate query/body keys (`?id=1&id=2`) where WAF/validator inspects first value (`1`) while backend framework uses last value (`2`) or concatenates `1,2`, or server-side URL injection (`?id=1%26role=admin`). | `6.5 Medium` (CWE-235) | Reject duplicate query keys or normalize parameters into scalar strings via strict schema (`z.string()`) before authorization, and use `URLSearchParams` when building upstream URLs. |
| **`offensive-request-smuggling`** | `CL.TE`, `TE.CL`, `TE.TE` obfuscation (`Transfer-Encoding: xchunked`), and HTTP/2-to-HTTP/1.1 (`H2.CL` / `H2.TE`) downgrade desync poisoning reverse-proxy caches or hijacking sibling requests. | `9.1 Critical` (CWE-444) | Normalize HTTP/2 end-to-end, reject ambiguous requests containing both `Content-Length` and `Transfer-Encoding`, and configure reverse proxies to drop malformed chunk headers. |
| **`offensive-waf-bypass`** | Double URL/Unicode overlong encoding, multipart boundary mutation, JSON/XML content-type switching, chunked transfer splitting, SQL inline comments (`/*!50000SELECT*/`), >128KB body padding (Cloudflare/AWS WAF body inspection limit). | `7.5 High` (CWE-693) | Never rely on WAF as primary control; enforce max request body size at application ingress, canonicalize input before validation, and fix root-cause sink (parameterized queries / context output encoding). |
