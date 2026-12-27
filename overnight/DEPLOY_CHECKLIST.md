# DEPLOY_CHECKLIST — ngày 27/12/2026, đẩy main lúc 17:00 (nhánh fix/2026-12-27-day từ main 26a4079)

Push thường `HEAD:main` (không force) = CI + Docker + Deploy tự chạy. Chỉ push khi cả 7 dòng đạt. Code cuối: dc26a81 (sau đó chỉ đổi overnight/).

| # | Điều kiện | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | Không còn phát hiện nghiêm trọng/cao mở do nhánh này gây ra | Đạt | FINDINGS F245–F306: các lỗi do nhánh đều fixed. Còn mở là lỗi có từ trước (đang có trên production): F299, F300, F302, F303 (N46), N43, N45, N47(1)(2) — ghi trong NOTES. F299/F303 đã thử sửa rồi hoàn tác vì cách sửa gây lỗi khác |
| 2 | Typecheck + test + build xanh trên checkout sạch | Đạt | `git archive dc26a81` → scratch clean34, các bước như CI (15:41–15:47): BE ci + prisma generate + tsc + test (0 lỗi; bỏ qua phần cần tn/, như CI) + build; FE ci + typecheck + vitest 95 file/354 test + build |
| 3 | Luồng chính các vai trên local, không lỗi console/4xx-5xx ngoài dự kiến | Đạt | FE build .next-d28v + BE mẫu w28b (15:20–15:50): Ops áp dụng lại bảng chờ hiệu lực (gửi expected_status, 201); khách gửi yêu cầu → Sales lưu phiếu → yêu cầu "Đã có báo giá", khách mở phiếu (đã gồm VAT, không lộ giá vốn, không cuộn ngang); Quản trị 12 màn, Ops 9 màn, Sales 4 màn: console sạch, API 0 lỗi; chuông Ops/Sales đúng. BE đủ bộ có tn/ + golden trong worktree 574/574, 0 bỏ qua (15:47) |
| 4 | Quét secret trên diff sạch; không dữ liệu thật/file riêng tư | Đạt | Quét dòng thêm của `26a4079..HEAD` (mẫu secret/IP + tên NCC/tên file thật lấy từ DB thử, không in ra): 0 secret/IP; các từ trúng đều là từ thông dụng. Không có tn/, data/, .audits/, KICH_BAN_DEMO, ảnh gốc, demo-video, .next-*, log |
| 5 | Migration: chỉ cộng thêm / không có | Đạt | `git diff 26a4079..HEAD -- backend/prisma` rỗng. API chỉ thêm: DELETE /pricing-policies/:id/note (F290), trường vat_included (F297), trường không bắt buộc expected_status khi áp dụng (F301) |
| 6 | Cơ chế deploy + kế hoạch hoàn tác rõ | Đạt | Deploy tự chạy sau CI + Docker xanh; k33.sh tự quay lại nếu readiness hỏng. Hoàn tác: `git revert --no-edit 26a4079..<sha>` + push. Docker đỏ → Deploy bỏ qua, production giữ nguyên → báo chủ dự án, không tự revert/push lại |
| 7 | Diff chỉ gồm thay đổi của nhánh, đã đọc | Đạt | 121 file (15 BE src, 11 BE test, 46 FE src, 28 FE test, docs/huong-dan, overnight/). Không đổi package, prisma, .github, deploy, Docker, next.config. Code-review cả diff 15:30 → F306 đã sửa |

Kết luận 15:50: đủ 7/7. Đẩy lúc 17:00 sau khi kiểm lại origin/main vẫn là 26a4079.

## Trước đó — đêm 26→27/12/2026

Push thường lên `main` = CI + Docker + Deploy tự chạy (xem RUNBOOK). Chỉ push khi cả 7 dòng đạt.

| # | Điều kiện | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | Không còn phát hiện nghiêm trọng/cao open/confirmed | Đạt | FINDINGS F231–F244: 14 mục, đều fixed (commit ghi trong bảng); không có BLOCKER/HIGH. Còn mở 3 mục NIT ghi nhận/để sau: R120, R123, R124(1) — xem NOTES N32, N33 |
| 2 | Typecheck + test + build xanh trên checkout sạch | Đạt | `git archive 7f8d065` → thư mục sạch, chạy đúng các bước CI (02:22–02:25): BE ci + prisma generate + tsc + test (0 fail; 26 skip cần tn/, như CI) + build; FE ci + typecheck + 82 file/307 test + build. Từ 7f8d065 đến HEAD chỉ đổi file overnight/. Thêm: BE đủ bộ có tn/ 554/554, golden đạt (code 69d5918) |
| 3 | Luồng chính 2 vai trên local, không lỗi console/4xx-5xx ngoài dự kiến | Đạt | Bản build cuối (có F244), dữ liệu mẫu, 02:31–02:38: Sales so giá → tạo phiếu → tạo link → mở link công khai (không lộ NCC/giá vốn) → Yêu cầu → Khách hàng (thêm khách TEST); Quản trị mở đủ 15 màn, khóa/mở khóa khách TEST. Network 2xx, console sạch; ai-config của Sales maskedKey null |
| 4 | Quét secret trên diff sạch; không dữ liệu thật/file riêng tư | Đạt | Quét `6a69de2..HEAD` (mẫu secret + tên NCC/file thật lấy từ DB thử, đối chứng dương 2/2): 0 dòng khớp, chạy lại 04:58. Không file tn/, data/, log test. (Tồn đọng từ trước đêm nay: N34) |
| 5 | Migration: chỉ cộng thêm / không có | Đạt | `git diff 6a69de2..HEAD -- backend/prisma` rỗng: không đổi schema. API chỉ thêm trường/lọc theo quyền (F238), không bỏ trường |
| 6 | Cơ chế deploy + kế hoạch hoàn tác rõ | Đạt | RUNBOOK mục "Đêm 26→27/12" |
| 7 | Diff chỉ gồm thay đổi đêm nay, đã đọc từng file | Đạt | 34 file: 6 file BE src, 5 test BE, 8 file FE src, 8 test FE, còn lại overnight/ (ghi chép). Đã đọc lại toàn bộ diff BE và phần FE từ 075373d; đẩy fast-forward từ 6a69de2 (origin/main chưa đổi, kiểm 04:58) |

Kết luận 04:58: đủ 7/7 → push thường `HEAD:main`.

## Sau push (ghi 05:07)
- 04:59 push e4133db → CI xanh, **Docker đỏ** (bước "Chạy", 17 s) → Deploy bỏ qua; production không đổi.
- 05:03 push hoàn tác b96e3d6 (cây = 6a69de2) → CI, Docker, Deploy xanh; 05:06 production `/` 200, readiness READY, API chưa đăng nhập 401.
- Bản đêm nay chưa lên production. Nguyên nhân Docker đỏ chưa rõ → NOTES N35.
