#!/usr/bin/env bash
# Dựng VPS Ubuntu 24.04 cho K33 (chạy MỘT lần, bằng root):
#   scp deploy/server-setup.sh root@<IP>:/root/
#   ssh root@<IP> 'DOMAIN=banggia.example.com bash /root/server-setup.sh'
# Làm gì: cập nhật hệ thống, Node 24, pm2, nginx, certbot, sqlite3, tường lửa, fail2ban,
# tự cập nhật bản vá, swap, user "deploy" (đăng nhập bằng SSH key của root), thư mục /srv/k33,
# file cấu hình backend dùng chung, trang nginx. Chạy lại nhiều lần không hỏng gì.
# KHÔNG tắt đăng nhập mật khẩu ở bước này: thử "ssh deploy@<IP>" được rồi mới chạy deploy/harden-ssh.sh.
set -Eeuo pipefail

DOMAIN="${DOMAIN:?Đặt DOMAIN, ví dụ DOMAIN=banggia.example.com}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
APP_DIR="${APP_DIR:-/srv/k33}"
log() { echo; echo "==> $*"; }

[ "$(id -u)" = 0 ] || { echo "Chạy bằng root" >&2; exit 1; }
. /etc/os-release
[ "${ID:-}" = ubuntu ] || echo "Cảnh báo: script viết cho Ubuntu, máy này là ${PRETTY_NAME:-?}"

log "Cập nhật hệ thống"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q upgrade
apt-get -y -q install ca-certificates curl git rsync sqlite3 nginx certbot python3-certbot-nginx ufw fail2ban unattended-upgrades

log "Tự cài bản vá bảo mật"
dpkg-reconfigure -f noninteractive unattended-upgrades

log "Node.js 24"
if ! node -v 2>/dev/null | grep -q '^v24\.'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get -y -q install nodejs
fi
node -v
npm i -g pm2@latest >/dev/null
pm2 -v

log "Swap (bộ nhớ phụ khi cài thư viện)"
if [ "$(swapon --show | wc -l)" -eq 0 ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "User $DEPLOY_USER"
id "$DEPLOY_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
AUTH="/home/$DEPLOY_USER/.ssh/authorized_keys"
touch "$AUTH"
if [ -f /root/.ssh/authorized_keys ]; then
  while read -r key; do
    [ -n "$key" ] && ! grep -qxF "$key" "$AUTH" && echo "$key" >> "$AUTH"
  done < /root/.ssh/authorized_keys
fi
chown "$DEPLOY_USER:$DEPLOY_USER" "$AUTH" && chmod 600 "$AUTH"
echo "Số SSH key của $DEPLOY_USER: $(grep -c . "$AUTH" || true)"

log "Thư mục $APP_DIR"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR" "$APP_DIR/releases" "$APP_DIR/shared" \
  "$APP_DIR/shared/data" "$APP_DIR/shared/data/backups" "$APP_DIR/shared/storage"
ENV_FILE="$APP_DIR/shared/backend.env"
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<ENV
# Cấu hình backend dùng chung cho mọi bản. Khoá AI nhập trên giao diện (được ghi vào file này).
K33_REF_SECRET=$(openssl rand -hex 32)
CORS_ORIGIN=https://$DOMAIN
# AI_ENABLED=on
ENV
fi
chown "$DEPLOY_USER:$DEPLOY_USER" "$ENV_FILE" && chmod 600 "$ENV_FILE"

log "pm2 tự chạy khi khởi động máy + xoay vòng log"
env PATH="$PATH" pm2 startup systemd -u "$DEPLOY_USER" --hp "/home/$DEPLOY_USER" >/dev/null
sudo -iu "$DEPLOY_USER" bash -c '
  pm2 describe pm2-logrotate >/dev/null 2>&1 || pm2 install pm2-logrotate >/dev/null
  pm2 set pm2-logrotate:max_size 20M >/dev/null
  pm2 set pm2-logrotate:retain 14 >/dev/null
  pm2 set pm2-logrotate:compress true >/dev/null
  pm2 save >/dev/null'

log "nginx cho $DOMAIN"
SITE="/etc/nginx/sites-available/k33"
if [ ! -f "$SITE" ]; then
  cat > "$SITE" <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;

    client_max_body_size 30m;        # file bảng giá tối đa 25 MB
    proxy_read_timeout 600s;         # AI đọc file có thể mất vài phút
    proxy_send_timeout 600s;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
fi
ln -sfn "$SITE" /etc/nginx/sites-enabled/k33
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

log "Tường lửa: chỉ mở SSH, 80, 443"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null
ufw status | head -8

log "fail2ban (khoá IP dò mật khẩu SSH)"
systemctl enable --now fail2ban >/dev/null

cat <<DONE

Xong. Việc tiếp theo:
  1. Trỏ DNS: bản ghi A "$DOMAIN" → IP máy này. Khi đã trỏ xong:
       certbot --nginx -d $DOMAIN --redirect -m <email> --agree-tos -n
  2. Thử đăng nhập bằng user deploy ở một cửa sổ khác:  ssh $DEPLOY_USER@<IP>
     Được rồi mới chạy (từ máy bạn):  ssh -t root@<IP> 'bash /root/harden-ssh.sh'
  3. Thêm public key riêng cho GitHub Actions vào $AUTH (xem docs/CICD.md)
DONE
