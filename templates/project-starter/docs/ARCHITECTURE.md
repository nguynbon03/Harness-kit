# System Architecture, Multi-Flow Sequences & Cloud Scars (`docs/ARCHITECTURE.md`)  
*(Kiến Trúc Hệ Thống, Luồng Đa Kịch Bản & Sự Cố Thực Chiến Cloud (`docs/ARCHITECTURE.md`))*

- **Diagram Contrast Rule**: Keep all Mermaid diagrams Dark-Mode & Light-Mode safe — never use opaque light `rect rgb(230+, ...)` fills that wash out dark-mode IDE previews.  
  *(**Quy tắc tương phản sơ đồ**: Giữ mọi sơ đồ Mermaid hiển thị rõ trên cả Dark Mode và Light Mode — tuyệt đối không dùng nền sáng chói `rect rgb(230+, ...)` làm mù chữ trên nền tối.)*

```mermaid
flowchart LR
    Client["Client / UI"] --> API["Application / API"]
    API --> DB[("Primary Database")]
```

---

## 1. Runtime & Bounded Context Overview  
*(Tổng Quan Môi Trường Thực Thi & Các Miền Nghiệp Vụ)*

- Document service containers, module ownership, and explicit cross-module contracts (`Ports`) here.  
  *(Mô tả các container dịch vụ, quyền sở hữu phân hệ và các hợp đồng giao tiếp liên phân hệ (`Ports`) tại đây.)*

---

## 2. End-to-End Business Flows & Edge-Case Sequences  
*(Luồng Nghiệp Vụ Đầu-Cuối & Chuỗi Kịch Bản Biên)*

- Map **every critical flow** (auth, state mutation, async webhooks/queues) including **retry/idempotency, race conditions, expired holds, and partial failure recovery** — never stop at a single happy-path diagram.  
  *(Vẽ đầy đủ **mọi luồng trọng yếu** (xác thực, đổi trạng thái, webhook/hàng đợi bất đồng bộ) bao gồm **thử lại/chống trùng, tranh chấp đồng thời, hết hạn giữ chỗ và phục hồi lỗi một phần** — không bao giờ chỉ vẽ một luồng Happy Path.)*

---

## 3. Cloud & Community Production Scars Ledger (`Anti-Out-of-Meta`)  
*(Sổ Tay Sự Cố Thực Chiến Cloud & Cộng Đồng (`Chống Out-of-Meta`))*

| # | Real-World Cloud / Community Failure Mode | Root Cause | Architectural Defense in This Repo |
| :-: | :--- | :--- | :--- |
| **1** | Duplicate request / network retry mutation *(Gửi trùng request khi mạng chập chờn)* | At-least-once client or webhook delivery | `Idempotency-Key` + `inbox_messages` unique constraint |
