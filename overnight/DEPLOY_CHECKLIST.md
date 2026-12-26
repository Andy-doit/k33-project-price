# DEPLOY_CHECKLIST — đêm 26→27/12/2026

Push thường lên `main` = CI + Docker + Deploy tự chạy (xem RUNBOOK). Chỉ push khi cả 7 dòng đạt.

| # | Điều kiện | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | Không còn phát hiện nghiêm trọng/cao open/confirmed | (chưa điền) | |
| 2 | Typecheck + test + build xanh trên checkout sạch | (chưa điền) | |
| 3 | Luồng chính 2 vai trên local, không lỗi console/4xx-5xx ngoài dự kiến | (chưa điền) | |
| 4 | Quét secret trên diff sạch; không dữ liệu thật/file riêng tư | (chưa điền) | |
| 5 | Migration: chỉ cộng thêm / không có | (chưa điền) | |
| 6 | Cơ chế deploy + kế hoạch hoàn tác rõ | Đạt | RUNBOOK mục "Đêm 26→27/12" |
| 7 | Diff chỉ gồm thay đổi đêm nay, đã đọc từng file | (chưa điền) | |
