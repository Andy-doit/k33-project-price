-- Tài khoản khách gắn với khách hàng; yêu cầu báo giá khách gửi
ALTER TABLE "users" ADD COLUMN "customer_id" TEXT;
CREATE TABLE IF NOT EXISTS "quote_requests" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "created_by" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "destination_zip" TEXT,
  "weight_kg" REAL NOT NULL,
  "length_cm" REAL,
  "width_cm" REAL,
  "height_cm" REAL,
  "package_count" INTEGER,
  "goods" TEXT,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "snapshot_code" TEXT,
  "handled_by" TEXT,
  "handled_at" DATETIME,
  "close_reason" TEXT,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "quote_requests_code_key" ON "quote_requests"("code");
CREATE INDEX IF NOT EXISTS "quote_requests_customer_id_created_at_idx" ON "quote_requests"("customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "quote_requests_status_created_at_idx" ON "quote_requests"("status", "created_at");
