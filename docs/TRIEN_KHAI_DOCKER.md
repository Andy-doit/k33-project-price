# Deploy K33 Pricing bằng Docker

Kết quả: app chạy trên một VPS, mở bằng `http://<IP máy chủ>` khi chưa có tên miền. Có tên miền thì một lệnh chuyển sang `https://<tên-miền>`, chứng chỉ tự lấy và tự gia hạn.

Cách cài không dùng Docker (pm2 + nginx) vẫn ở `docs/TRIEN_KHAI.md`. Trên một máy chỉ dùng **một** trong hai cách.

```
trình duyệt ──80/443──> caddy ──> frontend (Next, 3000) ──> backend (API, 3001) ──> data/ (SQLite), storage/
```

Chỉ Caddy mở cổng ra ngoài. Frontend và backend chỉ nghe trong mạng nội bộ của Docker.

Không cần cài nginx: Caddy làm đúng việc của nginx ở cách cài pm2 (đứng trước app, giới hạn file 30 MB, chờ tối đa 10 phút khi AI đọc file), và tự lấy, tự gia hạn chứng chỉ HTTPS nên không cần certbot.

## 1. Cần có

| Cần | Ghi chú |
|---|---|
| VPS Ubuntu 22.04 hoặc 24.04, đăng nhập SSH bằng root (hoặc user có sudo) | Script tự cài Docker |
| RAM từ 4 GB, ổ trống từ 15 GB (nên từ 30 GB khi dữ liệu lớn dần) | Đọc file Excel lớn cần tới ~1,5 GB RAM. Máy 2 GB chạy được nhưng dễ hết bộ nhớ. Image chiếm ~2–3 GB. Mỗi bản sao lưu bằng cỡ cả DB (xem mục 6, đoạn "Dung lượng ổ đĩa") |
| Cổng 80 và 443 mở ở tường lửa của nhà cung cấp VPS (nếu panel có mục firewall) | Tường lửa trong máy do script lo |
| Không có nginx hoặc apache đang chạy ở cổng 80 | Script kiểm tra và báo |

## 2. Cài lần đầu (khoảng 15 phút)

```bash
ssh root@<IP>
apt-get update && apt-get install -y git
git clone https://github.com/Andy-doit/k33-project-price.git /opt/k33
cd /opt/k33
git checkout main                      # hoặc nhánh cần deploy, vd. release/2026-12-26
sudo bash deploy/docker/k33.sh setup   # build lần đầu mất 5–10 phút
sudo bash deploy/docker/k33.sh admin   # tạo tài khoản Quản trị, gõ mật khẩu (≥ 10 ký tự, không hiện chữ)
```

`setup` làm lần lượt:

1. Cài Docker và Docker Compose từ kho chính thức của Docker (bỏ qua nếu đã có). Vừa cài thì đặt luôn cấu hình Docker: `live-restore` (cập nhật Docker không tắt app) và giới hạn log.
2. Kiểm tra cổng 80/443 còn trống.
3. Tạo swap 2 GB nếu máy chưa có swap (để build không hết bộ nhớ).
4. Bật tường lửa `ufw`: chỉ mở SSH (giữ cả cổng SSH đang dùng), 80, 443. Máy đang có chương trình khác mở cổng công khai thì script báo tên cổng trước (mở lại bằng `ufw allow <cổng>/tcp`). Không muốn script đụng tới tường lửa: `K33_SKIP_UFW=1 sudo -E bash deploy/docker/k33.sh setup`.
5. Bật tự cài bản vá bảo mật của Ubuntu mỗi ngày, và fail2ban: IP gõ sai mật khẩu SSH 6 lần trong 10 phút bị chặn 30 phút.
6. Tạo hai file cấu hình, không lên git, quyền 600:
   - `.env`: địa chỉ trang. `PUBLIC_URL` lấy IP đầu tiên của máy. Sai IP thì sửa tay, rồi chạy `k33.sh restart`.
   - `.env.backend`: mã bí mật `K33_REF_SECRET` sinh ngẫu nhiên. Khoá AI để trống, nhập sau trên giao diện.
