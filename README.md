# K33 Pricing — MVP v1

Nạp file bảng giá của nhà cung cấp vận chuyển quốc tế → hệ thống đọc ra giá và phụ phí → người kiểm duyệt → đưa vào dùng → tính báo giá cho khách.

| Đọc gì | Ở đâu |
|---|---|
| Luồng nghiệp vụ, quy tắc, chỗ nào trong code | [docs/SYSTEM_OVERVIEW.md](docs/SYSTEM_OVERVIEW.md) (đọc trước) |
| Sơ đồ kiến trúc, trình tự, dữ liệu | [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) |

## Chạy trên máy mới

Cần Node.js 20 trở lên.

```bash
# Backend (http://127.0.0.1:3001, tài liệu API: /api/docs)
cd backend
npm ci
cp .env.example .env        # điền khoá AI nếu có
npm run prisma:generate
npm run db:push             # tạo data/k33_pricing.db rỗng (Windows: tắt backend trước, nếu không sẽ lỗi khoá file query_engine)
npm run build
npm run start:prod

# Frontend (http://127.0.0.1:3000), mở terminal khác
cd frontend
npm ci
npm run dev
```

Không có khoá AI vẫn chạy được với file Excel và CSV. PDF và ảnh bắt buộc có AI.

## File mẫu

Bảng giá của nhà cung cấp là dữ liệu mật nên **không nằm trong git**. Xin chủ dự án 4 file mẫu và đặt vào thư mục `tn/` ở gốc dự án. Nhiều test backend đọc các file này.

## Test

```bash
cd backend && npm test      # cần tn/
cd frontend && npm test     # không cần file mẫu
```

## Sao lưu và kiểm giá

Chạy trong `backend`:

```bash
npm run demo                   # chạy thử trên dữ liệu riêng data/demo, không gọi AI (cần build trước)
npm run db:restore -- <file>   # tắt máy chủ trước; không kèm tên thì liệt kê bản sao lưu
npm run samples:make           # tạo data/bao-gia-mau/mau.csv để đánh dấu ca đúng
npm run samples:check          # tính lại các ca đã đánh dấu
```


## Không đưa lên git

`.env` (khoá AI), `data/` (DB và bản sao lưu), `storage/` (file gốc đã nạp), `tn/`, mọi file Excel.

## Cảnh báo trước khi triển khai

Chưa có đăng nhập và phân quyền. Backend mặc định chỉ nhận kết nối từ chính máy đó. **Không mở ra mạng** trước khi có đăng nhập.
