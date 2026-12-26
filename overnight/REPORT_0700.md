# Báo cáo chạy đêm 26→27/12/2026 (đến 07:00)

Nhánh `overnight/2026-12-27` (worktree `D:\work\freelance\k33\mvp-v1-overnight`), tách từ `main` 6a69de2. Rà soát và sửa chỉ chạy trên máy (localhost): dữ liệu mẫu cho ảnh và thử quyền, file thật trong `tn/` trên DB thử `data/r1227`. Báo cáo này chỉ ghi số đếm, không ghi tên đại lý hay giá thật.

## 0. Cần anh/chị quyết (chi tiết trong NOTES_FOR_OWNER.md)

| # | Việc | Hiện tại | Em đề xuất |
|---|---|---|---|
| **N35 (làm đầu tiên)** | Code đêm nay **chưa lên production**: push 04:59 thì Docker đỏ (bước "Chạy", giây 17), Deploy bỏ qua; 05:03 em đã hoàn tác main | Production chạy bản cũ 6a69de2, bình thường | Mở log lượt Docker đỏ (link trong N35). Lỗi chập chờn thì `git revert b96e3d6` + push; lỗi thật thì gửi em log |
| **N34 (nên làm sớm)** | Repo GitHub đang **công khai**; log test cũ (từ 23/12) và code nhận diện đại lý có tên đại lý, tên file bảng giá thật. Không có giá, không có khoá | Không đổi (em không có quyền sửa cài đặt repo) | Chuyển repo sang Private |
| **N30 (trước 01/01/2027)** | 9/19 bảng thử có dòng cộng VAT 8%; từ 01/01 máy tạm khóa các giá này | Chuông Quản trị/Ops đã nhắc (F241) | Có gia hạn 8% thì sửa 1 ngày trong `vat-policy.ts`; không có thì Ops tạo bản chỉnh sửa VAT 10%, hiệu lực 01/01 |
| N27 | Báo giá cho ngày gửi sau khi bảng mới có hiệu lực | Chỉ nhắc (F232 cách b) | Làm cách (a) nếu Sales hay báo giá trước cho tuần sau |
| N28 | Sales được xem giá vốn hạ được dưới mức lời | Giữ (tin người được bật quyền) | Giữ, hoặc chặn (~20 phút) |
| N29 | Hạn phiếu có VAT 8% dừng ở 31/12/2026 (F240) | Đã sửa | Báo em nếu muốn giữ đủ 7 ngày |
| N31–N33 | 2 màn cũ không dùng; Nhật ký hiện mã máy; câu trống chỉ Sales tới Kiểm duyệt | Ghi nhận | Làm khi tiện |
| Tài liệu | `docs/huong-dan/` | Commit cục bộ 9f4317a, **chưa push** | Đọc thử; push cùng lúc với N35 (chỉ tài liệu, không khởi động lại app) |

## 1. Kết quả rà soát (đến 05:00)

- Trọng tâm phân quyền Quản trị ↔ Sale. Thử thật 121 phép bằng API (R117): Sales A/B không thấy/sửa phiếu, link, khách, yêu cầu của nhau; Sales không giá vốn bị chặn 10 đường có giá vốn; Sales bị chặn 25 đường của Quản trị/Ops; khách A không xem được phiếu của khách B. Bảng quyền 108 đường API lấy từ code khớp kết quả thử.
- **14 việc sửa** (F231–F244), mỗi việc một commit, có test. Quan trọng nhất:

| Mã | Lỗi | Sau khi sửa |
|---|---|---|
| F240 | Phiếu lập 25–31/12 có giá cộng VAT 8% hứa giá tới 01–07/01/2027, trong khi máy khóa giá 8% từ 01/01 | Hạn phiếu dừng ở 31/12/2026 |
| F238 | Sales đọc được mức lời và ghi chú riêng của khách Sales khác | Chỉ thấy mức chung và mức của khách mình |
| F237 | Lỗi Tính giá lộ mã dịch vụ (có mã đại lý) cho Sales không xem giá vốn | Đã che |
| F241 | Không ai được báo trước việc khóa giá VAT 8% từ 01/01 | Chuông Quản trị/Ops có dòng nhắc |
| F232 | Ngày gửi tương lai: đại lý có bảng mới chờ hiệu lực biến mất, không giải thích | Có dòng nhắc + câu lỗi nêu ngày hiệu lực |
| F233 | So sánh giá "Tất cả tuyến" 3,2–4,3 s trên dữ liệu đủ 25 bảng | Giảm ~16–20%, kết quả giống hệt (một phần; phần còn lại cần đổi cấu trúc) |
| Còn lại | F231, F234–F236, F239, F242–F244: chữ trên màn, nút tỷ giá chỉ cho Quản trị/Ops, gợi ý chỉ tới màn người dùng có | Có test, đã kiểm trên Chrome |