7. Tạo `data/` (DB, sao lưu) và `storage/` (file gốc đã nạp), chỉ app và root đọc được.
8. Build image, sao lưu và cập nhật cấu trúc DB, chạy app, chờ tới khi trang trả lời.

Máy có IP công khai khác IP trong máy (NAT): chạy `PUBLIC_IP=<IP công khai> sudo -E bash deploy/docker/k33.sh setup`.

## 3. Kiểm tra sau khi cài (5 phút)

1. `sudo bash deploy/docker/k33.sh status`: backend và frontend báo `healthy`, có ít nhất một bản sao lưu `k33_auto_…` (tạo lúc khởi động).
2. Mở `http://<IP>` trên máy của mình: hiện màn đăng nhập.
3. Đăng nhập sai mật khẩu thì không vào được.
4. Đăng nhập bằng tài khoản Quản trị, nạp thử một file Excel bảng giá: file phải đọc ra giá.
5. Tạo tài khoản cho Người nhập giá và Sales ở mục **Người dùng**.
6. AI (nếu dùng): mở phần cài đặt AI, dán khoá. Khoá được lưu trong `/opt/k33/.env.backend`, không đi đâu khác. Tắt AI bằng nút gạt "AI đọc file"; khi tắt, máy chủ không gửi dữ liệu ra ngoài.

Lúc chưa có HTTPS, cookie đăng nhập chạy ở chế độ http (`COOKIE_SECURE=off`). Mật khẩu đi qua mạng không mã hoá, nên chỉ dùng thử. Có tên miền thì chuyển HTTPS sớm.

## 4. Thêm tên miền sau

1. Ở nơi quản lý tên miền, tạo bản ghi **A**, ví dụ `gia` → IP của VPS.
2. Chờ tên miền trỏ đúng: `getent hosts gia.k33.com.vn` phải ra IP của VPS (thường vài phút, có khi vài giờ).
3. Chạy:

   ```bash
   sudo bash deploy/docker/k33.sh domain gia.k33.com.vn
   ```

   Lệnh kiểm tra DNS, đổi `.env` (`SITE_ADDRESS`, `PUBLIC_URL=https://…`, `COOKIE_SECURE=on`, `IP_SITE=http://<IP>`) rồi chạy lại. Caddy tự lấy chứng chỉ Let's Encrypt (khoảng 1 phút) và tự chuyển http sang https.
4. Mở `https://gia.k33.com.vn`. Cookie đăng nhập đổi theo, nên mọi người đăng nhập lại một lần.

Sau khi chuyển, ai mở `http://<IP>/…` được chuyển sang `https://<tên miền>/…` cùng đường dẫn: link báo giá đã gửi khách lúc còn chạy theo IP (`http://<IP>/q/…`) và dấu trang cũ vẫn mở được. Riêng `https://<IP>` không mở được (chứng chỉ chỉ cấp cho tên miền). Nếu đã đặt secret `UPTIME_URL` thì đổi sang `https://<tên miền>`.

Quay về chạy theo IP: `sudo bash deploy/docker/k33.sh domain off`.

## 5. Cập nhật bản mới

```bash
cd /opt/k33
sudo bash deploy/docker/k33.sh update
```

Lệnh làm lần lượt: `git pull` nhánh đang dùng, giữ image hiện tại làm bản dự phòng, build image mới trong lúc app cũ vẫn chạy, sao lưu DB (`k33_truoc_cap_nhat_…`), cập nhật cấu trúc DB, rồi mới thay app đang chạy bằng bản mới và chờ trang trả lời. App gián đoạn vài giây.

- **Cập nhật DB bị dừng** (log của `migrate` báo thay đổi có thể làm mất dữ liệu): lệnh dừng trước khi thay app, nên bản cũ vẫn chạy bình thường. Không tự thêm `--accept-data-loss`. Hỏi người phát triển.
- **Bản mới lỗi**: `sudo bash deploy/docker/k33.sh rollback` chạy lại image của lần trước, không đổi DB. DB chỉ được thêm phần mới nên bản trước vẫn đọc được. Mã nguồn trên máy vẫn là bản mới, nên sửa xong mới `update` lại. Trong lúc đang chạy bản trước, không chạy `restart` hay `domain`: hai lệnh này cập nhật cấu trúc DB theo image bản trước, có thể bị dừng ở bước đó (app vẫn chạy, nhưng không áp được cấu hình mới).

