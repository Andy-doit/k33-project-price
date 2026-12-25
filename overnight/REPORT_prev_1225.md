# Báo cáo chạy đêm 24–25/12/2026 (đến 07:00)

Nhánh `overnight/2026-12-25` (worktree `D:\work\freelance\k33\mvp-v1-overnight`), tách từ `main` d48927e. Chỉ chạy trên máy (localhost, dữ liệu thử `data/n1225`). **Không merge, không deploy.**

## 0. Cần anh/chị quyết (app đang chạy theo mặc định an toàn; chi tiết trong NOTES_FOR_OWNER.md)

| # | Việc | Hiện tại | Em đề xuất |
|---|---|---|---|
| N19 | Máy chủ chưa hỏi lại khi giá sửa tay lệch ×10 | Màn hình đã hỏi (F156), API chưa | Thêm 409 "xác nhận lại" ở máy chủ |
| N15, N20 | Số rất nhỏ trong cột giá Excel bị bỏ không báo (D25); CSV nhận giá 99,5 đ (D29) | Chưa đổi | Thêm câu hỏi chặn duyệt, không bỏ dữ liệu |
| N17 | Ảnh ghi "Min 1kg" → mốc 1–1 kg (D26) | Hàng nhẹ bị chặn chờ trả lời | Đọc thành cân tối thiểu, vẫn hỏi lại |
| N1 | Ai được sửa thẳng VAT/PPXD trên bảng đang dùng | Chưa làm (tính năng mới) | Ops + Quản trị |
| N2 | 5 ảnh F04, F15–F18 chưa gửi AI | "Chưa đọc được giá", 0 giá giả | Cho gửi khi cần dùng |
| N8, N18 | Giờ tạo bản ghi, mã bảng; cập nhật DB bằng `db push` | Giữ cho giai đoạn dùng thử | Chuyển `prisma migrate` trước khi chạy thật |
| N4, N10, N16 | Bảng hẹn ngày gặp bản sửa / hai bảng hẹn cùng ngày / giữ song song bảng cũ | Bản hẹn sau thay bản trước; có "giữ song song" | Xác nhận |
| N5, N7, N11 | Cân "1.200"; "$" đứng một mình; giá ngoại tệ "4.125" | Không đoán (bắt gõ lại / để ô chưa đọc); "$" = USD | Giữ, xác nhận "$" |
| N3, N6, N9, N12, N13, N14 | CSP; tìm nhanh không có cân; vùng theo đối tác; tên người duyệt; RAM VPS; nạp lại file đã từ chối | Xem NOTES | Xem NOTES |
| D1–D27, D29–D31 (trừ D28 đã sửa) | Việc hoãn (D1–D15 từ đêm trước; một số đã gắn với N ở trên; lý do từng mục ở FINDINGS.md) | Chưa đổi | Gom theo đợt khi đụng màn/API |

## 1. Kết quả

- **34 vòng** từ 17:18: rà theo skill BE/FE → kiểm từng nghi vấn → sửa ≤ 5 lỗi/đợt → chạy kiểm tra → khôi phục snapshot → nạp lại 25 file → so với ô gốc và vòng trước → kiểm nạp lặp. Vòng 33 không nạp lại toàn bộ, thay bằng kiểm nạp lặp cả 25 file (R78). Sau vòng 34 chỉ có F162 (form quản trị, chỉ FE). Phần máy chủ không đổi từ F157, nên vòng 34 vẫn là vòng nạp trên code cuối.
- **Đêm nay:**
  - **55 lỗi sửa** (F108–F162), mỗi lỗi có test đỏ trước khi sửa.
  - **101 lần rà/kiểm sâu** (R11–R111): đạt, không phải lỗi, hoặc xác nhận lỗi đã hoãn (R100 → D19).
  - **15 việc hoãn** có lý do (D16–D31, trừ D28 đã sửa thành F151).
  - Mã rule tra trong `audit-checklist.md` của be-audit (BE-*, BR-*) và các skill be-auth, fe-ux, fe-a11y, fe-clean, fe-sec, fe-perf, fe-i18n, fe-pwa, fe-data, be-ai.
