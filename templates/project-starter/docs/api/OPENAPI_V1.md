# API Contract (`docs/api/OPENAPI_V1.md`)  
*(Hợp Đồng Giao Tiếp API (`docs/api/OPENAPI_V1.md`))*

- Define all shared REST/GraphQL endpoints, request/response schemas, and webhook signatures here as the single source of truth across services.  
  *(Định nghĩa toàn bộ các endpoint REST/GraphQL, cấu trúc dữ liệu vào/ra và chữ ký webhook dùng chung tại đây làm nguồn chuẩn duy nhất giữa các dịch vụ.)*

| Domain | Method & Path | Auth | Summary |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /api/v1/health` | Public | Liveness & version check *(Kiểm tra trạng thái sống & phiên bản)* |
