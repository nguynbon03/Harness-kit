# Enterprise Network Topology & VN Information Security Compliance Blueprint

> **Sources**: Distilled from Trần Đồng's `SA/09` (`hinh-09/01-cap-do-2.svg`, Bài 2 deployment topology) and `POC_ACF-VNeID-Integration` RAR integration architecture — [YouTube Reference](https://www.youtube.com/watch?v=cicxci_9c2E).
> **Use when**: Designing or auditing on-prem/hybrid/cloud 6-zone VLAN networks, Nginx split-subdomain reverse proxies, default-deny firewalls, VN Level 2/3 dossiers (`TCVN 14423:2026` & `Nghị định 331/2026`), or inter-agency VNeID/RAR `mTLS` + `HMAC` integrations.

---

## 1. VN Information Security Level 2 Baseline (`TCVN 14423:2026` & `Nghị định 331/2026`)

### Scope & Classification Rule
- **Level 2 triggers**: Internal enterprise system processing PII, **OR** online public service with `< 100,000` users (`< 10,000` users when handling sensitive personal data).
- **Higher-level criterion wins**: If any single subsystem or data class crosses a Level 3 threshold, the entire system inherits Level 3 controls.

### Mandatory Level 2 Minimums
| Control Domain | Level 2 Mandatory Minimum | Level 3+ Upgrade Path |
|---|---|---|
| **Network Zones** | `>= 4` isolated zones (`Edge`, `DMZ`, `Server/App`, `Internal`) | Pre-isolate `Data VLAN 30` + `Admin VLAN 99` at Level 2 so Level 3 needs zero re-architecting |
| **Perimeter Defense** | HA Edge Router/Firewall + IPS + WAF | Add dedicated Anti-DDoS scrubbing (mandatory from Level 3) |
| **Centralized Logging** | Central log sink over `TLS syslog 6514`, retained `>= 1 month` | Extend retention per dossier, SIEM correlation, WORM tamper-proof storage |
| **Privileged Access** | Admin `VPN + MFA`, password/credential rotation `< 3 months` | Hardware MFA / PAM session vault + just-in-time elevation |
| **Backup Isolation** | Infrastructure-separated backup host/network | Full 3-2-1 off-site immutable backups (mandatory from Level 3) |

> **Future-Proof Rule**: Always segment `Data VLAN 30` and `Admin VLAN 99` at Level 2. Re-IPing databases or splitting admin planes after go-live causes outage risk and re-certification churn.

---

## 2. 6-Zone VLAN Reference Topology & Cloud 1-to-1 Mapping

```mermaid
flowchart LR
  INET["Internet Clients"] -->|TCP 443 / 80->301| EDGE["Edge: HA Router + FW/IPS"]
  STAFF["Internal VLAN 50 (Staff)"] -->|TCP 443| DMZ
  EDGE -->|TCP 443| DMZ["DMZ VLAN 10: HA VIP + WAF + Nginx RP"]

  subgraph APP_Z["App/Worker VLAN 20"]
    API["Stateless API Replicas (8080/8443)"]
    PGB["PgBouncer (6432)"]
    WRK["Isolated Job Workers"]
    TAG["Integration Hub / TAG"]
  end

  subgraph DATA_Z["Data VLAN 30"]
    DB["PostgreSQL Primary + Read Replica (5432 TLS)"]
    S3["MinIO / S3 Object Storage (9000/HTTPS)"]
  end

  subgraph ADMIN_Z["Admin VLAN 99"]
    JMP["Jump Host (SSH 22 + Recording)"]
    LOG["Central Log (TLS Syslog 6514)"]
    BKP["Isolated Backup Server (1 Port)"]
  end

  DMZ -->|API: 8080/8443| API
  DMZ -.->|"Upload Subdomain PUT <=100MB"| S3
  API --> PGB
  PGB -->|5432 TLS| DB
  WRK -->|5432 TLS| DB
  WRK -->|Scoped Job Creds| S3
  VPN["Admin VPN + MFA"] -->|SSH 22| JMP
  JMP -.->|SSH 22 Maint| APP_Z
  JMP -.->|SSH 22 Maint| DATA_Z
  APP_Z -->|6514 TLS| LOG
  DATA_Z -->|6514 TLS| LOG
  DMZ -->|6514 TLS| LOG
  DB -->|1 Dedicated Port| BKP
  TAG <-->|"Site-to-Site VPN + mTLS/Token 8443"| RAR["Inter-Agency / RAR VNeID"]
```

