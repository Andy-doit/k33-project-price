-- CreateTable
CREATE TABLE "guidance_documents" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "partner_id" TEXT,
    "partner_name" TEXT,
    "title" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "content" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL
);

-- CreateIndex
CREATE INDEX "guidance_documents_status_scope_partner_id_idx" ON "guidance_documents"("status", "scope", "partner_id");

