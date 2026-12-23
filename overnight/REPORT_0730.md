# Báo cáo chạy đêm 23–24/12/2026 (đến 07:30)

Nhánh `overnight/2026-12-24` (worktree `D:\work\freelance\k33\mvp-v1-overnight`), tách từ `main` 66f93cf. Chỉ chạy trên máy (localhost). **Không merge, không deploy.** Push: xem §2.

## 0. Cần anh/chị quyết (app đang chạy theo mặc định an toàn, chi tiết trong NOTES_FOR_OWNER.md)

| # | Việc | Mặc định đêm nay | Em đề xuất |
|---|---|---|---|
| N1 | Ai được sửa thẳng VAT/PPXD trên bảng đang dùng (2 lớp gốc / all-in) | Chưa làm (tính năng mới) | Ops + Quản trị; nửa – 1 ngày |
| N2 | 5 ảnh còn lại chưa gửi AI | Giữ "chưa đọc được giá", không sinh giá giả | Cho gửi khi cần dùng các bảng đó |
| N3 | CSP chưa có `script-src` | Giữ như cũ | Làm cùng đợt cấu hình VPS/HTTPS |
| N4 | Bảng hẹn ngày gặp bản sửa áp dụng sau | Bản sửa tự dùng tới hôm trước ngày hẹn | Xác nhận; nếu cần thì thêm nút "huỷ hẹn" |
| N5 | Cân viết "1.200" | Không đọc, nhắc gõ 1200 hoặc 1,2 | Giữ như đêm nay |
| N6 | Câu tìm nhanh không có cân → tự lấy 2 kg (D11) | Chưa đổi, tóm tắt có ghi "Cân: 2 kg" | Không tính giá, hỏi lại cân |
| N7 | "$" đứng một mình trong ghi chú phụ phí | Hiểu là USD như mọi chỗ khác | Xác nhận; 7 mục ở sheet chỉ có AUD |
| D5 / D8 | Tên NCC của lượt nạp lỗi còn trong danh sách chọn; bảng chỉ ghi "ZONE 1…" không có danh sách nước | Chưa đổi | Cần chốt cách hiển thị / thêm cảnh báo |
| D6 / D9 / D12 | Lưu phiếu chưa có khoá chống gửi đôi; cộng % lệch 1 đ do số thực; danh sách giá đang dùng không giới hạn số dòng | Chưa đổi (đổi API hoặc giá đã lưu) | Làm cùng một đợt, chạy lại golden |
| N8 (D13 / D15) | Mã BAT-/RCP- theo giờ UTC; dòng giá, phụ phí, vùng và dữ liệu cũ còn giờ tạo ghi chữ "CURRENT_TIMESTAMP" | F107 chỉ sửa lượt nạp, file và bảng nháp | Một migration sửa mặc định + dữ liệu cũ, làm trước khi lên VPS |
| N9 (D14) | Bảng vùng chưa lọc được theo đối tác | Chưa đổi | Thêm cột đối tác khi đụng màn vùng |

## 1. Kết quả

- **9 vòng** (rà → sửa → khôi phục snapshot → nạp lại toàn bộ file thật → kiểm từng file với ô gốc và với vòng trước). Vòng 8 và 9 thêm kiểm sâu: đi hết luồng tới bảng đang dùng trên file thật F01 (trả lời TEST) → so giá đúng tay tính ở 4 mốc cân → Sales tạo phiếu → bản chỉnh sửa v2 thay v1 không nhân đôi giá.
- **Lỗi:** 36 lỗi tìm và sửa (F72–F107), mỗi lỗi có test đỏ trước khi sửa; 10 nghi vấn kiểm ra không phải lỗi (R1–R10); 15 việc hoãn có lý do (D1–D15). Nặng nhất: F79 (tên NCC dài bị gộp mã), F87 (bảng hẹn ngày), F93/F95/F97 (đọc số kiểu Việt: 8,5% thành 85%, 120.000 đ thành 120, 1.200 kg thành 1,2 kg), F99 (phụ phí "$" không quy đổi được), F100–F102 (tên người duyệt PPXD bịa, thay nhầm quy tắc, PPXD 850%), F104 (Sales thấy "Chưa gồm PPXD" cạnh giá đã cộng PPXD), F107 (giờ tạo bảng lưu chữ "CURRENT_TIMESTAMP", danh sách sắp ngẫu nhiên).
- **Kiểm cuối (code cuối):** BE typecheck sạch, test 222/12/117/112 + golden qua; FE typecheck sạch, vitest 49 file / 182 test qua, `next build` qua; reader-check 19 file / 40.549 giá khớp ô gốc; mỗi sửa giao diện đã đi lại trên trình duyệt (localhost), console sạch.

