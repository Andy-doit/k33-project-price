-- CreateIndex
CREATE UNIQUE INDEX "guidance_documents_scope_partner_id_title_version_key" ON "guidance_documents"("scope", "partner_id", "title", "version");

