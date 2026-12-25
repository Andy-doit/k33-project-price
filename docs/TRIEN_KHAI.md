# Đưa K33 Pricing lên server (bản thử)

> Có CI/CD: cài server và cập nhật bản mới tự động theo `docs/CICD.md`. Tài liệu này giữ cách cài tay và các phần dùng chung (nginx, AI, biến cấu hình, sao lưu, kiểm tra).

Tài liệu này dành cho người cài đặt server. Kết quả cuối cùng: trang báo giá chạy ở `https://<tên-miền>`, mỗi người đăng nhập bằng tài khoản riêng, dữ liệu bắt đầu trống.

## 1. Server cần có

| Cần | Ghi chú |
|---|---|
| VPS Linux (Ubuntu 22.04 trở lên) có quyền SSH | Hosting chỉ chạy PHP thì **không chạy được** app này |
| RAM 4 GB trở lên, ổ trống 10 GB | Đọc file Excel lớn, backend dùng tới khoảng 1,4 GB một lúc; bản build frontend cũng tốn RAM |
| Node.js 24 LTS (đúng bản 24, ghi trong `.nvmrc`), `git`, `nginx`, `pm2` | Cài Node qua `nvm install` trong thư mục repo; `npm i -g pm2` |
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
nano .env                     # đặt K33_REF_SECRET=<chuỗi ngẫu nhiên dài> (cách tạo ghi trong file)
npx prisma generate
npx prisma db push            # tạo database trống data/k33_pricing.db
npm run build
cd ..

# Giao diện
cd frontend
npm ci
npm run build
cd ..

pm2 start ecosystem.config.js
pm2 save && pm2 startup       # tự chạy lại khi server khởi động lại

# Xoay vòng log: mỗi file tối đa 20 MB, giữ 14 file, nén file cũ (không thì log đầy ổ dần)
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 20M
pm2 set pm2-logrotate:retain 14
pm2 set pm2-logrotate:compress true

