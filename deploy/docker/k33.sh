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
#   backup             Sao lưu DB ngay (data/backups/k33_tay_*.db.gz, bản nén)
#   restore <file>     Khôi phục DB từ một file trong data/backups, .db.gz hay .db (tạm dừng app, DB 670 MB khoảng 30 giây)
#   domain <tên-miền>  Chuyển sang tên miền + HTTPS (tên miền phải trỏ về IP máy này trước)
#   domain off         Quay về chạy http theo IP
#   deploy <sha>       Cập nhật tới đúng commit <sha> (40 ký tự) của nhánh đang dùng; GitHub Actions gọi lệnh này
#   cicd-key           Tạo khoá SSH cho GitHub Actions tự deploy, in ra các giá trị cần dán vào GitHub
#   ssh-key-only [off] Chỉ cho đăng nhập SSH bằng khoá (tắt mật khẩu, chặn dò mật khẩu); off: mở lại mật khẩu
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

# Image của lần trước (:prev) thành bản chạy.
# Không chạy migrate: DB chỉ được thêm phần mới nên bản trước vẫn đọc được.
rollback_images() {
  docker image inspect k33-backend:prev >/dev/null 2>&1 || die "không có image của lần trước"
  docker image inspect k33-frontend:prev >/dev/null 2>&1 || die "không có image của lần trước"
  log "Quay về image của lần cập nhật trước"
  docker tag k33-backend:prev k33-backend:local
  docker tag k33-frontend:prev k33-frontend:local
  dc up -d --no-build --no-deps backend frontend || return 1
  wait_healthy
}

# Mã nguồn trên máy đã là bản mới: build, sao lưu + cập nhật DB, thay app, chờ trang trả lời.
# "auto": bản mới không lên thì tự quay về bản trước (dùng khi deploy tự động, không có người ngồi xem).
switch_to_checkout() {
  log "Commit: $(git log -1 --format='%h %s')"
  tag_previous
  log "Build image mới (app cũ vẫn chạy trong lúc build)"
  dc build
  start_all
  if ! wait_healthy; then
    if [ "${1:-}" = auto ]; then
      warn "bản mới chưa sẵn sàng sau 3 phút, tự quay về bản trước. Log của bản mới:"
      dc logs --tail=60 backend frontend || true
      if rollback_images; then
        die "đã quay về bản trước, app vẫn chạy (bản cũ). Sửa lỗi rồi push lại; lần deploy sau sẽ build lại bản mới"
      fi
      die "bản trước cũng chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs backend"
    fi
    die "bản mới chưa sẵn sàng. Quay về bản trước: sudo bash deploy/docker/k33.sh rollback"
  fi
  docker image prune -f >/dev/null
  show_url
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
  echo "Bản sao lưu: $(ls -1 "$(data_dir)/backups" 2>/dev/null | wc -l) file, $(du -sh "$(data_dir)/backups" 2>/dev/null | cut -f1) (bản .db.gz nén cỡ 1/9 DB; bản .db cũ bằng cỡ DB)"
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
  switch_to_checkout
  ;;

deploy)
  # GitHub Actions gọi qua SSH (khoá chỉ chạy được lệnh này, xem cicd-key) sau khi commit đã qua CI và Docker.
  # Chỉ cập nhật khi <sha> vẫn là commit mới nhất của nhánh. Commit chỉ sửa tài liệu: lấy mã nguồn, không build, app không khởi động lại.
  need_root
  check_config
  want="${1:-}"
  printf '%s' "$want" | grep -qxE '[0-9a-f]{40}' || die "cần mã commit đủ 40 ký tự: sudo bash deploy/docker/k33.sh deploy <sha>"
  exec 9>/var/lock/k33-deploy.lock
  flock -w 1800 9 || die "đang có một lượt cập nhật khác chạy quá 30 phút"
  branch="$(git rev-parse --abbrev-ref HEAD)"
  git fetch -q origin "$branch"
  latest="$(git rev-parse "origin/$branch")"
  if [ "$want" != "$latest" ]; then
    log "Bỏ qua ${want:0:7}: nhánh $branch đã có commit mới hơn (${latest:0:7}), lượt deploy của commit đó sẽ cập nhật"
    exit 0
  fi
  if [ "$(git rev-parse HEAD)" = "$want" ]; then
    log "Máy đang chạy đúng commit ${want:0:7}, không cần cập nhật"
    exit 0
  fi
  git merge-base --is-ancestor HEAD "$want" ||
    die "mã nguồn trên máy không nằm trên nhánh $branch (có commit sửa tay?), không tự cập nhật được"
  changed="$(git diff --name-only HEAD "$want" | grep -vE '^(docs/|overnight/|\.github/|[^/]+\.md$)' || true)"
  log "Lấy commit ${want:0:7} của nhánh $branch"
  git merge -q --ff-only "$want"
  if [ -z "$changed" ]; then
    log "Commit này chỉ đổi tài liệu: không build lại, app không khởi động lại"
    exit 0
  fi
  # Chạy tiếp bằng k33.sh vừa lấy về, để thay đổi của chính script có hiệu lực ngay lần này (khoá ở fd 9 được giữ)
  exec bash "$ROOT/deploy/docker/k33.sh" _apply
  ;;

