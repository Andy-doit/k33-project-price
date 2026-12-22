-- Lịch sử báo giá của Quản trị lấy 50 phiếu mới nhất không kèm điều kiện lọc: cần index theo ngày tạo.
CREATE INDEX IF NOT EXISTS "quote_snapshots_created_at_idx" ON "quote_snapshots"("created_at");