| File | Đường đọc | Kết quả | Ghi chú |
|---|---|---|---|
| 18 file Excel (F01, F02, F05–F14, F19–F21, F23–F25) | Excel, không AI | đạt cả 9 vòng; vòng 9: 38.932 giá, lệch ô gốc 0, ô thiếu 0, 0 khác vòng 8, 0 bản ghi mồ côi | idempotency đúng trên F09, F13, F20, F21, F25 (nạp lặp, nạp cùng lúc, chọn NCC khác) |
| F22 (AI#1) | Excel + AI rà ghi chú | đạt (vòng 1) | không gửi lại: không sửa nào đụng đường đọc AI |
| F03 (AI#2, ảnh) | AI đọc ảnh | đạt (vòng 1 và 3) | vòng 4–9 nạp khi AI tắt: báo "chưa đọc được", 0 giá |
| F04, F15–F18 (ảnh) | AI tắt | đúng: "chưa đọc được giá", 0 giá giả | chưa được gửi AI (N2) |

AI: chỉ 2 file được gửi, đúng như cho phép. AI#1 (F22, Excel) vòng 1: 1.617/1.617 giá khớp ô gốc, AI không đổi VAT/PPXD, ~$0,20. AI#2 (F03, ảnh) vòng 1 và vòng 3: 34/34 giá so từng ô với ảnh, VAT/PPXD không ghi % thì hỏi, không tự điền, ~$0,02 mỗi lần. Không lỗi quota.

## 2. Commit và nhánh

- `git log --oneline main..overnight/2026-12-24`: 67 commit (sửa lỗi + sổ ghi đêm + báo cáo). Mỗi lỗi một commit, ghi mã F trong FINDINGS.md.
- Push: nhánh `overnight/2026-12-24` push thường (không force) lên origin, repo của dự án. `main` không đụng. Muốn dùng thì mở PR từ nhánh này, CI chạy rồi mới gộp.

## 3. Chưa làm được / cần anh/chị

- Các mục ở §0. Ảnh F04, F15–F18 chưa đọc (chờ cho gửi AI).
- Đi hết luồng tới "đang dùng" chỉ làm trên 1 file thật (F01) với câu trả lời TEST; các file khác còn 5–116 câu phải trả lời bằng thông tin của đại lý, em không tự trả lời (không đoán).

## 4. Chỗ chứng minh còn yếu

- AI chỉ kiểm trên 2 file, không chạy lại sau vòng 3 (không bản sửa nào đụng đường đọc AI sau đó).
- "Min 1kg" trên ảnh F03 lưu thành mốc 1–1 kg, chưa có ô cân tối thiểu riêng.
- D4: câu theo sheet không còn hiện ở màn Trợ lý sau khi áp dụng (có trong biên bản tải về).
- F87: hai bảng hẹn **cùng một ngày** vẫn có thể cùng dùng.
- F93 thanh sửa hàng loạt và F99 câu tỷ giá: chỉ kiểm bằng test/DB, chưa thấy trên màn.
- Dữ liệu nạp trước F99 còn mục "$": cần "Đọc lại file" hoặc chọn lại tiền tệ.
- F107 chỉ sửa giờ tạo của lượt nạp, file và bảng nháp; các bảng khác chờ migration (N8).
- Idempotency mỗi vòng chỉ kiểm 1 file (F09, F13, F20, F21, F25 qua các vòng), không phải cả 18.
- F104: màn bảng giá của Ops vẫn ghi nhãn PPXD gốc (đúng ý: Ops xem lớp gốc), chỉ màn so giá của Sales đổi nhãn.
- Một lần chạy test FE ra 2 test hỏng ngay sau khi chạy test BE (máy nặng); chạy lại 2 lần đều 181/181. Chưa tìm ra test nào chập chờn.

## 5. Chạy lại và khôi phục

- BE (trong `backend/`): `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`, `npm test`, `npm run reader:check -- "D:/work/freelance/k33/mvp-v1/tn"`.
- FE (trong `frontend/`): `npx tsc --noEmit -p tsconfig.json`, `npx vitest run`, `BACKEND_URL=http://127.0.0.1:3014 NEXT_DIST_DIR=.next-n24 npx next build` (xong thì `git checkout next-env.d.ts tsconfig.json`).
- Chạy app thử: `cd backend && PORT=3014 node scripts/demo.js --dir=n1224`; `cd frontend && NEXT_DIST_DIR=.next-n24 BACKEND_URL=http://127.0.0.1:3014 npx next start -H 127.0.0.1 -p 3015`.
- Khôi phục dữ liệu thử: tắt backend, rồi `rm -rf data/n1224 && cp -r data/n1224-snap data/n1224` (trong worktree). Phiên đăng nhập mất, đăng nhập lại. DB thật `data/k33_pricing.db` không bị đụng.