_apply)
  need_root
  check_config
  switch_to_checkout auto
  ;;

ssh-hook)
  # Lệnh bắt buộc của khoá GitHub trong /root/.ssh/authorized_keys (do cicd-key thêm): chỉ nhận "deploy <sha>".
  # Deploy chạy tách khỏi phiên SSH: mất kết nối giữa chừng thì việc cập nhật vẫn chạy tới cuối (log ở /var/log/k33-deploy-*.log).
  set -f
  # shellcheck disable=SC2086
  set -- ${SSH_ORIGINAL_COMMAND:-}
  set +f
  { [ "$#" -eq 2 ] && [ "$1" = deploy ]; } || die "khoá này chỉ được chạy: deploy <sha>"
  logf="/var/log/k33-deploy-$(date -u '+%Y%m%d-%H%M%S').log"
  rcf="$(mktemp)"
  pidf="$(mktemp)"
  setsid nohup bash -c 'echo "$$" >"$3"; bash "$0" deploy "$1"; echo "$?" >"$2"' \
    "$ROOT/deploy/docker/k33.sh" "$2" "$rcf" "$pidf" >"$logf" 2>&1 </dev/null &
  for _ in $(seq 1 50); do
    [ -s "$pidf" ] && break
    sleep 0.1
  done
  [ -s "$pidf" ] || die "không chạy được deploy. Xem log: $logf"
  # In log tới khi lượt deploy kết thúc (tail đọc nốt phần cuối rồi mới thoát)
  tail -n +1 -F --pid="$(cat "$pidf")" "$logf" 2>/dev/null || true
  rc="$(cat "$rcf" 2>/dev/null || true)"
  rm -f "$rcf" "$pidf"
  ls -1t /var/log/k33-deploy-*.log 2>/dev/null | tail -n +21 | xargs -r rm -f
  [ -n "$rc" ] || die "không thấy kết quả deploy. Xem log: $logf"
  exit "$rc"
  ;;

ssh-key-only)
  # Tắt đăng nhập SSH bằng mật khẩu, chỉ khi đã có khoá của người dùng trên máy (không tính khoá GitHub chỉ chạy deploy),
  # để không tự khoá mình ngoài. "ssh-key-only off" mở lại mật khẩu.
  need_root
  conf=/etc/ssh/sshd_config.d/00-k33-key-only.conf
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  mkdir -p /run/sshd
  reload_ssh() { systemctl reload ssh 2>/dev/null || systemctl restart ssh; }
  if [ "${1:-}" = off ]; then
    rm -f "$conf"
    sshd -t || die "cấu hình SSH đang lỗi (không do lệnh này), xem: sshd -t"
    reload_ssh
    log "Đã mở lại đăng nhập SSH bằng mật khẩu"
    exit 0
  fi
  # Dòng khoá không kèm tuỳ chọn (khoá GitHub có restrict,command=… nên không được tính)
  count_keys() { { [ -f "$1" ] && grep -E '^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-|sk-)' "$1" | grep -vc 'k33-github-deploy'; } || true; }
  n="$(count_keys /root/.ssh/authorized_keys)"
  n="${n:-0}"
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then
    home="$(getent passwd "$SUDO_USER" | cut -d: -f6 || true)"
    m="$(count_keys "$home/.ssh/authorized_keys")"
    n=$((n + ${m:-0}))
  fi
  if [ "$n" -eq 0 ]; then
    die "chưa có khoá SSH nào của bạn trên máy này: tắt mật khẩu bây giờ thì sẽ không SSH vào được nữa. Chưa đổi gì.
  Trên máy Windows, mở PowerShell (một lần):
    ssh-keygen -t ed25519            (Enter hết; đã có khoá thì bỏ qua bước này)
    type \$env:USERPROFILE\\.ssh\\id_ed25519.pub | ssh root@${ip:-<IP>} \"mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys\"
  Rồi mở cửa sổ PowerShell mới: ssh root@${ip:-<IP>} vào được mà không bị hỏi mật khẩu thì chạy lại lệnh này."
  fi
  if [ "${1:-}" != yes ]; then
    printf '\n%s\n' "Có $n khoá SSH của bạn trên máy này. Trước khi tắt mật khẩu, giữ nguyên cửa sổ này và mở một cửa sổ PowerShell MỚI:"
    printf '  %s\n' "ssh root@${ip:-<IP>}" "Vào được mà không bị hỏi \"root@...'s password\" (hỏi passphrase của khoá thì được) thì quay lại đây."
    printf '%s' "Đã vào được bằng khoá? Gõ co rồi Enter: "
    read -r ans || ans=""
    [ "$ans" = co ] || die "chưa đổi gì. Thử đăng nhập bằng khoá trước rồi chạy lại"
  fi
  cat >"$conf" <<'CONF'
