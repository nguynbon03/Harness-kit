# Engineering Constitution & Immutable Laws (`docs/LAW.md`)  
*(Hiến Pháp Kỹ Thuật & Các Luật Bất Biến (`docs/LAW.md`))*

## 1. Architectural & Module Boundaries  
*(Ranh Giới Kiến Trúc & Phân Hệ)*

- Keep domain and business logic free of HTTP, UI, and third-party SDK coupling.  
  *(Giữ logic miền và nghiệp vụ tách biệt hoàn toàn khỏi HTTP, giao diện và SDK bên thứ 3.)*

- Cross-module communication goes through explicit interfaces/contracts rather than reaching directly into foreign database tables.  
  *(Giao tiếp liên phân hệ bắt buộc đi qua các interface/hợp đồng tường minh thay vì truy cập trực tiếp bảng dữ liệu của phân hệ khác.)*

---

## 2. Security, Financial & Concurrency Invariants  
*(Các Bất Biến Bảo Mật, Tài Chính & Đồng Thời)*

- Never hardcode secrets or tokens; load from environment variables only.  
  *(Tuyệt đối không gắn cứng bí mật hay token trong mã nguồn; chỉ nạp từ biến môi trường.)*

- Use parameterized queries, ownership checks (anti-BOLA/IDOR), integer minor units for money, and transactional row locks / idempotency keys for state-mutating operations.  
  *(Sử dụng truy vấn tham số hóa, kiểm tra quyền sở hữu (chống BOLA/IDOR), đơn vị số nguyên nhỏ nhất cho tiền tệ, cùng khóa dòng giao dịch và khóa chống trùng `Idempotency-Key` cho các thao tác làm đổi trạng thái.)*

---

## 3. Repository Hygiene Law  
*(Luật Vệ Sinh Kho Mã Nguồn)*

- Root keeps only `README.md`, `AGENTS.md`, `CLAUDE.md` (symlink), and top-level orchestration (`docker-compose.yml` / `compose.yaml` / `Makefile`).  
  *(Thư mục gốc chỉ giữ `README.md`, `AGENTS.md`, `CLAUDE.md` (symlink) và tệp điều phối cấp cao (`docker-compose.yml` / `compose.yaml` / `Makefile`).)*

- Co-locate Dockerfiles and UI design tokens (`DESIGN.md`) inside their respective service folders (`backend/`, `frontend/`).  
  *(Đặt chung `Dockerfile` và bộ quy chuẩn giao diện (`DESIGN.md`) ngay bên trong thư mục dịch vụ tương ứng (`backend/`, `frontend/`).)*
