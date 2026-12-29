# SnailSploit/claude-red (78-Skill Purple-Team Security) — CLI Reference & Command Schema (claude-red-ctl)

- **Repo ID**: #20
- **Cluster**: Cluster 5 — Purple-Team Security, AST Review & 80/80 Harness
- **Primary Skill**: `$HOME/.mykit/skills/security-owasp-defense/SKILL.md`
- **Bound CLI Binary**: `$HOME/.local/bin/claude-red-ctl`
- **Dedicated Subagent**: `security-reviewer`
- **Auto-Trigger Keywords**: `bảo mật`, `security`, `auth`, `đăng nhập`, `login`, `password`, `hash`, `token`, `idor`, `hack`

## 1. Core Architectural Essence

- **Essence**: Tự động phòng thủ OWASP Top 10: Chống xem trộm dữ liệu người khác (Anti-IDOR), khóa dòng giao dịch tiền tệ (Row Lock), chống gửi trùng (Idempotency).
- **Mental Model Analogy**: Đội đặc nhiệm vừa đóng vai kẻ trộm thử bẻ khóa ngân hàng mình, vừa lắp luôn két sắt chống đạn.

## 2. Live CLI `--help` Output & Subcommands

```text
Usage:
  claude-red-ctl audit [target-path] [--skills sqli,idor,jwt,oauth,xss,ssrf,race,rce,upload,graphql,cicd,ai] [--scope local-lab]
  claude-red-ctl verify-skill [file-or-dir]
  claude-red-ctl playbooks [category-or-skill]
  claude-red-ctl log [dir]
```

## 3. CLI Implementation Header & Subcommand Router

