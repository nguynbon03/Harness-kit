# Dual-Mode Onboarding, Multi-Flow Edge Cases & Anti-Out-of-Meta Playbook (2025–2026)

## 1. Hai Chế Độ Nhập Cuộc Bắt Buộc (`Company git clone` vs `Greenfield Build-Up`)

1. **Chế độ A — `git clone` Repo Từ Công Ty / Dự Án Đang Chạy (`Brownfield`):**
   - **Bước 1 (Đọc & Vẽ toàn bộ luồng thật):** Quét cấu trúc module, DB migrations, queue/webhook handlers và vẽ lại đầy đủ các luồng đang chạy.
   - **Bước 2 (Research sự cố thực chiến chống Out-Meta):** Dùng `search_web` / `agent-reach` tra cứu đúng phiên bản framework/pooler/gateway mà repo đang dùng trên GitHub Issues, Reddit, HackerNews, Cloud Post-mortems để phát hiện các bẫy ngầm (ví dụ: `PgBouncer transaction mode` xung đột PDO prepared statements, Octane/FrankenPHP rò biến `static`, hoặc webhook đến trễ sau khi hết TTL giữ kho).
   - **Bước 3 ( Lập bảng Rủi ro & Cải tiến phẫu thuật):** Ghi vào `docs/ARCHITECTURE.md` trước khi sửa code.

2. **Chế độ B — Xây Mới Từ Đầu (`Greenfield Build-Up`):**
   - **Cấm chỉ vẽ 1 luồng Happy Path:** Mọi hệ thống thực tế đều chết ở biên (*Edge Cases*). Bắt buộc phân tích tối thiểu 4 nhóm tình huống cho mỗi tính năng:
     - *Trùng lặp & Mạng chập chờn:* `Idempotency-Key`, `inbox_messages` (`UNIQUE event_id`).
     - *Tranh chấp đồng thời (Concurrency):* Khóa dòng `SELECT ... FOR UPDATE` theo thứ tự ID cố định chống Deadlock.
     - *Lệch pha thời gian (Async Timing Skew):* Thanh toán đến trễ sau khi hết hạn giữ chỗ -> tự thử cấp phát lại kho hoặc chuyển sang `refund_required` (tuyệt đối không để âm kho).
     - *Gian lận đầu vào (Tampering / BOLA):* Đối chiếu chữ ký `HMAC-SHA256`, kiểm tra `paid_amount >= grand_total`, kiểm tra quyền sở hữu tài nguyên.

## 2. Năm Bẫy Spec-Driven & Sơ Đồ Cần Tránh Tuyệt Đối
1. **Bẫy "Khối màu sáng làm mù chữ trên Dark Mode":** Tuyệt đối không dùng `rect rgb(236, 253, 245)` trong `sequenceDiagram` của Mermaid vì trên giao diện tối của VS Code / Antigravity sẽ tạo nền trắng chói đè lên chữ sáng. Hãy dùng `alt / else / Note` thuần và chia nhỏ từng luồng để chữ to, rõ nét.
2. **Bẫy "Rác thư mục gốc & Trùng lặp `.md`":** Thư mục gốc chỉ giữ `README.md`, `AGENTS.md` (`< 100` dòng) và `CLAUDE.md -> AGENTS.md`; tài liệu chuyên sâu đặt đúng chỗ trong `docs/{LAW, ARCHITECTURE, WBS}.md`, `docs/api/` và thư mục từng dịch vụ (`frontend/DESIGN.md`, `backend/Dockerfile`).
3. **Bẫy "Kiến thức đóng băng (Out-of-Meta)":** Công nghệ thay đổi từng quý — luôn tra cứu phản hồi thật của kỹ sư trên Cloud/GitHub ngay tại thời điểm thiết kế và chưng cất bài học mới vào `~/.mykit/memory/`.