# k33.sh ssh-key-only: SSH chỉ đăng nhập bằng khoá. Mở lại mật khẩu: sudo bash /opt/k33/deploy/docker/k33.sh ssh-key-only off
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
CONF
  chmod 644 "$conf"
  if ! sshd -t; then
    rm -f "$conf"
    die "cấu hình SSH mới bị lỗi nên đã bỏ, chưa đổi gì"
  fi
  reload_ssh
  if [ "$(sshd -T 2>/dev/null | awk '$1 == "passwordauthentication" {print $2}' || true)" != no ]; then
    warn "sshd vẫn cho đăng nhập bằng mật khẩu: một file khác ghi đè trước file của k33. Xem: sshd -T | grep -i password"
    exit 1
  fi
  log "Xong: SSH chỉ còn đăng nhập bằng khoá. Giữ cửa sổ này tới khi mở được cửa sổ mới."
  printf '%s\n' "Lỡ không vào được: vào console trên trang quản lý VPS của nhà cung cấp, chạy: bash /opt/k33/deploy/docker/k33.sh ssh-key-only off"
  ;;

cicd-key)
  # Một lần: tạo khoá SSH cho GitHub Actions. Khoá chỉ chạy được "deploy <sha>" (ssh-hook), không mở được shell.
  need_root
  check_config
  ak=/root/.ssh/authorized_keys
  install -d -m 700 /root/.ssh
  touch "$ak"
  chmod 600 "$ak"
  if grep -q 'k33-github-deploy' "$ak"; then
    sed -i '/k33-github-deploy/d' "$ak"
    warn "đã xoá khoá GitHub cũ trên máy này; thay secret DEPLOY_SSH_KEY trên GitHub bằng khoá mới dưới đây"
  fi
  case "$(sshd -T 2>/dev/null | awk '$1 == "permitrootlogin" {print $2}' || true)" in
  no) warn "sshd đang chặn root đăng nhập (PermitRootLogin no): GitHub sẽ không vào được. Đổi thành prohibit-password rồi: systemctl reload ssh" ;;
  esac
  tmp="$(mktemp -d)"
  ssh-keygen -q -t ed25519 -N '' -C k33-github-deploy -f "$tmp/key"
  printf 'restrict,command="bash %s/deploy/docker/k33.sh ssh-hook" %s\n' "$ROOT" "$(cat "$tmp/key.pub")" >>"$ak"
  host="${1:-$(env_get PUBLIC_URL | sed -E 's#^https?://##; s#[:/].*$##')}"
  printf '%s' "$host" | grep -qE '^[0-9]+(\.[0-9]+){3}$' || host="$(hostname -I | awk '{print $1}')"
  # awk đọc hết (không thoát sớm) để sshd không bị ngắt giữa chừng; sshd -T lỗi thì coi là cổng 22
  port="$(sshd -T 2>/dev/null | awk '$1 == "port" && !p {print $2; p = 1}' || true)"
  port="${port:-22}"
  hostfield="$host"
  [ "$port" = 22 ] || hostfield="[$host]:$port"
  echo
  echo "=== Dán vào GitHub: repo → Settings → Environments → production ==="
  echo "(Chưa có môi trường production: bấm New environment, đặt tên production)"
  echo
  echo "Environment secrets:"
  echo "  DEPLOY_HOST = $host"
  echo "  DEPLOY_KNOWN_HOSTS = các dòng sau:"
  for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
    [ -f "$f" ] && echo "$hostfield $(cut -d' ' -f1,2 "$f")"
  done
  echo "  DEPLOY_SSH_KEY = cả khối sau (từ dòng BEGIN tới dòng END):"
  cat "$tmp/key"
  rm -rf "$tmp"
  echo
  echo "Environment variables:"
  echo "  DEPLOY_ENABLED = true"
  [ "$port" = 22 ] || echo "  DEPLOY_PORT = $port"
  echo
  echo "Khoá riêng ở trên chỉ hiện lần này, máy không giữ lại. Không gửi nó cho ai. Lỡ lộ: chạy lại cicd-key để thay khoá."
  echo "IP ở trên lấy từ PUBLIC_URL; khác IP nhà cung cấp cấp thì chạy: sudo bash deploy/docker/k33.sh cicd-key <IP>"
  ;;

rollback)
  need_root
  check_config
  rollback_images || die "bản trước cũng chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs backend"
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
  dc exec backend node scripts/db-snapshot.js k33_tay 2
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
    env_set IP_SITE "http://ip-redirect.invalid"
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
    # Link đã gửi khách và dấu trang theo IP (http://<IP>/...) chuyển sang tên miền, không chết
    env_set IP_SITE "http://$(hostname -I | awk '{print $1}')"
  fi
  log "Áp cấu hình mới (Caddy lấy chứng chỉ HTTPS mất khoảng 1 phút)"
  start_all --no-build
  wait_healthy || die "chưa sẵn sàng. Xem: sudo bash deploy/docker/k33.sh logs caddy"
  echo "  Cookie đăng nhập đổi theo, nên mọi người đăng nhập lại một lần."
  show_url
  ;;

help | -h | --help | *)
  sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
  ;;
esac
