# CI/CD: kiểm tra tự động và đưa bản mới lên VPS

> **Đã đổi (25/12/2026):** máy chủ chạy bằng Docker. Deploy tự động giờ là `.github/workflows/deploy.yml` bản Docker, hướng dẫn ở `docs/TRIEN_KHAI_DOCKER.md` mục 5 ("Tự cập nhật khi push lên main"). Phần còn lại của tài liệu này mô tả cách cũ (pm2, `deploy/remote-deploy.sh`), chỉ để tham khảo; workflow của cách cũ đã bỏ, còn trong lịch sử git.

Tài liệu cho người cài server và quản trị repo. Cách cài tay từng bước vẫn ở `docs/TRIEN_KHAI.md`. Tài liệu này thay mục 2 và mục 7 ở đó bằng cách tự động.

## Tổng quan

| Phần | File | Khi nào chạy | Làm gì |
|---|---|---|---|
| CI | `.github/workflows/ci.yml` | Mỗi lần push lên `main` và mỗi PR | Kiểm kiểu, chạy test, build backend và frontend |
| Deploy | `.github/workflows/deploy.yml` | Sau khi CI trên `main` xanh, hoặc bấm tay | Build, gửi lên VPS, chuyển bản, kiểm tra, lỗi thì tự quay lại |
| Cập nhật thư viện | `.github/dependabot.yml` | Mỗi thứ Hai | Mở PR nâng thư viện. CI kiểm tra PR trước khi gộp |
| Dựng server | `deploy/server-setup.sh` | Một lần | Node 24, pm2, nginx, tường lửa, user `deploy`, thư mục `/srv/k33` |
| Khoá SSH | `deploy/harden-ssh.sh` | Một lần, sau khi thử key | Tắt đăng nhập root và đăng nhập bằng mật khẩu |
| Deploy trên VPS | `deploy/remote-deploy.sh` | Workflow Deploy gọi | Sao lưu DB → cập nhật DB → chuyển bản → kiểm tra |
| Quay về bản cũ | `deploy/rollback.sh` | Khi cần | Chuyển về bản trước bằng một lệnh |
| Sao lưu ngoài VPS | `deploy/backup-offsite.sh` | Hằng ngày (cron) | Gửi DB và file gốc ra nơi lưu khác |

GitHub Actions có sẵn trong mọi repo, không cần cài thêm. Repo public thì chạy miễn phí.

**Test cần file thật.** Test cần file bảng giá thật trong `tn/` sẽ tự bỏ qua trên GitHub, vì `tn/` không đưa lên git. Trước khi gộp thay đổi lớn ở phần đọc file, vẫn chạy `npm test` và `npm run reader:check` trên máy có `tn/`.

## Cấu trúc trên VPS

```
/srv/k33/
  current -> releases/20270105-021530-ab12cd3   bản đang chạy (pm2 chạy từ đây)
  releases/                                      5 bản gần nhất, mỗi lần deploy một thư mục
  shared/
    backend.env      cấu hình backend (khoá AI, K33_REF_SECRET). Chỉ user deploy đọc được
    frontend.env     tuỳ chọn (SITE_PASSWORD)
    data/            database + data/backups/
    storage/         file gốc người dùng tải lên
```

Mọi bản dùng chung `shared/`. Nhờ vậy đổi bản hay quay về bản cũ không đụng vào dữ liệu.

## Cài lần đầu

### 1. Dựng server (bằng root, khoảng 10 phút)

Trên máy của bạn:

```bash
ssh root@<IP>                          # đăng nhập lần đầu bằng mật khẩu nhà cung cấp gửi
passwd                                 # đổi ngay mật khẩu root
exit
ssh-copy-id root@<IP>                  # chép SSH key của bạn lên (chưa có key: ssh-keygen -t ed25519)
scp deploy/server-setup.sh deploy/harden-ssh.sh root@<IP>:/root/
ssh root@<IP> 'DOMAIN=<tên-miền> bash /root/server-setup.sh'
```

Trên Windows mà không có `ssh-copy-id`, dán nội dung `%USERPROFILE%\.ssh\id_ed25519.pub` vào `/root/.ssh/authorized_keys` trên server.

### 2. Thử user deploy, rồi khoá SSH

Mở một cửa sổ mới và chạy `ssh deploy@<IP>`. Đăng nhập được thì chạy tiếp:

```bash
ssh -t root@<IP> 'bash /root/harden-ssh.sh'   # hỏi đặt mật khẩu cho deploy (dùng khi gõ sudo)
```

Từ đây chỉ đăng nhập được bằng `ssh deploy@<IP>`. Việc quản trị máy dùng `sudo`.

### 3. Tên miền và HTTPS

1. Thêm bản ghi DNS loại **A**: tên `banggia` (hoặc tên đã chọn) trỏ về IP của VPS.
2. Khi `ping <tên-miền>` đã ra đúng IP, chạy:

```bash
ssh deploy@<IP> 'sudo certbot --nginx -d <tên-miền> --redirect -m <email> --agree-tos -n'
```

### 4. Khoá riêng cho GitHub Actions