```javascript
#!/usr/bin/env node
/**
 * claude-red-ctl — Offensive-to-Defensive Security Auditor & Playbook Engine (SnailSploit/Claude-Red)
 * Enforces 3 Mandatory Safety Gates Mechanically:
 *   1. Lab/Local Isolation Gate (--scope local-lab default): Blocks external URLs/IPs.
 *   2. Written Scope & Full Session Audit Log: Appends JSONL to <cwd>/.serena/memories/claude-red-audit.jsonl & /tmp/ck-agent-blackbox.jsonl.
 *   3. Skill Dependency Security Verifier (verify-skill): Scans SKILL.md for prompt injection, hidden unicode, pipe-to-sh & exfil.
 */

const fs = require('fs');
const path = require('path');

const CLAUDE_RED_CATEGORIES = [
  { id: '01-reconnaissance', name: 'Reconnaissance & OSINT', skills: ['offensive-subdomain-enum', 'offensive-port-recon', 'offensive-osint-harvester', 'offensive-tech-fingerprinting'] },
  { id: '02-sql-injection', name: 'SQL & NoSQL Injection', skills: ['offensive-sqli', 'offensive-nosqli', 'offensive-blind-sqli', 'offensive-orm-leak'] },
  { id: '03-access-control', name: 'Broken Access Control & IDOR', skills: ['offensive-idor', 'offensive-bola', 'offensive-bfla', 'offensive-privilege-escalation'] },
  { id: '04-authentication', name: 'Authentication & JWT Attacks', skills: ['offensive-jwt', 'offensive-session-fixation', 'offensive-mfa-bypass', 'offensive-credential-stuffing'] },
  { id: '05-oauth-sso', name: 'OAuth 2.0, OIDC & SAML', skills: ['offensive-oauth', 'offensive-oidc-confusion', 'offensive-saml-signature-bypass', 'offensive-pkce-downgrade'] },
  { id: '06-ssrf', name: 'Server-Side Request Forgery', skills: ['offensive-ssrf', 'offensive-cloud-metadata-ssrf', 'offensive-blind-ssrf', 'offensive-dns-rebinding'] },
  { id: '07-xss-client', name: 'Cross-Site Scripting & Client Injection', skills: ['offensive-xss', 'offensive-dom-xss', 'offensive-cst-injection', 'offensive-postmessage-abuse'] },
  { id: '08-rce-ssti', name: 'Remote Code Execution & SSTI', skills: ['offensive-rce', 'offensive-ssti', 'offensive-cmd-injection', 'offensive-deserialization'] },
  { id: '09-concurrency', name: 'Race Conditions & TOCTOU', skills: ['offensive-race-condition', 'offensive-single-packet-race', 'offensive-idempotency-bypass'] },
  { id: '10-file-handling', name: 'File Upload, LFI & Path Traversal', skills: ['offensive-file-upload', 'offensive-path-traversal', 'offensive-xxe'] },
  { id: '11-cicd-supply-chain', name: 'CI/CD & Supply Chain Security', skills: ['offensive-cicd-secrets', 'offensive-gha-pwn-request', 'offensive-dependency-confusion'] },
  { id: '12-ai-llm-security', name: 'AI, LLM & RAG Red Teaming', skills: ['offensive-ai-security', 'offensive-prompt-injection', 'offensive-excessive-agency'] },
  { id: '13-graphql-api', name: 'GraphQL, gRPC & Modern APIs', skills: ['offensive-graphql', 'offensive-api-abuse', 'offensive-mass-assignment'] },
  { id: '14-cloud-aws-gcp', name: 'Cloud IAM & Storage Exploitation', skills: ['offensive-iam-privesc', 'offensive-s3-misconfig', 'offensive-k8s-rbac'] },
  { id: '15-containers', name: 'Container & Kubernetes Escape', skills: ['offensive-container-escape', 'offensive-kubelet-api', 'offensive-service-account-abuse'] },
  { id: '16-active-directory', name: 'Active Directory & Lateral Movement', skills: ['offensive-kerberoasting', 'offensive-asreproast', 'offensive-dcsync', 'offensive-adcs-abuse'] },
  { id: '17-network-pivoting', name: 'Network Pivoting & Tunneling', skills: ['offensive-chisel-pivot', 'offensive-ligolo-tunnel', 'offensive-dns-exfil'] },
  { id: '18-crypto-attacks', name: 'Cryptographic Implementation Flaws', skills: ['offensive-padding-oracle', 'offensive-weak-prng', 'offensive-hash-length-extension'] },
  { id: '19-business-logic', name: 'Business Logic & Payment Flows', skills: ['offensive-price-tampering', 'offensive-webhook-replay', 'offensive-coupon-stacking'] },
  { id: '20-cache-http', name: 'Web Cache Poisoning & HTTP Smuggling', skills: ['offensive-http-smuggling', 'offensive-cache-poisoning', 'offensive-cache-deception'] },
  { id: '21-mobile-iot', name: 'Mobile APK/iOS & IoT Firmware', skills: ['offensive-apk-reversing', 'offensive-cert-pinning-bypass', 'offensive-deeplink-hijack'] },
  { id: '22-evasion-edr', name: 'Detection Engineering & Payload Analysis', skills: ['offensive-yara-evasion-analysis', 'offensive-amsi-telemetry-audit', 'offensive-siem-gap-mapper'] },
  { id: '23-reporting-remediation', name: 'Attack Chain Synthesis & Auto-Remediation', skills: ['offensive-killchain-composer', 'offensive-cvss-calculator', 'offensive-auto-patch-verifier'] }
];

const DETECTORS = [
  {
    alias: 'sqli',
    skill: 'offensive-sqli',
    cvss: '9.8 Critical',
    score: 9.8,
    vector: 'Unparameterized SQL query interpolation (CWE-89)',
    remediation: 'Use parameterized placeholders ($1 / ?) or safe ORM bindings: db.query("SELECT * FROM users WHERE id = $1", [userId])',
    testLine(line) {
      if (/^\s*(\/\/|#|\/\*|\*)/.test(line)) return false;
      return (
        /(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^;]*\$\{[^}]+\}/i.test(line) ||
        /(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^;]*['"]\s*\+\s*[a-zA-Z0-9_$.]+/i.test(line) ||
        /\$(?:queryRawUnsafe|executeRawUnsafe)\s*\(/i.test(line) ||
        /rawQuery\s*\(\s*`[^`]*\$\{/i.test(line) ||
        /DB::raw\s*\(\s*["'`][^"'`]*(\$\{|\.\s*\$|\$[a-zA-Z_])/i.test(line) ||
        /f["'](?:SELECT|INSERT|UPDATE|DELETE)\b[^"']*\{[^}]+\}/i.test(line)
      );
    }
  },
  {
    alias: 'idor',
    skill: 'offensive-idor',
    cvss: '8.6 High',
    score: 8.6,
    vector: 'Direct object reference via params/query without tenant/owner scope check (CWE-639)',
    remediation: 'Enforce compound tenant/owner filter in query: db.model.findFirst({ where: { id: req.params.id, userId: req.user.id } })',
    testLine(line, ctxLines) {
      if (/^\s*(\/\/|#|\/\*|\*)/.test(line)) return false;
      const hasDirectLookup = /\b(?:findById|findUnique|findByIdAndUpdate|findByIdAndDelete|deleteById)\s*\(\s*(?:req\.(?:params|query|body)\.[a-zA-Z0-9_]+|params\.[a-zA-Z0-9_]+)/.test(line) ||
        (/\b(?:findById|findUnique|update|delete)\s*\(/.test(line) && /req\.(?:params\.id|query\.userId|body\.userId)/.test(ctxLines));
      if (!hasDirectLookup) return false;
      const hasOwnerCheck = /\b(?:userId|ownerId|organizationId|tenantId|accountId|createdBy|req\.user|session\.user)\b/.test(ctxLines);
      return !hasOwnerCheck;
    }
  },
  {
    alias: 'jwt',
    skill: 'offensive-jwt',
    cvss: '9.1 Critical',
    score: 9.1,
    vector: 'Unverified jwt.decode(), algorithms: ["none"], or hardcoded weak JWT secret (CWE-347)',
    remediation: 'Use jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["RS256", "HS256"] }) with high-entropy env secret',
    testLine(line, ctxLines) {
      if (/^\s*(\/\/|#|\/\*|\*)/.test(line)) return false;
      if (/\bjwt\.decode\s*\(/.test(line) && !/\bjwt\.verify\s*\(/.test(ctxLines)) return true;
      if (/algorithms\s*:\s*\[[^\]]*['"]none['"]/i.test(line)) return true;
      if (/\bjwt\.(?:sign|verify)\s*\([^,]+,\s*['"](?:secret|123456|password|jwt[_-]?secret|changeme|dev)['"]/i.test(line)) return true;
      return false;
    }
  },
  {
    alias: 'oauth',
    skill: 'offensive-oauth',
    cvss: '8.1 High',
    score: 8.1,
    vector: 'Unvalidated OAuth redirect_uri or callback missing CSRF state verification (CWE-601/CWE-352)',
    remediation: 'Validate redirect_uri against strict allowlist and verify timingSafeEqual(req.query.state, req.session.oauthState)',
    testLine(line, ctxLines) {
      if (/^\s*(\/\/|#|\/\*|\*)/.test(line)) return false;
      if (/(?:res\.redirect|Response\.redirect)\s*\(\s*req\.(?:query|body)\.(?:redirect_uri|redirectUrl|returnUrl|next)\b/.test(line)) {
        if (!/allowlist|whitelist|ALLOWED_|startsWith\(['"]\/['"]\)/i.test(ctxLines)) return true;
      }
      if (/(?:oauth.*callback|exchangeCodeForToken|authorization_code)/i.test(line) && /req\.query\.code/.test(ctxLines) && !/\bstate\b/.test(ctxLines)) {
        return true;
      }
      return false;
    }
  },
  {
    alias: 'ssrf',
    skill: 'offensive-ssrf',
    cvss: '8.6 High',
    score: 8.6,
    vector: 'User-controlled URL passed directly to outbound HTTP client without allowlist/private-IP guard (CWE-918)',
    remediation: 'Parse with new URL(input), enforce hostname allowlist, and block RFC1918/169.254.169.254 metadata IPs before fetch()',
    testLine(line, ctxLines) {
      if (/^\s*(\/\/|#|\/\*|\*)/.test(line)) return false;
      const outbound = /\b(?:fetch|axios(?:\.(?:get|post|put|request))?|http\.get|https\.get|requests\.(?:get|post)|urllib\.request\.urlopen)\s*\(\s*(?:req\.(?:body|query|params)\.[a-zA-Z0-9_]+|`[^`]*\$\{req\.(?:body|query|params)\.)/.test(line);
      if (!outbound) return false;
      return !/\b(?:allowlist|whitelist|ALLOWED_HOSTS|isPrivateIp|validateUrl)\b/i.test(ctxLines);
    }
  },
  {
    alias: 'xss',
    skill: 'offensive-xss',
    cvss: '7.5 High',
    score: 7.5,
    vector: 'Unescaped HTML sink (dangerouslySetInnerHTML / v-html / innerHTML) without DOMPurify (CWE-79)',
    remediation: 'Sanitize before rendering: dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(untrustedHtml) }} or use textContent',
    testLine(line, ctxLines) {
      if (/^\s*(\/\/|#|\/\*|\*)/.test(line)) return false;
      const sink = /\b(?:dangerouslySetInnerHTML|v-html)\b|\.innerHTML\s*=|\.outerHTML\s*=|\bdocument\.write\s*\(/.test(line);
      if (!sink) return false;
      return !/\b(?:DOMPurify|sanitizeHtml|sanitize)\b/.test(ctxLines);
    }
  },
  {
    alias: 'rce',
    skill: 'offensive-rce',
    cvss: '9.8 Critical',
    score: 9.8,
```
