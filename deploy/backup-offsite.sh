#!/usr/bin/env bash
# Sao lưu ra ngoài VPS mỗi ngày (user deploy, qua cron). Dùng rclone nên chọn được nơi lưu:
# Backblaze B2, S3, Google Drive... Cài một lần:
#   sudo apt-get install -y rclone && rclone config      # tạo remote, ví dụ tên "k33backup"
#   crontab -e  →  15 2 * * * RCLONE_REMOTE=k33backup:k33 bash /srv/k33/current/deploy/backup-offsite.sh >> /srv/k33/shared/backup-offsite.log 2>&1
# Gửi: một bản DB mới chụp lúc chạy, file gốc người dùng tải lên (storage/). Không xoá gì ở nơi lưu:
# bản DB theo ngày giữ hết (đúng quyết định giữ toàn bộ dữ liệu); dọn bằng quy tắc vòng đời của nơi lưu nếu cần.
set -Eeuo pipefail
APP_DIR="${APP_DIR:-/srv/k33}"
REMOTE="${RCLONE_REMOTE:?Đặt RCLONE_REMOTE, ví dụ k33backup:k33}"
# Bản Docker (deploy/docker): dữ liệu nằm ngay trong thư mục app, chạy với SHARED=/opt/k33
SHARED="${SHARED:-$APP_DIR/shared}"
DB="$SHARED/data/k33_pricing.db"
STAMP="$(date '+%Y%m%d-%H%M%S')"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[$STAMP] bắt đầu"
if [ -f "$DB" ]; then
  sqlite3 "$DB" ".backup '$TMP/k33_$STAMP.db'"
  sqlite3 "$TMP/k33_$STAMP.db" 'PRAGMA integrity_check;' | grep -qx ok || { echo "bản sao lưu hỏng" >&2; exit 1; }
  gzip -9 "$TMP/k33_$STAMP.db"
  rclone copy "$TMP/k33_$STAMP.db.gz" "$REMOTE/db/$(date +%Y/%m)/"
fi
# File gốc chỉ thêm mới, không xoá ở nơi lưu
rclone copy "$SHARED/storage" "$REMOTE/storage" --exclude '_queue/**'
echo "[$(date '+%Y%m%d-%H%M%S')] xong"
