# Work Breakdown Structure, Scope & Verification Gates (`docs/WBS.md`)  
*(Cấu Trúc Phân Rã Công Việc, Phạm Vi & Cổng Kiểm Chứng (`docs/WBS.md`))*

## 1. Scope Boundary & Decision Map  
*(Ranh Giới Phạm Vi & Bản Đồ Quyết Định)*

- **Decisions So Far**: Initial repo bootstrap locked (`docs/{LAW,ARCHITECTURE,WBS}.md`).  
  *(**Quyết định đã chốt**: Đã khóa khung khởi tạo kho mã nguồn (`docs/{LAW,ARCHITECTURE,WBS}.md`).)*

- **Not Yet Specified**: Deferred fog areas expand into tickets only after upstream decisions resolve.  
  *(**Chưa đặc tả**: Các vùng sương mù chưa rõ sẽ chỉ tách thành thẻ việc sau khi chốt xong quyết định nền tảng.)*

- **Out of Scope (Non-Goals)**: Unrequested speculative microservices or third-party integrations (never graduates).  
  *(**Ngoài phạm vi (`Out-of-Scope`)**: Các microservice suy đoán hoặc tích hợp bên thứ 3 không được yêu cầu.)*

---

## 2. Phased Work Breakdown (`Master WBS`)  
*(Bảng Phân Rã Công Việc Theo Giai Đoạn (`Master WBS`))*

| ID | Deliverable | Target Directory | Owner Role | Status |
| :--- | :--- | :--- | :--- | :---: |
| **WBS-01** | Bootstrap clean repo topology & environment template *(Khởi tạo khung thư mục sạch & mẫu biến môi trường)* | `docs/`, root | `planner` | `[x]` |
| **WBS-02** | Core domain & API implementation *(Triển khai miền nghiệp vụ lõi & API)* | `backend/` or `src/` | `backend-architect` | `[ ]` |
| **WBS-03** | Client UI & end-to-end verification *(Giao diện người dùng & kiểm chứng đầu-cuối)* | `frontend/` or `tests/` | `frontend-developer` | `[ ]` |

---

## 3. Acceptance Criteria (`Done Means`)  
*(Tiêu Chí Nghiệm Thu (`Done Means`))*

- [ ] All in-scope endpoints/views match `docs/api/OPENAPI_V1.md` and `docs/LAW.md`.  
  *(Toàn bộ các endpoint và màn hình trong phạm vi đều khớp với `docs/api/OPENAPI_V1.md` và `docs/LAW.md`.)*

- [ ] Automated unit/integration tests and MyKit quality gates exit `0` after the final edit.  
  *(Các bài kiểm thử tự động và cổng chất lượng MyKit đều chạy đạt `exit 0` sau lần chỉnh sửa cuối cùng.)*

---

## 4. Verification Commands (`Must Exit 0`)  
*(Lệnh Kiểm Chứng (`Must Exit 0`))*

- `node "$HOME/.mykit/skills/spec-discovery/scripts/spec-gate.mjs" . --strict`  
  *(Chạy cổng kiểm tra đặc tả `spec-gate.mjs` ở chế độ nghiêm ngặt `--strict`.)*