Trên máy của bạn (không đặt passphrase):

```bash
ssh-keygen -t ed25519 -f k33_deploy -C github-actions-k33 -N ""
ssh deploy@<IP> 'cat >> ~/.ssh/authorized_keys' < k33_deploy.pub
ssh-keyscan -t ed25519 <IP>                 # dòng in ra dùng cho DEPLOY_KNOWN_HOSTS
```

Nội dung `k33_deploy` (khoá bí mật) chỉ dán vào GitHub Secrets, xong thì **xoá file đó khỏi máy**. Không gửi qua chat hay email.

### 5. Cấu hình GitHub

**Môi trường production.** Vào repo → **Settings → Environments → New environment** → đặt tên `production`.

- **Required reviewers:** chọn chính bạn. Khi đó mỗi lần deploy chờ bạn bấm duyệt. Nên bật ở giai đoạn đầu.
- **Deployment branches:** chọn *Selected branches*, thêm `main`.
- **Environment secrets:**

| Tên | Giá trị |
|---|---|
| `DEPLOY_HOST` | IP của VPS |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | Toàn bộ nội dung file `k33_deploy` |
| `DEPLOY_KNOWN_HOSTS` | Dòng in ra từ `ssh-keyscan` |
| `SITE_PASSWORD` | Tuỳ chọn, mật khẩu chung cả trang. Bản chính thức để trống |

- **Environment variables:**

| Tên | Giá trị |
|---|---|
| `DEPLOY_ENABLED` | `true`. Chưa đặt thì workflow Deploy tự bỏ qua |
| `APP_URL` | `https://<tên-miền>` |
| `DEPLOY_PORT` | Tuỳ chọn, mặc định `22` |

**Bảo vệ nhánh main.** Vào **Settings → Branches → Add branch ruleset**, áp cho `main`:

- Bật *Require status checks to pass*, chọn `Backend` và `Frontend`. Có hai việc này phải chạy CI ít nhất một lần mới hiện ra để chọn.
- Bật *Block force pushes*.
- Bật *Require a pull request before merging* nếu muốn mọi thay đổi đi qua PR.

**Dependabot.** Vào **Settings → Code security**, bật *Dependabot alerts*.

### 6. Deploy lần đầu và tạo tài khoản Quản trị

Vào **Actions → Deploy → Run workflow**. Xong thì tạo tài khoản Quản trị đầu tiên:

```bash
ssh deploy@<IP>
cd /srv/k33/current/backend && node scripts/create-user.js --username=admin --role=ADMIN --name="Quản trị"
```

Sau đó làm các bước kiểm tra ở mục 8 của `docs/TRIEN_KHAI.md`.

### 7. Sao lưu ra ngoài VPS

Chọn nơi lưu. Backblaze B2 rẻ và ổn định; Google Drive cũng được. Rồi cài trên VPS:

```bash
sudo apt-get install -y rclone && rclone config          # tạo remote, ví dụ tên k33backup
crontab -e
# thêm dòng:
15 2 * * * RCLONE_REMOTE=k33backup:k33 bash /srv/k33/current/deploy/backup-offsite.sh >> /srv/k33/shared/backup-offsite.log 2>&1
```

Chạy tay một lần để thử, rồi tải một bản về và khôi phục thử (mục 6 của `docs/TRIEN_KHAI.md`).

## Hằng ngày

- **Đưa bản mới lên:** gộp vào `main`. CI xanh thì Deploy chạy; nếu bật Required reviewers, bấm *Review deployments → Approve*.
- **Xem đang chạy bản nào:** `readlink /srv/k33/current`
- **Xem log:** `pm2 logs k33-backend` hoặc `pm2 logs k33-frontend`
- **Quay về bản trước:** `bash /srv/k33/current/deploy/rollback.sh`. Chỉ đổi code, không đổi DB.

### Khi deploy lỗi

| Thấy | Nghĩa là | Làm |
|---|---|---|
| CI đỏ | Code mới hỏng test hoặc build | Deploy không chạy. Sửa code |
| Dừng ở "Cập nhật cấu trúc DB" | Thay đổi DB sẽ làm mất dữ liệu | Bản cũ vẫn chạy. Hỏi người phát triển, **không** tự thêm `--accept-data-loss` |
| "kiểm tra sức khoẻ thất bại" | Bản mới không lên | Đã tự quay về bản trước. Xem `pm2 logs` |

### Khôi phục DB về trước lần deploy

Mỗi lần deploy, DB được sao lưu thành `shared/data/backups/k33_truoc_deploy_<bản>.db`. App giữ 10 bản gần nhất.

```bash
pm2 stop k33-backend
cd /srv/k33/current/backend && npm run db:restore -- k33_truoc_deploy_<bản>.db
pm2 start k33-backend
```

## Chạy nhiều app trên cùng VPS

Mỗi app dùng thư mục riêng (`/srv/<app>`), cổng riêng, tên pm2 riêng và file nginx riêng. K33 dùng cổng 3000 (giao diện) và 3001 (API), cả hai chỉ nghe trong máy. App sau chọn cổng khác, ví dụ 3100/3101.
