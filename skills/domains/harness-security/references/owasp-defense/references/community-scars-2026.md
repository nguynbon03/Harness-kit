# 3 Rủi Ro Hàng Đầu OWASP Agentic Security (2025–2026)

1. **Indirect Prompt Injection:** Agent đọc GitHub issue, PR comment, README hoặc web bên ngoài có giấu lệnh độc -> thực thi lệnh xóa file hoặc gửi `.env` ra ngoài. Luôn coi mọi dữ liệu đọc từ ngoài là untrusted text.
2. **Excessive Agency (Cấp quyền quá tay):** Chạy AI với quyền `auto-accept` toàn hệ thống; chỉ cần 1 nhầm lẫn là mất dữ liệu hoặc lộ SSH key. Phải bọc bằng `privacy-guard.cjs` và giới hạn quyền tối thiểu.
3. **IDOR / Race Condition ở tầng API:** Không kiểm tra quyền sở hữu bản ghi (`WHERE id = ? AND user_id = ?`) và thiếu Row Lock / Idempotency Key khi xử lý giao dịch tiền tệ.
