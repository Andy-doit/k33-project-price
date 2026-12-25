#!/usr/bin/env bash
# Vận hành K33 Pricing bản Docker trên VPS Ubuntu. Chạy bằng root: sudo bash deploy/docker/k33.sh <lệnh>
#
#   setup              Cài lần đầu: Docker, tường lửa, swap, file cấu hình, build và chạy
#   admin [tên]        Tạo tài khoản Quản trị (mặc định tên đăng nhập: admin), mật khẩu gõ trên terminal
#   status             Trạng thái các dịch vụ, ổ đĩa, bản sao lưu gần nhất
#   logs [dịch vụ]     Xem log (backend | frontend | caddy | migrate)
#   update             Lấy bản mới từ git, build, sao lưu DB, cập nhật DB, chạy lại
#   rollback           Quay về image của lần cập nhật trước (không đổi DB)
#   restart            Áp lại cấu hình trong .env / .env.backend
#   backup             Sao lưu DB ngay (data/backups/k33_tay_*.db)
#   restore <file>     Khôi phục DB từ một file trong data/backups (tạm dừng app vài giây)
#   domain <tên-miền>  Chuyển sang tên miền + HTTPS (tên miền phải trỏ về IP máy này trước)
#   domain off         Quay về chạy http theo IP
#
# Hướng dẫn đầy đủ: docs/TRIEN_KHAI_DOCKER.md
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
CMD="${1:-help}"
shift || true
APP_UID=1000 # người dùng "node" trong image
DOCKER_FRESH=0

# Giờ VN (UTC+7, không đổi theo mùa): VPS thường chạy giờ UTC, không cần gói tzdata
log() { printf '\n[k33 %s] %s\n' "$(date -u -d '+7 hours' '+%H:%M:%S')" "$*"; }
warn() { printf '[k33] CHÚ Ý: %s\n' "$*" >&2; }
die() { printf '\n[k33] LỖI: %s\n' "$*" >&2; exit 1; }
need_root() { [ "$(id -u)" -eq 0 ] || die "cần quyền root: sudo bash deploy/docker/k33.sh $CMD"; }
dc() { docker compose "$@"; }

env_get() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
env_set() {
  if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >>.env; fi
}
data_dir() { local d; d="$(env_get K33_DATA_PATH)"; echo "${d:-./data}"; }
storage_dir() { local d; d="$(env_get K33_STORAGE_PATH)"; echo "${d:-./storage}"; }

check_config() {
  [ -f .env ] || die "chưa có file .env (chạy setup trước)"
  [ -d .env.backend ] && die ".env.backend đang là thư mục (Docker tạo khi thiếu file). Xoá nó: rm -r .env.backend, rồi chạy lại setup"
  [ -f .env.backend ] || die "chưa có file .env.backend (chạy setup trước)"
}

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    log "Docker đã có: $(docker --version)"
    return
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  [ "${ID:-}" = ubuntu ] || die "chỉ tự cài Docker trên Ubuntu (máy này: ${ID:-?}). Cài Docker + compose plugin tay rồi chạy lại."
  log "Cài Docker từ kho chính thức của Docker"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
  DOCKER_FRESH=1
  log "Đã cài: $(docker --version)"
}

setup_docker_daemon() {
  # live-restore: cập nhật hoặc khởi động lại Docker không tắt app. Log mặc định có giới hạn.
  # Chỉ làm khi script vừa cài Docker: máy đã có Docker (có thể đang chạy app khác) thì không khởi động lại Docker.
  if [ "$DOCKER_FRESH" = 1 ] && [ ! -f /etc/docker/daemon.json ]; then
    mkdir -p /etc/docker
    cat >/etc/docker/daemon.json <<'JSON'
{
  "live-restore": true,
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" }
}
JSON
    systemctl restart docker
    log "Cấu hình Docker: live-restore, giới hạn log"
  fi
}

setup_security_updates() {
  # Tự cài bản vá bảo mật của Ubuntu mỗi ngày (chỉ kho security; Docker không tự nâng bản)
  apt-get install -y -qq unattended-upgrades >/dev/null
  cat >/etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
  log "Bật tự cài bản vá bảo mật của Ubuntu"
}

setup_fail2ban() {
  # Chặn IP dò mật khẩu SSH: sai 6 lần trong 10 phút thì khoá 30 phút
  apt-get install -y -qq fail2ban python3-systemd >/dev/null
  cat >/etc/fail2ban/jail.d/k33-sshd.local <<'CONF'
[sshd]
enabled = true
backend = systemd
maxretry = 6
findtime = 10m
bantime = 30m
CONF
  systemctl enable fail2ban >/dev/null 2>&1 || true
  if systemctl restart fail2ban; then
    log "fail2ban: chặn IP dò mật khẩu SSH (sai 6 lần / 10 phút → khoá 30 phút)"
  else
    warn "fail2ban chưa chạy được (xem: systemctl status fail2ban); app vẫn cài tiếp"
  fi
}