### Zone-by-Zone Responsibilities
1. **`Edge`**: HA Router + Firewall/IPS. Expose public `TCP 443` only; `TCP 80` MUST only return HTTP `301` to HTTPS (zero app routing on port 80). Add Anti-DDoS from Level 3.
2. **`DMZ VLAN 10`**: Reverse Proxy (Nginx) + WAF behind HA VIP with TLS termination. Split traffic by subdomain:
   - **Upload subdomain** (e.g., `upload.example.vn`): stream `PUT <= 100MB` directly to Object Storage / presigned targets (keeps large payload I/O off API worker pools).
   - **Main API subdomain** (e.g., `api.example.vn`): strict per-session & per-IP rate limits, request-size caps, security headers.
3. **`App/Worker VLAN 20`**: Stateless API replicas (`8080`, accept traffic **ONLY** from DMZ Nginx IPs), PgBouncer (`6432`) for pooled DB connections, and isolated background job workers with no public ingress.
4. **`Data VLAN 30`**: Primary DB + Read Replica (`5432`, PostgreSQL+TLS, accept **ONLY** App/Worker IPs) + MinIO/S3 (`9000`, per-job least-privilege credentials — never share a root/admin bucket key across services).
5. **`Internal VLAN 50`**: Corporate/staff endpoints. Route staff web/API traffic via `443` through DMZ WAF/Reverse Proxy — **NEVER** directly to Data VLAN 30.
6. **`Admin VLAN 99`**: Jump host (`SSH 22` strictly behind `VPN + MFA` with full SSH session recording), Central Log Server (`TLS syslog 6514`, `>= 1 month` retention), and Isolated Backup Server.

### On-Premises to Cloud 1-to-1 Mapping
| On-Premises Primitive | Cloud Equivalent (AWS / GCP / Azure / CF) | Invariant |
|---|---|---|
| Physical Edge Firewall + IPS | Security Groups + Network ACLs + Cloud Network FW | Identical default-deny rule matrix |
| Hardware WAF + HA Load Balancer VIP | Managed WAF + ALB / Cloudflare WAF + LB | Same subdomain split & rate limits |
| VLANs (`10`, `20`, `30`, `50`, `99`) | Public / Private / Isolated VPC Subnets & Route Tables | Identical zone isolation & no DB public IP |
| Physical Jump Host + Admin VPN | Bastion / SSM Session Manager + Zero-Trust MFA | Session recording + `< 3 month` rotation |

> **Core Rule**: Moving to Cloud changes the implementation primitives, **never** the firewall rule matrix.

---

## 3. Default-Deny Firewall Matrix & Dev-Ops Port-Opening Ticket Protocol