### Tự cập nhật khi push lên main

Bật một lần thì mỗi commit mới trên `main` tự lên VPS, không cần SSH vào chạy `update`. Workflow `.github/workflows/deploy.yml` chạy sau khi cả CI và Docker của commit đó xanh, rồi SSH vào VPS chạy `k33.sh deploy <commit>`:

- Chỉ lên VPS khi commit vẫn là commit mới nhất của `main`. Push liền nhiều commit thì chỉ commit cuối lên.
- Commit chỉ sửa tài liệu (`docs/`, `overnight/`, `.github/`, file `.md` ở gốc): VPS lấy mã nguồn, không build, app không khởi động lại.
- Commit có code: các bước như `update`. Bản mới không lên sau 3 phút thì tự quay về bản trước, app vẫn chạy bản cũ, GitHub báo đỏ.
- Khoá SSH của GitHub chỉ chạy được đúng lệnh này, không mở được shell. Mất kết nối giữa chừng thì VPS vẫn chạy tiếp tới cuối. Log mỗi lần: `/var/log/k33-deploy-*.log` (giữ 20 lần gần nhất).

Bật (khoảng 10 phút):

1. Trên VPS, lấy bản có lệnh mới rồi tạo khoá:
   ```bash
   cd /opt/k33
   sudo bash deploy/docker/k33.sh update
   sudo bash deploy/docker/k33.sh cicd-key
   ```
   `cicd-key` in ra các giá trị cần dán. Khoá riêng chỉ hiện lần này, máy không giữ lại; không gửi nó cho ai.
2. Trên GitHub: repo → **Settings** → **Environments** → **New environment**, đặt tên `production` (có rồi thì mở ra). Thêm:
   - **Environment secrets:** `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_SSH_KEY`, dán đúng như `cicd-key` in ra.
   - **Environment variables:** `DEPLOY_ENABLED` = `true`. Cổng SSH khác 22 thì thêm `DEPLOY_PORT`. Có tên miền thì thêm `APP_URL` = `https://<tên-miền>`.
3. Thử: tab **Actions** → **Deploy** → **Run workflow** (nhánh `main`). Máy đang chạy đúng commit mới nhất thì log ghi "Máy đang chạy đúng commit …" và bước "Kiểm trang từ ngoài" xanh.

Tắt: đổi `DEPLOY_ENABLED` thành giá trị khác `true`. Thu hồi khoá: xoá dòng có `k33-github-deploy` trong `/root/.ssh/authorized_keys`, hoặc chạy lại `cicd-key` để thay khoá mới.

Mỗi lần deploy có code, app gián đoạn khoảng 20–40 giây và thêm một bản sao lưu `k33_truoc_cap_nhat_…`. Nên gộp code vào `main` lúc ít người dùng, ví dụ buổi đêm.

## 6. Sao lưu và khôi phục

Tất cả bản sao lưu nằm ở `/opt/k33/data/backups/`. Từ 26/12/2026 các bản mới được nén (`….db.gz`, DB 670 MB còn khoảng 74 MB); bản `….db` cũ chưa nén vẫn khôi phục được và tự được thay dần theo số bản giữ:

| Tên file | Khi nào | Giữ |
|---|---|---|
| `k33_auto_…` | Lúc backend khởi động và mỗi 6 giờ (bỏ qua nếu DB không đổi) | 4 bản |
| `k33_truoc_cap_nhat_…` | Trước mỗi lần cập nhật cấu trúc DB (`setup`, `update`, deploy tự động, `restart`, `domain`, sau `restore`) | 2 bản |
| `k33_tay_…` | `sudo bash deploy/docker/k33.sh backup` | 2 bản |
| `k33_truoc_khi_khoi_phuc_…` | Bản đang dùng, giữ lại trước mỗi lần khôi phục | giữ hết |