check_ports() {
  local busy
  busy="$(ss -ltnpH 2>/dev/null | awk '$4 ~ /:(80|443)$/' | grep -v docker-proxy || true)"
  if [ -n "$busy" ]; then
    printf '%s\n' "$busy" >&2
    die "cổng 80/443 đang bị chương trình khác dùng (thường là nginx hoặc apache). Tắt nó: systemctl disable --now nginx (hoặc apache2), rồi chạy lại."
  fi
}

setup_swap() {
  local mem_kb
  mem_kb="$(awk '/MemTotal/ {print $2}' /proc/meminfo)"
  if [ "$mem_kb" -lt 3500000 ]; then
    warn "RAM chỉ khoảng $((mem_kb / 1024)) MB. Nên dùng VPS từ 4 GB: đọc file Excel lớn cần tới ~1,5 GB."
  fi
  if [ -z "$(swapon --show --noheadings 2>/dev/null)" ] && [ "$mem_kb" -lt 6000000 ]; then
    log "Tạo swap 2 GB (đỡ hết bộ nhớ lúc build)"
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
}

setup_firewall() {
  if [ "${K33_SKIP_UFW:-}" = 1 ]; then
    warn "bỏ qua tường lửa (K33_SKIP_UFW=1). Nhớ chỉ mở SSH, 80, 443 ở tường lửa của nhà cung cấp VPS."
    return
  fi
  command -v ufw >/dev/null 2>&1 || apt-get install -y -qq ufw
  local p others
  # Máy đang có chương trình khác nghe ở cổng công khai: bật ufw sẽ chặn chúng, báo trước
  others="$(ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Ev '^(127\.|\[::1\]|\[?::ffff:127\.)' |
    awk -F: '{print $NF}' | grep -Evx '22|80|443' | sort -un | tr '\n' ' ' || true)"
  if [ -n "$others" ] && ! ufw status 2>/dev/null | grep -q "Status: active"; then
    warn "máy đang có chương trình nghe ở cổng: $others. Bật tường lửa sẽ chặn các cổng này từ ngoài."
    warn "Cần giữ cổng nào thì sau đó chạy: ufw allow <cổng>/tcp. Không muốn bật tường lửa: K33_SKIP_UFW=1 sudo -E bash deploy/docker/k33.sh setup"
  fi
  # Giữ mọi cổng SSH đang mở, để không tự khoá mình ngoài máy
  # (Ubuntu 24.04 mở SSH qua systemd nên đọc thêm cổng trong cấu hình sshd)
  for p in 22 $(ss -ltnpH 2>/dev/null | awk '/sshd/ {n = split($4, a, ":"); print a[n]}') \
    $(sshd -T 2>/dev/null | awk '$1 == "port" {print $2}'); do
    ufw allow "$p/tcp" >/dev/null
  done
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null
  log "Tường lửa: chỉ mở SSH, 80, 443"
  ufw status | sed -n '1,20p'
}

setup_config() {
  if [ ! -f .env ]; then
    cp deploy/docker/compose.env.example .env
    local ip
    ip="${PUBLIC_IP:-$(hostname -I | awk '{print $1}')}"
    env_set PUBLIC_URL "http://$ip"
    log "Đã tạo .env (địa chỉ trang: http://$ip). Sai IP thì sửa PUBLIC_URL trong .env"
  else
    log "Giữ nguyên .env đang có"
  fi
  [ -d .env.backend ] && die ".env.backend đang là thư mục (Docker tạo khi thiếu file). Xoá nó: rm -r .env.backend, rồi chạy lại"
  if [ ! -f .env.backend ]; then
    cp backend/.env.example .env.backend
    local secret
    secret="$(openssl rand -hex 32)"
    sed -i "s|^# *K33_REF_SECRET=.*|K33_REF_SECRET=$secret|" .env.backend
    grep -q '^K33_REF_SECRET=' .env.backend || printf 'K33_REF_SECRET=%s\n' "$secret" >>.env.backend
    log "Đã tạo .env.backend (mã bí mật ngẫu nhiên; khoá AI nhập sau trên giao diện)"
  else
    log "Giữ nguyên .env.backend đang có"
  fi
  chmod 600 .env .env.backend
  chown "$APP_UID:$APP_UID" .env.backend

  local d s
  d="$(data_dir)"
  s="$(storage_dir)"
  mkdir -p "$d/backups" "$s"
  chown -R "$APP_UID:$APP_UID" "$d" "$s"
  # DB, sao lưu và file gốc chỉ app (và root) đọc được
  chmod 750 "$d" "$d/backups" "$s"
}

