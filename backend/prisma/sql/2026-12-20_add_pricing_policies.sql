-- CreateTable
CREATE TABLE "pricing_policies" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customer_id" TEXT,
    "region" TEXT,
    "markup_percent" REAL NOT NULL,
    "note" TEXT,
    "updated_by" TEXT,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "pricing_policies_customer_id_region_idx" ON "pricing_policies"("customer_id", "region");
