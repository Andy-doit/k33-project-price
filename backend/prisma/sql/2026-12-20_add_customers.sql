-- Khách hàng và liên kết phiếu báo giá với khách + người lập phiếu.
-- Áp bằng `npm run db:push` (Prisma) hoặc chạy tay file này trên DB SQLite đã có.

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "note" TEXT,
    "sales_user_id" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "customers_code_key" ON "customers"("code");
CREATE INDEX "customers_sales_user_id_idx" ON "customers"("sales_user_id");

-- AlterTable
ALTER TABLE "quote_snapshots" ADD COLUMN "customer_id" TEXT;
ALTER TABLE "quote_snapshots" ADD COLUMN "customer_name" TEXT;
ALTER TABLE "quote_snapshots" ADD COLUMN "created_by" TEXT;
CREATE INDEX "quote_snapshots_customer_id_created_at_idx" ON "quote_snapshots"("customer_id", "created_at");
CREATE INDEX "quote_snapshots_created_by_created_at_idx" ON "quote_snapshots"("created_by", "created_at");