site_host() {
  local a
  a="$(env_get SITE_ADDRESS)"
  case "$a" in "" | :*) echo "" ;; *) echo "$a" ;; esac
}

wait_healthy() {
  log "Chờ các dịch vụ sẵn sàng"
  local host code i
  host="$(site_host)"
  for i in $(seq 1 90); do
    if [ "$(svc_health backend)" = healthy ] && [ "$(svc_health frontend)" = healthy ]; then
      if [ -n "$host" ]; then
        code="$(curl -sk -o /dev/null -w '%{http_code}' --resolve "$host:443:127.0.0.1" "https://$host/" || true)"
      else
        code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/ || true)"
      fi
      if [ "${code:-0}" -ge 200 ] && [ "${code:-0}" -lt 500 ]; then
        log "Sẵn sàng (trang trả về $code)"
        return 0
      fi
    fi
    sleep 2
  done
  dc ps
  return 1
}

svc_health() {
  local id
  id="$(dc ps -q "$1" 2>/dev/null || true)"
  [ -n "$id" ] || { echo missing; return; }
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo missing
}

# Sao lưu DB và cập nhật cấu trúc DB trước, khi app đang chạy vẫn là bản cũ.
# Chạy riêng vì nếu để docker compose up làm, nó tắt backend cũ trước rồi mới biết bước này hỏng.
run_migrate() {
  log "Sao lưu DB, cập nhật cấu trúc DB"
  if ! dc run --rm -T migrate; then
    die "bước cập nhật DB (migrate) dừng; app đang chạy giữ nguyên bản cũ. Nếu log ở trên báo có thể mất dữ liệu: không tự thêm --accept-data-loss, hỏi người phát triển"
  fi
}

start_all() {
  run_migrate
  # migrate vừa chạy ở trên: --no-deps để compose không chạy lại (thêm một bản sao lưu cả DB, chờ thêm)
  if ! dc up -d --no-deps "$@" backend frontend caddy; then
    dc ps -a
    die "không khởi động được. Xem lỗi ở trên và: sudo bash deploy/docker/k33.sh logs"
  fi
}

tag_previous() {
  local img
  for img in k33-backend k33-frontend; do
    if docker image inspect "$img:local" >/dev/null 2>&1; then docker tag "$img:local" "$img:prev"; fi
  done
}

show_url() {
  local host
  host="$(site_host)"
  if [ -n "$host" ]; then echo "  Mở: https://$host"; else echo "  Mở: $(env_get PUBLIC_URL)"; fi
}

case "$CMD" in
setup)
  need_root
  install_docker
  setup_docker_daemon
  apt-get install -y -qq sqlite3 openssl >/dev/null 2>&1 || true
  check_ports
  setup_swap
  setup_firewall
  setup_security_updates
  setup_fail2ban
  setup_config
  log "Build image (lần đầu khoảng 5–10 phút)"
  dc build
  start_all
  wait_healthy || die "dịch vụ chưa sẵn sàng sau 3 phút. Xem: sudo bash deploy/docker/k33.sh logs"
  log "Xong."
  show_url
  echo "  Tiếp theo: sudo bash deploy/docker/k33.sh admin   (tạo tài khoản Quản trị)"
  ;;

admin)
  need_root
  check_config
  user="${1:-admin}"
  echo "Tạo tài khoản Quản trị \"$user\". Mật khẩu tối thiểu 10 ký tự, gõ không hiện chữ."
  dc exec backend node scripts/create-user.js --username="$user" --role=ADMIN --name="Quản trị"
  ;;

status)
  check_config
  dc ps
  echo
  for s in backend frontend; do echo "  $s: $(svc_health "$s")"; done
  echo
  df -h / | sed -n '1,2p'
  echo
  echo "Bản sao lưu: $(ls -1 "$(data_dir)/backups" 2>/dev/null | wc -l) file, $(du -sh "$(data_dir)/backups" 2>/dev/null | cut -f1) (mỗi bản bằng cỡ cả DB)"
  echo "Bản sao lưu gần nhất ($(data_dir)/backups):"
  ls -1t "$(data_dir)/backups" 2>/dev/null | head -5 | sed 's/^/  /'
  echo
  show_url
  ;;

