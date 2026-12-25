# Báo cáo chạy đêm 25→26/12/2026 (đến 07:00)

Nhánh `overnight/2026-12-26` (worktree `D:\work\freelance\k33\mvp-v1-overnight`), tách từ `main` 5a4bad0. Chỉ chạy trên máy (localhost, dữ liệu thử `data/n1227`), kiểm bằng 25 file báo giá thật (gọi tắt F01–F25). **Chưa gộp main, chưa deploy**: gộp main là VPS tự deploy ngay.

## 0. Cần anh/chị quyết (app đang chạy theo mặc định an toàn; chi tiết trong NOTES_FOR_OWNER.md)

| # | Việc | Hiện tại | Em đề xuất |
|---|---|---|---|
| **N25 (gấp)** | Ổ VPS 35 GB. DB đủ 25 file khoảng 0,7 GB; giữ 17 bản sao lưu không nén khoảng 12 GB. Sau một lượt cập nhật đủ file nữa, DB khoảng 1,4 GB thì 17 bản khoảng 24 GB | Giữ nguyên. Ổ thiếu chỗ thì bỏ lượt sao lưu và ghi log, không làm đầy ổ. **Có thể mất sao lưu sau 1–2 tháng** | (a) Sao lưu nén (0,7 GB → 77 MB; phải đổi cả lệnh khôi phục và diễn tập lại), hoặc (b) giữ ít bản hơn, hoặc (c) tăng ổ |
| Gộp nhánh | 28 commit trên nhánh này | Chưa vào main | Gộp vào main lúc không ai dùng (VPS tự deploy, app khởi động lại khoảng 1 phút) |
| Tên miền | Đang chạy http theo IP | Chờ tên miền | Có tên miền thì chạy `k33.sh domain`. Đã diễn tập HTTPS trên máy; link cũ theo IP tự chuyển sang tên miền (F199) |
| N21 | Sao lưu ra ngoài VPS | Script có sẵn, chưa bật | Chọn nơi lưu (Drive / B2 / S3), có tự dọn bản cũ hay không |
| N22 | Báo khi app ngừng chạy | Workflow có sẵn | Đặt secret `UPTIME_URL` trên GitHub |
| N23 | SSH còn cho đăng nhập bằng mật khẩu | Lệnh `k33.sh ssh-key-only` có sẵn | Thêm khoá SSH rồi chạy lệnh đó |
| N24 | PR Dependabot hằng tuần | Sẽ tự mở | Gộp vào buổi tối, sau khi CI xanh |
| N20/D29, D16 và N1–N19 | Mục cũ, vẫn chờ | Không đổi | Xem NOTES_FOR_OWNER.md |

## 1. Kết quả

- **22 vòng**, mỗi vòng: rà theo skill BE/FE (mã rule trong FINDINGS.md) → kiểm từng nghi vấn → sửa từng đợt nhỏ → chạy test → nạp lại 25 file thật.
- **28 việc sửa** (F186–F215; F191 không phải lỗi, F195 là NIT để lại). Phần lớn lỗi code có test đỏ trước khi sửa; F201 (tốc độ) kiểm bằng đo trước/sau. Các việc vận hành (F189, F190, F192, F199, F200) được kiểm bằng cách chạy thật script hoặc container.
- **Việc quan trọng nhất trước khi chạy thật:**

| Mã | Lỗi | Sau khi sửa (đo trên dữ liệu thật) |
|---|---|---|
| F212 | Lưu file có danh sách mã ZIP dài (F08) giữ khoá ghi DB liền 21,5 s. Trong lúc đó đăng nhập hay trả lời câu hỏi phải chờ, có lượt báo lỗi | Khoá dài nhất 2,6 s; 70/70 lượt đăng nhập khi đọc lại F08 đều thành công. Đổi lại, đọc lại F08 lâu hơn: 62 → 80 s |
| F204 | DB bận thì trả lỗi 500 | Trả 503 "máy chủ đang bận" |
| F214, F215 | Lúc file vừa nạp còn đang lưu, màn hình báo "bị đứt" và vẫn cho bấm đọc lại | Chặn đọc lại (409). Màn hình hiện "Đang lưu…" và tự mở bảng khi lưu xong |
| F186 (D12) | Bảng giá đang dùng tải một lần 40.549 dòng (41 MB, 3–4 s) | Chia trang ở máy chủ: 0,1 MB, 0,6–0,8 s. So 176 cách lọc giữa cũ và mới: lệch 0 |
| F187 (D3/D10) | Màn Trợ lý gọi API riêng cho từng bảng chỉ để đếm câu hỏi | Gộp thành một lần đếm |
| F188 (D2) | CSP chưa chặn script lạ | Đã chặn; đi hết các màn không có vi phạm |
| F196, F197 | Sau khi deploy, app không tự kết nối lại | Tự kết nối lại sau khoảng 6 s; thông báo lỗi đọc được cho trình đọc màn hình |
| F198 | Một phần kết nối DB chỉ chờ khoá 5 s | Mọi kết nối chờ 10 s |
| F211 | Phải tải hết file trên 25 MB lên mới biết là quá cỡ | Chặn ngay trên trình duyệt |
| F205, F206 | CSV: bỏ qua dòng ghi chú PPXD/VAT; không đọc được CSV phân cách bằng tab | Đọc được cả hai |
| Còn lại | Bàn phím và tiêu điểm (F193, F194, F202, F203, F209); thanh dính chồng nhau (F207, F208); cảnh báo uptime sai (F200); giới hạn giờ gọi AI (F210); ghim image Docker (F192) | Có test, đã kiểm trên Chrome |