### Explicit Allow / Explicit Deny Matrix (Default Policy: `* -> * : DENY`)
| Source Zone | Destination Zone | Protocol / Port | Action | Constraint / Rationale |
|---|---|---|---|---|
| `Internet` | `DMZ (VLAN 10)` | `TCP 443` (`80` -> `301` only) | **ALLOW** | Public HTTPS ingress via HA VIP + WAF |
| `Internal (VLAN 50)` | `DMZ (VLAN 10)` | `TCP 443` | **ALLOW** | Staff access audited through WAF/RP |
| `DMZ (VLAN 10)` | `App (VLAN 20)` | `TCP 8080` (or `8443` TLS) | **ALLOW** | Source-pinned strictly to DMZ Nginx IPs |
| `App/Worker (VLAN 20)` | `Data (VLAN 30)` | `TCP 5432` (DB) / `9000` (S3) | **ALLOW** | Source-pinned to App/Worker IPs; DB uses TLS via PgBouncer `6432` |
| `Admin VPN (MFA)` | `Jump (VLAN 99)` | `TCP 22` | **ALLOW** | MFA-authenticated admin entry only |
| `Jump (VLAN 99)` | `All Managed Hosts` | `TCP 22` | **ALLOW** | Recorded admin maintenance sessions |
| `All Zones` | `Central Log (VLAN 99)` | `TCP 6514` | **ALLOW** | One-way TLS syslog push (`>= 1 month` retention) |
| `Data/DB (VLAN 30)` | `Backup (VLAN 99)` | `1 dedicated port` | **ALLOW** | Scoped backup transport only |
| `DMZ (VLAN 10)` | `Data (VLAN 30)` | `ANY` | **DENY** | Compromised edge/RP must never touch DB |
| `Internal (VLAN 50)` | `Data (VLAN 30)` | `ANY` | **DENY** | Zero direct workstation-to-DB access |
| `Any` | `Admin (VLAN 99)` | `ANY` (except `6514` & 1 backup port) | **DENY** | Protects jump, SIEM logs, and backups from lateral movement |
| `Data (VLAN 30)` | `Internet` | `ANY` | **DENY** | Blocks data exfiltration & unpinned package pulls |

### Ownership Boundary & Port-Opening Ticket Protocol
- **Network / Security Team owns**: Edge FW/IPS, Hardware/Managed WAF, VLAN ACLs, Site-to-Site VPN, Admin VPN+MFA, and Central Log/Backup infrastructure.
- **Techlead / Dev Team owns**: DMZ Nginx reverse-proxy configs, subdomain routing (API vs upload), Nginx IP/domain filtering, TLS cipher configuration, stateless App/Worker containers, and application-level `mTLS`/`HMAC` verification.
- **Port-Opening Ticket (mandatory before any firewall change)**:
  - `Ticket ID` · `Source (Zone + Static IP/CIDR)` · `Destination (Zone + Static IP/CIDR)` · `Protocol & Port` · `Direction` · `Expiry / Review Date` · `Business & Security Justification`.

### Internal Encryption-in-Transit Rule
- Plaintext internal `HTTP 8080` (DMZ -> App) or `S3 HTTP 9000` (App -> MinIO) is permissible **ONLY** inside the **same physical Data Center** with strict Firewall IP pinning and isolated VLANs.
- **Switch immediately** to `HTTPS 8443` and `S3 over HTTPS` (TLS 1.2+/1.3) whenever traffic traverses cloud VPC peering/WAN/inter-DC links, or whenever mandated by the system's VN security-level dossier.

---

## 4. Inter-Agency / VNeID (RAR) Integration Security Pattern

For government or inter-agency integrations (e.g., `POC_ACF-VNeID-Integration` connecting to RAR / C06):

### A. Outbound Service-to-Service (`App -> Integration Hub/TAG -> RAR`)
1. **Dedicated Site-to-Site VPN**: All agency API traffic traverses a dedicated IPsec / leased-line tunnel — never raw public internet.
2. **`mTLS` + Access Token on Port `8443`**: Mutual X.509 client & server certificate validation combined with short-lived scoped tokens.
3. **Isolated Integration Hub (TAG)**: Isolate agency certificates, token refresh, request signing, retry/idempotency, and audit trail in a dedicated TAG service inside VLAN 20 so core business replicas never hold agency private keys.

### B. Inbound Callbacks / Webhooks (Consent Granted/Revoked, Data Deletion)
Enforce **3 stacked defense-in-depth layers** so spoofed deletion or consent-tampering requests are rejected before reaching business logic:
1. **Edge Firewall Deny-All**: Block all public IPs/ports except **1 fixed dedicated webhook domain** on `TCP 443`.
2. **DMZ Nginx Webhook IP Whitelist**: Pin the webhook route exclusively to RAR/agency-registered egress IPs:
   ```nginx
   location = /webhooks/vneid/consent {
       allow 203.0.113.10/32; # Replace with verified RAR egress IP/CIDR
       deny all;
       client_max_body_size 1m;
       proxy_pass https://tag-upstream:8443;
   }
   ```
