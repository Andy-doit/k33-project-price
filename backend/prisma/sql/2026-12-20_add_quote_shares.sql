-- Link xem phiếu báo giá gửi khách (chỉ lưu mã băm của token)
CREATE TABLE IF NOT EXISTS "quote_shares" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "token_hash" TEXT NOT NULL,
  "snapshot_code" TEXT NOT NULL,
  "created_by" TEXT NOT NULL,
  "expires_at" DATETIME NOT NULL,
  "revoked_at" DATETIME,
  "revoked_by" TEXT,
  "view_count" INTEGER NOT NULL DEFAULT 0,
  "last_viewed_at" DATETIME,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "quote_shares_token_hash_key" ON "quote_shares"("token_hash");
CREATE INDEX IF NOT EXISTS "quote_shares_snapshot_code_idx" ON "quote_shares"("snapshot_code");