**Dung lượng ổ đĩa.** Mỗi bản nén cỡ khoảng 1/9 DB. Nạp đủ khoảng 25 file mẫu thì DB cỡ 700 MB; đủ 8 bản như bảng trên thì riêng phần sao lưu khoảng 0,6 GB (trước khi nén: khoảng 5,6 GB). Lúc sao lưu vẫn cần chỗ tạm bằng cỡ DB (chụp DB rồi mới nén). Bản `k33_truoc_khi_khoi_phuc_…` không nén, giữ hết. Bản lâu hơn thì giữ ở ngoài VPS (đoạn "Sao lưu ra ngoài VPS" dưới đây). Xem dòng "Bản sao lưu: … file, …" trong `k33.sh status`. Khi ổ không còn đủ chỗ tạm bằng cỡ DB cộng 1 GB chừa cho DB ghi tiếp, hệ thống không sao lưu nữa: `update`, `restart`, `domain` dừng trước khi thay app (bản đang chạy giữ nguyên) và in câu "Ổ đĩa còn … GB, cần … GB"; sao lưu tự động bỏ qua và ghi lý do vào `k33.sh logs backend`. Cách dọn: chép bản cũ ra ngoài VPS (đoạn dưới), rồi xoá bớt các file `k33_truoc_cap_nhat_…`, `k33_tay_…` cũ trong `data/backups/`.

**Khôi phục:** `sudo bash deploy/docker/k33.sh restore <tên file>` (bản `.db.gz` hay `.db` đều được). Không ghi tên thì lệnh liệt kê các file. Lệnh tạm dừng app, giải nén ra file tạm (cần chỗ trống bằng cỡ DB), kiểm tra file sao lưu có hỏng không, giữ lại bản đang dùng, thay DB, rồi chạy lại. DB 670 MB mất khoảng 30 giây. Lúc chạy lại, bước cập nhật cấu trúc DB cũng chạy, nên khôi phục một bản sao lưu cũ vẫn khớp code hiện tại.

Không chép tay file `data/k33_pricing.db` khi app đang chạy: dữ liệu mới có thể còn ở file `-wal` bên cạnh. Các bản trong `data/backups/` luôn đầy đủ.

**Sao lưu ra ngoài VPS (nên làm trong tuần đầu).** Mất VPS thì mất cả `data/backups/`. Dùng rclone gửi DB và file gốc sang Google Drive, Backblaze B2 hoặc S3 mỗi đêm:

```bash
apt-get install -y rclone && rclone config     # tạo remote, ví dụ tên k33backup
crontab -e
# thêm dòng (2:15 sáng mỗi ngày):
15 2 * * * APP_DIR=/opt/k33 SHARED=/opt/k33 RCLONE_REMOTE=k33backup:k33 bash /opt/k33/deploy/backup-offsite.sh >> /var/log/k33-backup-offsite.log 2>&1
```

**Thử khôi phục một lần** ngay sau khi cài, khi chưa có dữ liệu thật: `k33.sh backup`, rồi `k33.sh restore <file vừa tạo>`. Lệnh phải in ra "Đã khôi phục từ …" với số bảng giá và số dòng cước khớp dữ liệu đang có.

## 7. Lệnh hay dùng

Chạy trong `/opt/k33`, bằng `sudo bash deploy/docker/k33.sh <lệnh>`:

| Lệnh | Làm gì |
|---|---|
| `status` | Trạng thái dịch vụ, ổ đĩa, 5 bản sao lưu gần nhất |
| `logs` / `logs backend` | Xem log (Ctrl+C để thoát). Dịch vụ: `backend`, `frontend`, `caddy`, `migrate` |
| `admin [tên]` | Tạo thêm tài khoản Quản trị (mặc định `admin`) |
| `update` | Lấy bản mới và chạy |
| `deploy <sha>` | Cập nhật tới đúng một commit của `main` (GitHub Actions gọi; chạy tay cũng được) |
| `cicd-key` | Tạo khoá SSH cho deploy tự động, in ra giá trị cần dán vào GitHub (mục 5) |
| `ssh-key-only` / `ssh-key-only off` | Chỉ cho SSH bằng khoá (tắt mật khẩu) / mở lại mật khẩu (mục 9) |
| `rollback` | Quay về image của lần cập nhật trước |
| `restart` | Áp lại cấu hình sau khi sửa `.env` hoặc `.env.backend` |
| `backup` | Sao lưu DB ngay |
| `restore <file>` | Khôi phục DB |
| `domain <tên-miền>` / `domain off` | Bật HTTPS theo tên miền / quay về http theo IP |

## 8. Khi gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| `setup` báo cổng 80/443 đang bị dùng | Máy có sẵn nginx hoặc apache: `systemctl disable --now nginx` (hoặc `apache2`), rồi chạy lại `setup` |
| `status` báo healthy, nhưng máy ngoài không mở được trang | Tường lửa ở panel của nhà cung cấp VPS chưa mở cổng 80/443 |
| Đăng nhập xong vẫn quay về màn đăng nhập | Đang chạy http mà `.env` có `COOKIE_SECURE=on`. Chạy `domain off`, hoặc sửa thành `off` rồi `restart` |
| Build bị dừng giữa chừng, log có "Killed" | Hết RAM. Kiểm tra swap (`swapon --show`), tắt bớt chương trình khác, chạy lại |
| Nạp file lớn thì backend khởi động lại | Vượt `BACKEND_MEM_LIMIT` (mặc định 2560m) trong `.env`. Máy dư RAM thì tăng lên, rồi `restart` |
| `migrate` dừng khi `update` | Xem mục 5. Không tự thêm `--accept-data-loss` |
| Gõ sai mật khẩu SSH nhiều lần, giờ không SSH vào được | fail2ban đang chặn IP của mình 30 phút. Chờ, hoặc vào bằng console trên panel của nhà cung cấp rồi chạy `fail2ban-client unban <IP của mình>` |
| Lỗi `.env.backend đang là thư mục` | Docker tự tạo thư mục khi thiếu file. `rm -r .env.backend`, rồi chạy lại `setup` |

## 9. Bảo mật

Đã có sẵn sau `setup`:

- Chỉ mở SSH, 80, 443 (ufw). Docker chỉ khai báo cổng của Caddy, nên frontend và backend không lộ ra ngoài dù Docker không đi qua ufw.
- fail2ban chặn dò mật khẩu SSH. Ubuntu tự cài bản vá bảo mật mỗi ngày.
- Container chạy bằng user thường (backend, frontend), bỏ hết quyền đặc biệt của Linux, không được tự nâng quyền. Caddy chỉ giữ quyền mở cổng 80/443.
- `.env`, `.env.backend` quyền 600; `data/`, `storage/` quyền 750. Image không chứa khoá hay dữ liệu.
- HTTPS tự động khi có tên miền, kèm HSTS. Caddy bỏ header `Server`, app bỏ `X-Powered-By`. Trang có header chống nhúng (`X-Frame-Options`, `frame-ancestors`), `nosniff`, `Referrer-Policy`.
- Trong app: mọi dữ liệu phải đăng nhập (mặc định từ chối), cookie HttpOnly + SameSite (Secure khi có HTTPS), chặn thao tác ghi từ trang khác, khoá tạm khi đăng nhập sai nhiều lần, giới hạn số lần ghi và số lần mở link báo giá mỗi phút theo IP thật.
- Không gửi gì ra ngoài khi AI tắt (Prisma, Next tắt số liệu dùng thử).

Nên làm thêm trong tuần đầu:

1. **Đăng nhập SSH bằng khoá, tắt đăng nhập bằng mật khẩu.** Trên máy Windows, mở PowerShell:
   - `ssh-keygen -t ed25519` (Enter hết; đã có khoá thì bỏ qua).
   - `type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@<IP> "mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys"` (gõ mật khẩu root lần cuối).
   - Mở cửa sổ PowerShell mới, `ssh root@<IP>` phải vào được mà không bị hỏi mật khẩu.
   - Trên VPS: `sudo bash deploy/docker/k33.sh ssh-key-only`, gõ `co` khi được hỏi. Lệnh tự dừng nếu máy chưa có khoá của bạn (khoá GitHub không tính), nên không tự khoá mình ngoài. Mở lại mật khẩu: `ssh-key-only off` (vào bằng console trên trang quản lý VPS nếu không SSH được).
2. **Có tên miền thì chuyển HTTPS** (mục 4). Khi còn chạy http, mật khẩu đi qua mạng không mã hoá. Trong lúc chờ, có thể khoá thêm cả trang bằng một mật khẩu chung: đặt `SITE_PASSWORD=<mật khẩu>` trong `.env`, chạy `k33.sh restart`. Trình duyệt hỏi tên và mật khẩu (tên gõ gì cũng được), rồi mới tới màn đăng nhập. Link báo giá gửi khách (`/q/…`) vẫn mở được không cần mật khẩu chung. Bỏ khoá: để trống rồi `restart`.
3. **Sao lưu ra ngoài VPS** (mục 6).
4. **Báo khi trang ngừng chạy.** Workflow `Uptime` trên GitHub kiểm `/api/v1/health/readiness` 15 phút một lần; 3 lần liền không trả lời thì lượt chạy đỏ và GitHub gửi mail. Bật: GitHub → Settings → Secrets and variables → Actions → New repository secret `UPTIME_URL` = địa chỉ trang (vd `http://<IP>`, có tên miền thì `https://<tên miền>`). Lịch chạy chỉ có hiệu lực trên nhánh main. Thử ngay: Actions → Uptime → Run workflow. Repo công khai nên log chỉ in mã HTTP, không in địa chỉ.

## 10. Ghi chú kỹ thuật

- Cấu hình: `.env` (cho docker compose) và `.env.backend` (gắn vào backend tại `/app/backend/.env`). Cả hai nằm trong `.gitignore`. Mẫu: `deploy/docker/compose.env.example` và `backend/.env.example`.
- Dữ liệu: `data/` và `storage/` gắn từ máy chủ vào container, thuộc user uid 1000 (user `node` trong image). Đổi nơi để bằng `K33_DATA_PATH`, `K33_STORAGE_PATH` trong `.env`.
- Image: `k33-backend:local` và `k33-frontend:local`. Bản dự phòng cho `rollback` có tag `:prev`. Caddy dùng image chính thức `caddy:2.11.9-alpine`. Image gốc (Node, Caddy) đã ghim đúng bản; Dependabot mở PR hằng tuần khi có bản vá. Chứng chỉ lưu trong volume `k33_caddy_data`.
- Backend chỉ chạy **một** tiến trình. Không tăng số bản (scale): giới hạn số lần gọi và khoá đăng nhập sai nằm trong bộ nhớ của tiến trình, còn SQLite chỉ hợp với một tiến trình ghi.
- Backend tin máy trung gian trong mạng Docker (`TRUST_PROXY=loopback,uniquelocal`), nên giới hạn đăng nhập sai tính theo IP thật của từng người. Caddy không nhận `X-Forwarded-For` do trình duyệt gửi lên, nên người dùng không giả được IP.
- Docker tự mở cổng đã khai báo mà không qua `ufw`. Vì vậy chỉ Caddy khai báo cổng (80, 443).
- Log của mỗi dịch vụ tối đa 5 file × 20 MB.
- Workflow Deploy trên GitHub (`.github/workflows/deploy.yml`) là bản cho Docker: chạy `k33.sh deploy` qua SSH (mục 5). Chưa đặt `DEPLOY_ENABLED=true` thì tự bỏ qua. Workflow của cách cài pm2 cũ đã bỏ.
- Prisma và Next.js không gửi số liệu dùng thử ra ngoài (`CHECKPOINT_DISABLE`, `NEXT_TELEMETRY_DISABLED`).