3. **Application `HMAC` Payload Verification (Constant-Time)**:
   - Verify `HMAC-SHA256` over the **raw request bytes** + timestamp header using constant-time comparison (`crypto.timingSafeEqual` / `hmac.compare_digest`).
   - Reject stale timestamps outside replay window (e.g., `+-300s`) and enforce an **idempotency key** per webhook event ID before mutating consent or deleting citizen data.

---

## 5. 6 Contract-Ready Architecture Questions

Lock written sign-off on all 6 questions before committing infrastructure spend or SOW timelines:
1. **Ownership boundaries**: Exact RACI split between Network/Security (Edge FW/IPS/WAF/VPN) vs Dev/Techlead (Nginx/App/TAG/TLS) and SLA for Port-Opening Tickets?
2. **Network segmentation**: Confirmed VN security level (Level 2 vs Level 3) and pre-isolation of all 6 zones (including `VLAN 30` & `VLAN 99`) with default-deny rules?
3. **CPU/RAM & capacity sizing**: Peak RPS, upload stream budget (`<= 100MB`), PgBouncer pool ceiling, DB IOPS/replica sizing, and `>= 1 month` central log disk sizing?
4. **Cloud vs On-Premises (or Hybrid)**: Data residency/regulatory constraints, 1-to-1 Security Group/Subnet parity, and mandatory `HTTPS 8443` across cloud/WAN hops?
5. **TCO cost**: 3-to-5-year total cost including HA pairs (Router/FW/WAF/VIP), DB replica, backup storage, SIEM log volume, and dedicated Site-to-Site VPN lines?
6. **Failure / DR runbook**: Concrete RPO/RTO, tested failover procedures (HA VIP, Primary -> Read Replica, isolated backup restore), and a verified 1-command rollback?

---

## 6. 12 Cross-Cutting Enterprise Design Controls

| # | Control | Production Requirement |
|---|---|---|
| 1 | **AuthN** | Admin `VPN + MFA` with `< 3 month` password rotation; `mTLS` + scoped token (`8443`) for agency S2S |
| 2 | **AuthZ** | Least-privilege per-job MinIO/S3 credentials; object/tenant & citizen-consent enforcement in service layer |
| 3 | **Network** | 6-zone VLANs (`Edge/10/20/30/50/99`), default-deny firewall matrix, mandatory Port-Opening Tickets |
| 4 | **Encryption** | Public TLS 1.2+/1.3 (`443`), PG+TLS (`5432`), Syslog+TLS (`6514`); switch `8080/9000` -> `8443/HTTPS` on cloud/WAN/dossier |
| 5 | **File Ingestion** | Dedicated upload subdomain (`PUT <= 100MB`) direct to object storage/quarantine before core API/DB |
| 6 | **Background Jobs** | Isolated workers in VLAN 20, bounded queues, scoped per-job credentials, zero direct public ingress |
| 7 | **Dedup** | Event idempotency keys on webhooks (consent/deletion) and retries to prevent duplicate state mutations |
| 8 | **Tamper Resistance** | Constant-time `HMAC` verification on raw webhook body, SSH session recording, isolated VLAN 99 central logs |
| 9 | **Fault Tolerance** | HA Edge/WAF VIP, stateless multi-replica App, PgBouncer (`6432`), Primary + Read Replica DB, isolated backup |
| 10 | **Anti-Abuse** | WAF + per-session/per-IP rate limits on API subdomain, strict body caps, Anti-DDoS (mandatory Level 3) |
| 11 | **Observability** | Central TLS syslog (`6514`, `>= 1 month`), `/health` probes, end-to-end trace IDs across DMZ -> App -> TAG -> RAR |
| 12 | **Build Sequence** | Lock Level 2/3 dossier & 6 VLANs (incl. `30/99`) -> HA Edge/DMZ/Jump/Log -> DB/PgBouncer/S3 -> App/Workers -> VPN+`mTLS`/`HMAC` -> DR & pentest |