logs)
  dc logs -f --tail=200 "$@"
  ;;

update)
  need_root
  check_config
  log "Lấy bản mới: $(git rev-parse --abbrev-ref HEAD)"
  git pull --ff-only
  log "Commit: $(git log -1 --format='%h %s')"
  tag_previous
  log "Build image mới (app cũ vẫn chạy trong lúc build)"
  dc build
  start_all
  if ! wait_healthy; then
    die "bản mới chưa sẵn sàng. Quay về bản trước: sudo bash deploy/docker/k33.sh rollback"
  fi
  docker image prune -f >/dev/null
  show_url
  ;;

rollback)
  need_root
  check_config
  docker image inspect k33-backend:prev >/dev/null 2>&1 || die "không có image của lần trước"
  docker image inspect k33-frontend:prev >/dev/null 2>&1 || die "không có image của lần trước"
  log "Quay về image của lần cập nhật trước"
  docker tag k33-backend:prev k33-backend:local
  docker tag k33-frontend:prev k33-frontend:local
  # Không chạy migrate: DB chỉ được thêm phần mới nên bản trước vẫn đọc được.
  dc up -d --no-build --no-deps backend frontend
  wait_healthy || die "bản trước cũng chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs backend"
  warn "mã nguồn trên máy vẫn là bản mới. Lần update sau sẽ build lại bản mới; sửa xong rồi hãy update."
  warn "trong lúc chạy bản trước, không chạy restart hay domain (hai lệnh này cập nhật DB theo image bản trước)."
  ;;

restart)
  need_root
  check_config
  start_all --no-build
  dc restart backend frontend
  wait_healthy || die "chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs"
  show_url
  ;;

backup)
  check_config
  dc exec backend node scripts/db-snapshot.js k33_tay 20
  ;;

restore)
  need_root
  check_config
  file="${1:-}"
  if [ -z "$file" ] || [ ! -f "$(data_dir)/backups/$file" ]; then
    echo "Chọn một file trong $(data_dir)/backups:"
    ls -1t "$(data_dir)/backups" 2>/dev/null | head -20 | sed 's/^/  /'
    die "ghi đúng tên file: sudo bash deploy/docker/k33.sh restore <tên file>"
  fi
  log "Tạm dừng app để khôi phục"
  dc stop frontend backend
  if ! dc run --rm --no-deps -T backend node scripts/restore-backup.js "$file"; then
    dc start backend frontend
    die "khôi phục không thành công, app chạy lại với dữ liệu cũ"
  fi
  dc start backend frontend
  wait_healthy || die "chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs backend"
  ;;

domain)
  need_root
  check_config
  name="$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')"
  [ -n "$name" ] || die "ghi tên miền: sudo bash deploy/docker/k33.sh domain gia.k33.com.vn (hoặc: domain off)"
  if [ "$name" = off ]; then
    ip="$(hostname -I | awk '{print $1}')"
    env_set SITE_ADDRESS ":80"
    env_set PUBLIC_URL "http://$ip"
    env_set COOKIE_SECURE off
  else
    printf '%s' "$name" | grep -qE '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' ||
      die "tên miền không hợp lệ: $name (chỉ chữ thường, số, dấu - và .)"
    resolved="$(getent ahostsv4 "$name" | awk '{print $1; exit}' || true)"
    if [ -z "$resolved" ]; then
      die "tên miền $name chưa trỏ về đâu. Tạo bản ghi A trỏ về IP máy này, chờ vài phút rồi chạy lại."
    fi
    if ! hostname -I | tr ' ' '\n' | grep -qx "$resolved"; then
      warn "$name đang trỏ về $resolved, không phải IP của máy này ($(hostname -I | awk '{print $1}'))."
      warn "Nếu máy có IP công khai khác (NAT) thì bỏ qua cảnh báo này. Nếu không, Caddy sẽ không lấy được chứng chỉ."
      [ "${FORCE:-}" = 1 ] || die "kiểm tra DNS rồi chạy lại; chắc chắn đúng thì chạy: FORCE=1 sudo -E bash deploy/docker/k33.sh domain $name"
    fi
    env_set SITE_ADDRESS "$name"
    env_set PUBLIC_URL "https://$name"
    env_set COOKIE_SECURE on
  fi
  log "Áp cấu hình mới (Caddy lấy chứng chỉ HTTPS mất khoảng 1 phút)"
  start_all --no-build
  wait_healthy || die "chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs caddy"
  echo "  Cookie đăng nhập đổi theo, nên mọi người đăng nhập lại một lần."
  show_url
  ;;

help | -h | --help | *)
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
  ;;
esac
