# 4 Bài Học Xương Máu PostgreSQL, SQLite FTS5 & Polars (2025–2026)

1. **Mở connection mới mỗi lần query trong PostgreSQL:** Chậm hơn tới 10x so với dùng connection pool (`psycopg_pool` / SQLAlchemy pool).
2. **N+1 Query & Giữ Row Lock quá lâu:** Update từng dòng trong vòng lặp giữ khóa suốt transaction gây deadlock; luôn gộp thành batch/set-based SQL.
3. **Phình DB khi dùng SQLite FTS5 & Lỗi `database is locked`:** Bật `PRAGMA journal_mode=WAL;` và dùng External Content (`content=''` hoặc `content='table'`) để không nhân đôi toàn bộ văn bản.
4. **Lỗi `SchemaError` khi đọc SQLite sang Polars:** SQLite lưu kiểu động còn Polars ép kiểu tĩnh — luôn `CAST(col AS TEXT/INTEGER)` trong SQL và lọc bớt dữ liệu trước khi đưa vào Polars RAM.
