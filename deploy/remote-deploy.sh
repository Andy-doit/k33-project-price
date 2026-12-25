#!/usr/bin/env bash
# Chạy trên VPS (user deploy), do workflow Deploy gọi sau khi giải nén bản mới vào releases/<giờ>-<commit>.
# Thứ tự: nối dữ liệu dùng chung → cài thư viện → sao lưu DB → cập nhật DB → chuyển bản → kiểm tra.
# Kiểm tra hỏng thì quay về bản trước và báo lỗi. DB chỉ được thêm phần mới nên bản trước vẫn chạy được;
# muốn trả DB về như trước khi deploy thì dùng bản sao lưu k33_truoc_deploy_* (xem docs/CICD.md).
set -Eeuo pipefail

NAME="${1:?Thiếu tên bản (releases/<giờ>-<commit>)}"
APP_DIR="${APP_DIR:-/srv/k33}"
REL="$APP_DIR/releases/$NAME"
SHARED="$APP_DIR/shared"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
BACKEND_HEALTH="${BACKEND_HEALTH:-http://127.0.0.1:3001/api/v1/health/readiness}"
FRONTEND_URL="${FRONTEND_URL:-http://127.0.0.1:3000/}"

log() { echo "[deploy $(date '+%H:%M:%S')] $*"; }
die() { echo "[deploy] LỖI: $*" >&2; exit 1; }

[ -d "$REL" ] || die "không thấy $REL"
[ -f "$SHARED/backend.env" ] || die "thiếu $SHARED/backend.env (chạy deploy/server-setup.sh trước)"

# Mỗi lần chỉ một deploy
exec 9>"$APP_DIR/.deploy.lock"
flock -n 9 || die "đang có lần deploy khác chạy"

log "Bản mới: $NAME"

# 1. Dữ liệu, file gốc và cấu hình nằm ở shared/, mọi bản dùng chung
mkdir -p "$SHARED/data/backups" "$SHARED/storage"
ln -sfn "$SHARED/data" "$REL/data"
ln -sfn "$SHARED/storage" "$REL/storage"
ln -sfn "$SHARED/backend.env" "$REL/backend/.env"
if [ -f "$SHARED/frontend.env" ]; then ln -sfn "$SHARED/frontend.env" "$REL/frontend/.env.production.local"; fi

# 2. Thư viện (build đã làm ở GitHub; ở đây chỉ cài đúng theo package-lock)
log "Cài thư viện backend"
(cd "$REL/backend" && npm ci --no-audit --no-fund --loglevel=error && npx prisma generate >/dev/null)
log "Cài thư viện frontend"
(cd "$REL/frontend" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)

# 3. Sao lưu DB đang chạy (lệnh .backup của SQLite chép an toàn cả khi app đang ghi)
DB="$SHARED/data/k33_pricing.db"
if [ -f "$DB" ]; then
  BAK="$SHARED/data/backups/k33_truoc_deploy_$NAME.db"
  sqlite3 "$DB" ".backup '$BAK'"
  log "Đã sao lưu DB: $(basename "$BAK")"
  # Giữ 10 bản trước-deploy gần nhất
  ls -1t "$SHARED/data/backups"/k33_truoc_deploy_*.db 2>/dev/null | tail -n +11 | xargs -r rm -f
fi

# 4. Cập nhật cấu trúc DB. Không có --accept-data-loss: nếu thay đổi làm mất dữ liệu thì dừng ở đây,
#    bản đang chạy không bị đụng tới.
log "Cập nhật cấu trúc DB"
(cd "$REL/backend" && npx prisma db push --skip-generate)

# 5. Chuyển bản (đổi link current trong một bước)
PREV=""
if [ -L "$APP_DIR/current" ]; then PREV="$(readlink -f "$APP_DIR/current")"; fi
switch_to() {
  ln -sfn "$1" "$APP_DIR/current.new"
  mv -Tf "$APP_DIR/current.new" "$APP_DIR/current"
  # Tắt hẳn rồi bật lại từ current/: reload của pm2 có thể giữ đường dẫn bản cũ.
  # Backend chỉ chạy một tiến trình nên reload cũng phải tắt rồi bật, gián đoạn như nhau (vài giây).
  pm2 delete "$APP_DIR/current/ecosystem.config.js" >/dev/null 2>&1 || true
  pm2 start "$APP_DIR/current/ecosystem.config.js" --update-env >/dev/null
}
log "Chuyển sang bản mới"
switch_to "$REL"

# 6. Kiểm tra sức khoẻ
healthy() {
  for _ in $(seq 1 45); do
    if curl -fsS -o /dev/null "$BACKEND_HEALTH" 2>/dev/null; then
      code="$(curl -s -o /dev/null -w '%{http_code}' "$FRONTEND_URL" || true)"
      if [ "$code" -ge 200 ] && [ "$code" -lt 500 ]; then return 0; fi
    fi
    sleep 2
  done
  return 1
}
if ! healthy; then
  if [ -n "$PREV" ] && [ "$PREV" != "$REL" ] && [ -d "$PREV" ]; then
    log "Bản mới không chạy được → quay về $(basename "$PREV")"
    switch_to "$PREV"
    pm2 save >/dev/null
    healthy && log "Đã quay về bản trước, đang chạy bình thường" || log "Bản trước cũng chưa lên: xem 'pm2 logs'"
  fi
  die "kiểm tra sức khoẻ thất bại cho $NAME"
fi
pm2 save >/dev/null
log "Đang chạy bản $NAME"

# 7. Giữ $KEEP_RELEASES bản gần nhất (không xoá bản đang chạy và bản trước)
cd "$APP_DIR/releases"
ls -1t | while read -r old; do
  [ -d "$old" ] || continue
  full="$APP_DIR/releases/$old"
  [ "$full" = "$REL" ] || [ "$full" = "$PREV" ] && continue
  echo "$full"
done | tail -n +"$((KEEP_RELEASES - 1))" | xargs -r rm -rf
log "Xong"