- **Nạp file thật:** 13 vòng (n27a–n27m), vòng cuối chạy trên code cuối 3c3cd70.

| Kiểm tra | Kết quả mọi vòng |
|---|---|
| File đọc xong | 18 Excel + F22 SUCCESS; 6 ảnh/PDF báo "chưa có AI", không có giá giả |
| So với vòng trước | 40.549 giá, khác 0, lệch ô gốc 0, thiếu ô 0 |
| Câu hỏi còn mở | 1.660 |
| Dữ liệu | Không có dòng mồ côi |
| Nạp lại F07 | Bị chặn là trùng; vẫn 25 phiếu |
| Phụ phí / dòng sheet | 568.905 / 1.016.977, không đổi sau khi đọc lại |

- **AI:** chỉ gửi AI#1 (F22) và AI#2 (F03). Vòng 16 và 17 gọi thật: F03 khớp 34/34 dòng với bản đã đối chiếu tay; F22 có 1.617 giá, 110 phụ phí AI gợi ý đang giữ. Vòng 21 dùng lại cache, không có lượt gọi mới.
- **Docker** (vòng 12): nạp cùng lúc 25 file. Backend dùng cao nhất 1,6 / 2,5 GB, không bị khởi động lại; số liệu bằng lúc chạy trên máy.

## 2. Commit và nhánh

- 28 commit, từ 9d76e3c (D12) đến 3c3cd70 (F215), đã push nhánh `overnight/2026-12-26` (không force). Main vẫn ở 5a4bad0.
- Tài liệu: STATE.md (mục MỚI NHẤT), LOG.md, FINDINGS.md, NOTES_FOR_OWNER.md (N21–N25), RUNBOOK.md, báo cáo này.
- Kiểm tra cuối trên code cuối:
  - Backend: tsc 0 lỗi; `npm test` 257/12/139/135 và golden đạt.
  - Frontend: tsc 0 lỗi; vitest 71 file / 261 test; build OK.

## 3. Chưa làm được (có lý do trong FINDINGS.md)

- **D32:** "Tạo bản chỉnh sửa" với F08 giữ khoá liền 29 s; có 1/26 lượt đăng nhập bị 503. Sửa giống F212 nhưng phải đổi nhiều; để làm ban ngày.
- **Màn "2. Xem giá" với sheet lớn:** khoảng 1,4 s khi giả lập máy yếu (4x). Đã sửa phần định dạng tiền (F201); phần còn lại là style/layout bảng lớn.
- **CSV có cân dạng khoảng ("0.5-1"):** vẫn báo "không đọc được" (an toàn), vì muốn đọc thì phải đoán giá theo kg hay theo lô.
- **Nợ cũ còn lại:** D1 (component lớn), D6 (lưu phiếu chưa có khoá idempotency), D31, R112 (2 câu báo lỗi tiếng Anh của framework), F195.
- **Chưa kiểm** trên VPS thật, với HTTPS thật và với CI GitHub của nhánh (không SSH, không đăng nhập trang thật).

## 4. Chứng minh còn yếu

- **F212:** số đo khoá ghi lấy trên Windows (ổ máy này), chưa đo trên VPS Linux. Test khoá ghi so theo tỉ lệ thời gian (< 50%), nên máy CI chậm có thể làm test chập chờn.
- **AI:** vòng AI cuối dùng cache; lượt gọi thật gần nhất là vòng 16–17 (trước F212). Phần F212 sửa không chạm vào phần đọc AI.
- **HTTPS:** mới diễn tập bằng chứng chỉ nội bộ của Caddy (k33.localhost), chưa dùng Let's Encrypt thật. Docker chạy trên ổ gắn từ Windows (chậm hơn VPS).
- **N25:** số GB còn trống trên VPS là em ước, chưa đo.
- **F215:** mới kiểm trên Chrome bản máy tính.

## 5. Lệnh chạy lại

```bash
cd D:/work/freelance/k33/mvp-v1-overnight            # nhánh overnight/2026-12-26
cd backend && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npm test   # tắt BE 3014 trước
cd ../frontend && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npx vitest run
cd ../backend && node --require ./test/support/isolate-env.js --test test/integration/ingest-lock.test.js   # riêng F212/F214/F215
# Nạp 25 file + đối chiếu: xem RUNBOOK.md mục "Đêm 25→26/12" (script nằm trong scratchpad, ngoài repo)
```
