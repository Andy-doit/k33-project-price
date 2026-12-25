#!/usr/bin/env bash
# Quay về bản trước bằng tay (chạy trên VPS bằng user deploy):
#   bash /srv/k33/current/deploy/rollback.sh            → bản ngay trước bản đang chạy
#   bash /srv/k33/current/deploy/rollback.sh <tên bản>  → đúng bản đó (xem: ls -1t /srv/k33/releases)
# Chỉ đổi code, không đổi DB. Muốn trả DB về: xem mục "Khôi phục DB" trong docs/CICD.md.
set -Eeuo pipefail
APP_DIR="${APP_DIR:-/srv/k33}"
CUR="$(readlink -f "$APP_DIR/current")"
if [ -n "${1:-}" ]; then
  TARGET="$(ls -1d "$APP_DIR/releases/$1"* 2>/dev/null | head -1)"
else
  TARGET="$(ls -1td "$APP_DIR"/releases/*/ | sed 's:/$::' | grep -vx "$CUR" | head -1)"
fi
[ -n "$TARGET" ] && [ -d "$TARGET" ] || { echo "Không thấy bản để quay về" >&2; exit 1; }
echo "Đang chạy: $(basename "$CUR")"
echo "Quay về:   $(basename "$TARGET")"
ln -sfn "$TARGET" "$APP_DIR/current.new" && mv -Tf "$APP_DIR/current.new" "$APP_DIR/current"
pm2 delete "$APP_DIR/current/ecosystem.config.js" >/dev/null 2>&1 || true
pm2 start "$APP_DIR/current/ecosystem.config.js" --update-env
pm2 save
sleep 5
curl -fsS http://127.0.0.1:3001/api/v1/health/readiness >/dev/null && echo "Backend đang chạy" || echo "Backend chưa lên: xem 'pm2 logs k33-backend'"
