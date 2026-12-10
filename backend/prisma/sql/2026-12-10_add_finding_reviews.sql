-- CreateTable
CREATE TABLE "finding_reviews" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batch_id" TEXT NOT NULL,
    "finding_key" TEXT NOT NULL,
    "reviewed_by" TEXT,
    "reviewed_at" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "finding_reviews_batch_id_finding_key_key" ON "finding_reviews"("batch_id", "finding_key");
