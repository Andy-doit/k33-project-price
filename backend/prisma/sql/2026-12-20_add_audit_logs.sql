-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" TEXT,
    "username" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "status" INTEGER,
    "detail" TEXT
);

-- CreateIndex
CREATE INDEX "audit_logs_at_idx" ON "audit_logs"("at");
CREATE INDEX "audit_logs_user_id_at_idx" ON "audit_logs"("user_id", "at");