- Dữ liệu thật (R118, R119): nạp lại 25 file, 40.549 giá, 0 sai, 0 sót, giống đêm trước; 154/154 giá bán = All-in × (1 + mức lời) (±1 đ), không có cấp giá ngược.
- `npm audit` BE 0, FE 0 lỗ hổng. Quét bí mật + tên thật trên toàn bộ thay đổi đêm nay: 0.

## 2. Deploy production

- 04:58 cổng `DEPLOY_CHECKLIST.md` **7/7 Đạt** → 04:59 push thường 6a69de2..**e4133db** lên main (fast-forward).
- Kết quả: CI xanh; **Docker đỏ** ở bước "Chạy" (`docker compose up --wait`, hỏng sau 17 s); Deploy tự bỏ qua vì Docker đỏ → production không đổi.
- 05:03 hoàn tác theo quy tắc: commit **b96e3d6** (cây file giống hệt 6a69de2) → CI, Docker, Deploy đều xanh.
- 05:06 kiểm chỉ đọc production: `/` 200, `/api/v1/health/readiness` 200 READY, API chưa đăng nhập 401.
- Nguyên nhân chưa rõ: log GitHub cần đăng nhập; máy em không có Docker. Chạy lại trên máy bản build sạch (DB trống): migrate, backend, frontend đều lên và không sập. Đêm nay không đổi Dockerfile, compose, cấu hình, schema. Có thể là lỗi chập chờn, chưa chứng minh được → N35.

## 3. Tài liệu hướng dẫn 2 vai

- `docs/huong-dan/` (commit cục bộ 9f4317a trên nhánh, chưa push): README, luong-tong-quan (6 luồng), phan-quyen (từ code), quan-tri/ (11 trang), sale/ (8 trang), phu-luc (giải nghĩa, câu hỏi thường gặp, 29 câu báo lỗi hay gặp + đủ 171 câu, các con số cố định), 35 ảnh đánh số, chụp bằng dữ liệu mẫu.
- `overnight/DOCS_COVERAGE.md`: màn ↔ trang ↔ ảnh; 785/1.537 chuỗi giao diện có nguyên văn trong tài liệu (51%, phần còn lại chủ yếu là nhãn cho trình đọc màn hình, câu ghép lỗi máy chủ đã có ở phụ lục).
- Đọc độc lập bằng subagent: 14 điểm, đã sửa cả 14; 2 điểm dẫn tới sửa app (F243, F244).

## 4. Chưa làm được / chứng minh còn yếu

- Chưa thử với AI thật (không có key trên máy thử). Các luồng AI chỉ kiểm bằng test và giả lập.
- Production: code đêm nay chưa lên (N35). Chỉ kiểm chỉ đọc (curl), không đăng nhập site thật.
- Chưa biết vì sao Docker đỏ (cần log GitHub).
- F233 mới giảm một phần thời gian So sánh giá; muốn nhanh hẳn phải đổi cách lưu dòng giá (FINDINGS F233).
- Còn NIT: R120 (mức lời theo tuyến nhận tên tuyến bất kỳ qua API), R123, R124.

## 5. Lệnh chạy lại

- Cổng như CI trên checkout sạch: `git archive <sha> | tar -x -C <thư mục trống>`, rồi BE `npm ci && npx prisma generate && tsc --noEmit && npm test && npm run build`, FE `npm ci && npm run typecheck && npm test && npm run build`.
- Đưa lại code đêm nay: trên main `git revert --no-edit b96e3d6` rồi push thường (CI/Docker/Deploy tự chạy). Hoàn tác: revert commit đó; hoặc trên VPS `sudo bash deploy/docker/k33.sh rollback`.
- Chạy máy thử: xem `overnight/RUNBOOK.md` mục "Đêm 26→27/12".
