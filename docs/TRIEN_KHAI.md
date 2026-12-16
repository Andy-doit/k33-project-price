# Đưa K33 Pricing lên server (bản thử)

Tài liệu này dành cho người cài đặt server. Kết quả cuối cùng: trang báo giá chạy ở `https://<tên-miền>`, có một mật khẩu chung, dữ liệu bắt đầu trống.

## 1. Server cần có

| Cần | Ghi chú |
|---|---|
| VPS Linux (Ubuntu 22.04 trở lên) có quyền SSH | Hosting chỉ chạy PHP thì **không chạy được** app này |
| RAM 2 GB trở lên, ổ trống 10 GB | Bản build của frontend tốn RAM |
| Node.js 20 trở lên, `git`, `nginx`, `pm2` | `npm i -g pm2` |
| Một tên miền con trỏ về IP của server | Ví dụ `gia.k33.com.vn` |

Hosting cPanel có mục "Setup Node.js App" vẫn có thể chạy được, nhưng phải cài theo cách riêng của cPanel. Khi đó hãy báo lại để có hướng dẫn riêng.

## 2. Cài lần đầu

```bash
git clone <địa chỉ repo> k33 && cd k33
mkdir -p data storage

# Máy chủ (API)
cd backend
npm ci
cp .env.example .env          # để trống khóa AI; nhập khóa trên giao diện sau
npx prisma generate
npx prisma db push            # tạo database trống data/k33_pricing.db
npm run build
cd ..

# Giao diện
cd frontend
npm ci
cp .env.example .env.production.local
nano .env.production.local    # điền SITE_PASSWORD=<mật khẩu chung>
npm run build
cd ..

pm2 start ecosystem.config.js
pm2 save && pm2 startup       # tự chạy lại khi server khởi động lại
```

**Mật khẩu chung bắt buộc phải có.** Nếu thiếu, trang sẽ báo khóa (lỗi 503) thay vì mở trống, vì app chứa giá mua thật. Khi trình duyệt hỏi, tên đăng nhập gõ gì cũng được, chỉ cần mật khẩu đúng.

## 3. nginx và HTTPS

Tạo file `/etc/nginx/sites-available/k33`:

```nginx
server {
    server_name gia.k33.com.vn;

    client_max_body_size 30m;        # file bảng giá tối đa 25 MB
    proxy_read_timeout 600s;         # AI đọc file có thể mất vài phút

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
ln -s /etc/nginx/sites-available/k33 /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d gia.k33.com.vn   # bật HTTPS miễn phí
```

Chỉ mở cổng 80 và 443 ra ngoài. Cổng 3000 và 3001 chỉ nghe trong máy (127.0.0.1), **không mở** trên tường lửa.

## 4. AI

- **Nhập khóa:** vào trang, mở phần cài đặt AI, dán khóa vào. Khóa được lưu trong `backend/.env` trên server, không đi đâu khác.
- **Không có khóa:** vẫn đọc được Excel và CSV bằng quy tắc, nhưng không đọc được ảnh và PDF.
- **Tắt AI mà vẫn giữ khóa:** bấm nút gạt "AI đọc file" trong phần cài đặt AI. Có hiệu lực ngay, và khởi động lại server vẫn giữ trạng thái đó. Cách khác: sửa `AI_ENABLED=off` (hoặc `on`) trong `backend/.env`, rồi chạy `pm2 restart k33-backend`.
- Khi AI tắt, server không gửi bất kỳ dữ liệu nào ra ngoài.

## 5. Sao lưu

- Database tự sao lưu mỗi lần khởi động và mỗi 6 giờ vào `data/backups/`, giữ 10 bản gần nhất.
- Nên chép thêm `data/` và `storage/` ra ngoài server mỗi tuần.
- Khôi phục: tắt backend (`pm2 stop k33-backend`), chạy `cd backend && npm run db:restore -- <tên file>`, rồi bật lại.

## 6. Cập nhật bản mới

```bash
cd k33 && git pull
cd backend && npm ci && npx prisma generate && npx prisma db push && npm run build && cd ..
cd frontend && npm ci && npm run build && cd ..
pm2 restart all
```

`prisma db push` chỉ thêm phần mới vào database. Nếu nó cảnh báo sẽ **mất dữ liệu**, hãy dừng lại và hỏi người phát triển trước khi chạy tiếp.

## 7. Kiểm tra sau khi cài

1. Mở `https://<tên-miền>`: trình duyệt phải hỏi mật khẩu.
2. Gõ sai mật khẩu thì không vào được.
3. Gõ đúng mật khẩu thì vào được trang. Nạp thử một file Excel bảng giá, file phải đọc ra giá.
4. Chạy `pm2 status`: cả hai dòng phải ở trạng thái `online`.
