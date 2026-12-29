# Checklist Phản Biện Đa Góc Nhìn (Chắt lọc từ `garrytan/gstack`)

## 1. Góc nhìn YC Office Hours & CEO (`plan-ceo-review`)
- **Bài toán thật là gì?** Ai đau nhất nếu tính năng này chưa tồn tại? Có cách giải quyết đơn giản hơn mà không cần viết thêm 1,000 dòng code không?
- **Phạm vi hẹp nhất có giá trị (`Wedge`):** Cắt bỏ 50% tính năng phụ trong V1 để ra chạy thật sớm kiểm chứng giả thuyết.
- **Rủi ro kinh doanh / thanh toán / pháp lý:** Có lỗ hổng trừ tiền 2 lần, lộ dữ liệu khách hàng hay vi phạm chính sách nền tảng không?

## 2. Góc nhìn Engineering Manager (`plan-eng-review`)
- **Điểm nghẽn dữ liệu & hiệu năng:** Có truy vấn N+1, thiếu index, hay thao tác I/O chặn luồng chính không?
- **Failure Modes (Khi bên thứ 3 chết):** Nếu API đối tác sập, Proxy hết hạn hoặc Webhook gửi trùng 2 lần, hệ thống tự hồi phục hay mất dữ liệu?
- **Ranh giới module & Khả năng Rollback:** Nếu V1 lỗi, rút lại được trong 1 phút mà không hỏng DB cũ không?
- **Tiêu chí nghiệm thu đo được:** Mỗi bước trong `plan.md` phải gắn với 1 lệnh test/lint cụ thể (`exit = 0`), không chấp nhận câu *"kiểm tra bằng mắt thấy ổn"*.