- **Sửa nặng nhất:**
  - F116/F117: giá ngoại tệ 3 số lẻ bị đọc ×1000.
  - F151: duyệt phụ phí chen giữa lúc duyệt bảng.
  - F154: hàng đợi mất lời hỏi đại lý khi nạp > 20 file.
  - F156/F159: ô tiền/số kiện đọc "4.125"/"1.000" sai.
  - F157: giá gồm PPXD lúc nạp bỏ qua % có sẵn (tiềm ẩn).
- **Kiểm cuối (code cuối):** 06:20–06:25 chạy lại một lần, tất cả đạt. Backend: tsc 0 lỗi, `npm test` đạt hết (0 fail, kèm golden benchmark), build OK. Frontend: tsc 0 lỗi, vitest 59 file / 217 test đạt, build OK. Test của F157–F162 chạy lại riêng: 15/15 đạt.

| File | Đường đọc | Vòng cuối (34) | So sánh |
|---|---|---|---|
| 18 file Excel (F01, F02, F05–F14, F19–F21, F23–F25) | Excel, không AI | SUCCESS 18/18, 38.932 giá | 0 lệch giá, 0 ô thiếu so với ô gốc; 0 khác vòng 32 |
| F22 (AI#1) | Excel + AI rà ghi chú | SUCCESS, 230 giây, 1.617 giá | 1.617/1.617 ô giống bộ đọc không AI |
| F03 (AI#2, ảnh) | AI đọc ảnh | SUCCESS, 40 giây, 34 giá | 34/34 giống vòng 32 (vòng 32 đã so từng ô với ảnh) |
| F04, F15–F18 (ảnh) | AI tắt | "chưa đọc được giá", 0 giá giả | Chưa gửi AI (N2) |

- **Tổng vòng 34:** 25 phiếu, 40.583 giá; 0 bản ghi mồ côi; AI 1 lần gọi mỗi file, log 0 lỗi.
- **Nạp lặp:** mỗi lần thử là 2 lần nạp cùng lúc + 1 lần chọn đại lý khác. Kết quả: cùng job, báo trùng, không thêm phiếu.
  - Các vòng 29, 30, 31, 32, 34 thử lần lượt F03, F05, F06, F03, F22.
  - Cả 25 file: sau vòng 32 (R78, 25/25) và lặp lại trên dữ liệu vòng 34 (R90, 75/75 lần báo trùng, DB không đổi).
- **Kiểm sâu:**
  - File: sai loại, hỏng, có mật khẩu, công thức chưa tính, sheet ẩn; CSV kiểu Excel Việt; CSV có BOM + CRLF (R99); PDF hợp lệ/cắt cụt khi AI tắt (R85, PDF hỏng chỉ lộ khi AI đọc, chưa thử).
  - Tên: tên đại lý lạ; cùng tên đại lý mới viết khác nhau nạp cùng lúc (R84); cùng tên file nhưng nội dung mới (R86); tên file 240 ký tự có dấu tổ hợp + emoji (R79).
  - Nạp đồng thời: 25 file cùng lúc; cùng file qua 2 đường.
  - Khối lượng: danh sách 297 câu hỏi; file TEST 80.000 giá; Excel TEST 150 sheet (R87).
  - Sự cố: tắt máy chủ giữa lúc đọc, hàng đợi tự đọc tiếp (R76).

## 2. Commit và nhánh

- `d48927e..overnight/2026-12-25`: 169 commit, mỗi lỗi một commit (mã F trong FINDINGS.md).
- Đã push thường (không force) lên origin của dự án; `main` không đụng. Muốn dùng thì mở PR, chờ CI rồi gộp.
- Hoàn tác:
  - 1 lần thử sửa D29 làm đỏ test cũ F76 → hoàn tác trước khi commit; không có commit nào bị revert.
  - 06:30 không còn thay đổi code nào chưa kiểm hay chưa commit → không phải hoàn tác gì.
- Quét bí mật toàn bộ `overnight/` (435 file, gồm cả log không commit): 0 key/token/cookie phiên. Không mở file `.env`.
- Che tên:
  - Lần quét cuối thấy 3 dòng thêm đêm nay có mã đại lý. Các mã này vốn có trong danh mục đại lý ở mã nguồn.
  - Đã thay bằng bí danh. Bản cũ vẫn trong lịch sử commit vì không được force-push.
  - `overnight/evidence/iter-*` của các đêm trước (đã có trên main) còn tên đại lý.

## 3. Chưa làm được / cần anh/chị

- Các mục ở §0. Ảnh F04, F15–F18 chưa đọc (chờ cho gửi AI).
- 1.669 câu hỏi mở trên 25 bảng thật cần thông tin của đại lý; em không tự trả lời. Duyệt/áp dụng chỉ đi thử trên bảng TEST.

## 4. Chỗ chứng minh còn yếu

- **Chỉ có test / dữ liệu TEST, không có ca thật:**
  - Tiềm ẩn (dữ liệu thật không có ca này): F124, F129, F132, F133, F145, F146, F148, F149, F157.
  - Chỉ có test: F110, F111, F125, F126, F139.
  - File TEST: F153, F154.
  - Test kèm đi thử API/trình duyệt với dữ liệu TEST: F115, F118, F141, F143, F150, F155, F156, F158–F162.
  - F151: cuộc đua chỉ dựng được bằng test vá hàm.
- **R46:** vùng của giá khớp tiêu đề cột gốc 93% bằng so tự động; 7% còn lại chỉ xem mẫu tay.
- **R39:** 2.421/2.421 phụ phí có số trong chữ gốc hoặc đã có cảnh báo, nhưng một phần ghi chú do chính bộ đọc ghi nên bằng chứng chỉ ở mức vừa.
- **AI:** mỗi file 1 lần gọi mỗi vòng AI (vòng 17, 22, 32, 34); chưa đo độ ổn định giữa nhiều lần gọi. PDF hỏng khi AI bật chưa thử (R85).

## 5. Chạy lại và khôi phục

- **BE** (trong `backend/`):
  - `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`
  - `npm test`
  - `node node_modules/@nestjs/cli/bin/nest.js build`
- **FE** (trong `frontend/`):
  - `npx tsc --noEmit -p tsconfig.json`
  - `npx vitest run`
  - `NEXT_DIST_DIR=.next-n25 BACKEND_URL=http://127.0.0.1:3014 npx next build`, xong thì `git checkout next-env.d.ts tsconfig.json`.
- **Chạy app:**
  - Backend: `cd backend && PORT=3014 node scripts/demo.js --dir=n1225`
  - Frontend: `cd frontend && NEXT_DIST_DIR=.next-n25 BACKEND_URL=http://127.0.0.1:3014 npx next start -H 127.0.0.1 -p 3015`
  - AI chỉ bật khi cần: thêm `--ai` và `K33_ENV_FILE=<file .env của backend>`; app tự đọc key.
- **Khôi phục dữ liệu thử:**
  - Tắt backend, rồi `rm -rf data/n1225 && cp -r data/n1225-snap data/n1225`.
  - Kết quả mong đợi: 0 phiếu / 0 bảng / 0 giá / 3 tài khoản; phải đăng nhập lại.
  - Đã thử lúc 06:2x: trước 35 phiếu / 35 bảng / 42.842 giá / 3 tài khoản → sau 0/0/0/3, 0 phiên. Bộ nhớ AI vòng 34 giữ riêng ở `data/n1225-aicache-it34`.
  - DB thật `data/k33_pricing.db` không bị đụng.
- **Tài liệu kèm:**
  - Từng bước: `overnight/RUNBOOK.md`.
  - Mã file F01–F25 + sha256: `overnight/upload-manifest.csv`.
