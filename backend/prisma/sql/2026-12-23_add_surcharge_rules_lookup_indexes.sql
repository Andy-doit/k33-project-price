-- Báo giá lọc phụ phí theo loại + trạng thái (không theo đối tác) và theo bảng + trạng thái/loại.
-- Bảng phụ phí chứa cả danh sách ZIP vùng xa (hàng chục nghìn dòng mỗi bảng giá): thiếu index thì mỗi lần
-- so sánh giá quét toàn bảng (41 bảng thử: 3,4 s → 0,6 s sau khi thêm).
CREATE INDEX IF NOT EXISTS "surcharge_rules_rule_category_rule_status_idx" ON "surcharge_rules"("rule_category", "rule_status");
CREATE INDEX IF NOT EXISTS "surcharge_rules_receipt_id_rule_status_idx" ON "surcharge_rules"("receipt_id", "rule_status");
CREATE INDEX IF NOT EXISTS "surcharge_rules_receipt_id_rule_category_idx" ON "surcharge_rules"("receipt_id", "rule_category");