# Tài khoản Quản trị đầu tiên: mật khẩu gõ trên terminal (không hiện, không lưu vào lịch sử lệnh)
cd backend && node scripts/create-user.js --username=admin --role=ADMIN --name="Quản trị" && cd ..
```

Mật khẩu tối thiểu 10 ký tự. Sau đó Quản trị đăng nhập và tạo tài khoản cho Người nhập giá, Sales và khách hàng ở mục **Người dùng**. Mỗi người tự đổi mật khẩu sau lần đăng nhập đầu.

**Mật khẩu chung cho cả trang (tùy chọn).** Bản chính thức không cần, vì mọi dữ liệu đều phải đăng nhập mới xem được. Nếu muốn khóa thêm trong lúc chạy thử, chép `frontend/.env.example` thành `frontend/.env.production.local`, điền `SITE_PASSWORD`, rồi build lại frontend. Khi đó khách hàng cũng phải biết mật khẩu chung mới vào được cổng khách. Link báo giá gửi khách vẫn mở được mà không cần mật khẩu này.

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

Dòng `X-Forwarded-For` ở trên là bắt buộc: máy chủ dựa vào nó để giới hạn số lần gọi theo từng người (đăng nhập sai, mở link báo giá). Thiếu dòng này thì mọi người bị tính chung một địa chỉ.

Cookie đăng nhập chỉ gửi qua HTTPS. Vì vậy phải bật HTTPS (certbot) **trước khi** đăng nhập. Nếu tạm chạy http, đặt `COOKIE_SECURE=off` trong `backend/.env`, rồi chạy `pm2 restart k33-backend`.

## 4. AI

- **Nhập khóa:** vào trang, mở phần cài đặt AI, dán khóa vào. Khóa được lưu trong `backend/.env` trên server, không đi đâu khác.
- **Không có khóa:** vẫn đọc được Excel và CSV bằng quy tắc, nhưng không đọc được ảnh và PDF.
- **Tắt AI mà vẫn giữ khóa:** bấm nút gạt "AI đọc file" trong phần cài đặt AI. Có hiệu lực ngay, và khởi động lại server vẫn giữ trạng thái đó. Cách khác: sửa `AI_ENABLED=off` (hoặc `on`) trong `backend/.env`, rồi chạy `pm2 restart k33-backend`.
- Khi AI tắt, server không gửi bất kỳ dữ liệu nào ra ngoài.

## 5. Biến cấu hình của máy chủ (`backend/.env`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `K33_REF_SECRET` | trống | Nên đặt. Thiếu thì mỗi lần khởi động lại, Sales đang mở màn so sánh giá phải tải lại trang |
| `AI_ENABLED` | on | `off`: không gửi dữ liệu ra ngoài, dù đã có khóa |
| `COOKIE_SECURE` | on khi production | `off` chỉ khi tạm chạy không có HTTPS |
| `TRUST_PROXY` | loopback | Tin nginx và Next chạy trên cùng máy để lấy IP thật |
| `WRITE_RATE_LIMIT` | 300 | Số thao tác ghi mỗi phút cho mỗi IP |
| `PUBLIC_RATE_LIMIT` | 60 | Số lần mở link báo giá mỗi phút cho mỗi IP |
| `SWAGGER` | off khi production | `on` để mở trang tài liệu API `/api/docs` |
| `CORS_ORIGIN` | localhost:3000 | Chỉ cần đổi khi giao diện chạy ở tên miền khác với API |

Đổi xong thì chạy `pm2 restart k33-backend`.

## 6. Sao lưu

- Database tự sao lưu mỗi lần khởi động và mỗi 6 giờ vào `data/backups/`, giữ 10 bản gần nhất.
- Nên chép thêm `data/backups/` và `storage/` ra ngoài server mỗi tuần. **Không chép trực tiếp file `data/k33_pricing.db` khi máy chủ đang chạy**: dữ liệu mới có thể còn nằm ở file `k33_pricing.db-wal` bên cạnh, chép riêng file `.db` sẽ thiếu. Các bản trong `data/backups/` luôn đầy đủ.
- Dung lượng: mỗi file bảng giá lớn (có bảng vùng xa hàng chục nghìn mã) thêm khoảng 15 MB vào database, và mỗi bản sao lưu là một bản đầy đủ. Kiểm tra ổ trống mỗi tháng.
- Khôi phục: tắt backend (`pm2 stop k33-backend`), chạy `cd backend && npm run db:restore -- <tên file>`, rồi bật lại. Lệnh kiểm tra file sao lưu có hỏng không trước khi thay, từ chối nếu máy chủ còn chạy, và giữ lại bản đang dùng thành `k33_truoc_khi_khoi_phuc_<giờ>.db`.
- **Thử khôi phục một lần ngay sau khi cài** (và sau mỗi lần đổi server), trên bản chép, không đụng database thật:

```bash
mkdir -p /tmp/k33-thu/backups
cp "data/backups/$(ls -t data/backups | grep '^k33_auto_' | head -1)" /tmp/k33-thu/backups/thu.db
cd backend && K33_DATA_DIR=/tmp/k33-thu PORT=3999 npm run db:restore -- thu.db && cd ..
rm -rf /tmp/k33-thu
```

  Phải in ra "Đã khôi phục từ thu.db: … bảng giá, … dòng cước" với số khớp dữ liệu đang có.

## 7. Cập nhật bản mới

```bash
cd k33 && git pull
node -v                       # phải là v24.x (đổi bản: nvm install)
cd backend && npm ci && npx prisma generate && npx prisma db push && npm run build && cd ..
cd frontend && npm ci && npm run build && cd ..
pm2 restart all
```

Giao diện ghi cố định địa chỉ máy chủ API lúc build (mặc định `127.0.0.1:3001`). Đổi cổng backend thì phải đặt `BACKEND_URL` rồi build lại frontend.

Backend chỉ chạy **một** tiến trình (như trong `ecosystem.config.js`). Không bật chế độ cluster của pm2: giới hạn số lần gọi và khóa đăng nhập sai nằm trong bộ nhớ của tiến trình, còn SQLite chỉ hợp với một tiến trình ghi.

`prisma db push` chỉ thêm phần mới vào database. Nếu nó cảnh báo sẽ **mất dữ liệu**, hãy dừng lại và hỏi người phát triển trước khi chạy tiếp.

Trước khi chạy, hãy sao lưu: `pm2 stop k33-backend && cp data/k33_pricing.db data/backups/truoc-cap-nhat.db`. Phải tắt backend trước khi chép (xem mục 6). Bản có đăng nhập thêm các bảng: người dùng, phiên đăng nhập, mức lời, nhật ký thao tác, khách hàng, mẫu phiếu báo giá, link gửi khách, yêu cầu báo giá. Nếu không chạy được `db push`, có thể chạy câu lệnh SQL tương ứng trong `backend/prisma/sql/` theo thứ tự ngày. Cập nhật từ bản chưa có đăng nhập thì sau đó phải tạo tài khoản Quản trị đầu tiên như ở mục 2.

## 8. Kiểm tra sau khi cài

1. Mở `https://<tên-miền>`: trang hiện màn đăng nhập.
2. Đăng nhập sai mật khẩu thì không vào được. Sai liên tục nhiều lần thì bị khóa tạm vài phút.
3. Đăng nhập bằng tài khoản Quản trị, rồi nạp thử một file Excel bảng giá: file phải đọc ra giá.
4. Mở `https://<tên-miền>/api/docs`: phải **không** có trang tài liệu API.
5. Chạy `pm2 status`: cả hai dòng phải ở trạng thái `online`.
