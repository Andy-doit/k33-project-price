# Báo cáo ca sáng 26/12/2026 (05:45 → 11:00)

Tiếp nối chạy đêm (REPORT_0700.md), cùng nhánh `overnight/2026-12-26`. Chỉ chạy trên máy (localhost), kiểm bằng 25 file báo giá thật (gọi tắt F01–F25) và một bản sao DB thử. **Chưa gộp main, chưa deploy.**

## 0. Cần anh/chị quyết

| # | Việc | Hiện tại | Em đề xuất |
|---|---|---|---|
| **N25 (gấp)** | Sao lưu có thể làm đầy ổ VPS 35 GB sau 1–2 tháng | Giữ nguyên. Ổ thiếu chỗ thì bỏ lượt sao lưu và ghi log | Sao lưu nén (0,7 GB → 77 MB) |
| **N26 (mới)** | Bảng "So sánh giá" có tới 595 dòng khi đủ 25 bảng đang dùng; vẽ một lần làm trình duyệt đứng khoảng 0,3 s × 2 | Giữ nguyên giao diện | Hiện 100 dòng rẻ nhất + "Xem thêm" |
| Gộp nhánh | Nhánh có 28 commit của đêm + 1 commit tài liệu + 6 commit sửa sáng nay (+ tài liệu ca sáng) | Chưa vào main | Gộp lúc không ai dùng (VPS tự deploy) |
| N21–N24, tên miền, N20/D29, D16 | Như REPORT_0700 | Không đổi | Xem NOTES_FOR_OWNER.md |

## 1. Kết quả ca sáng

| Mã | Lỗi | Sau khi sửa (đo trên dữ liệu thật) |
|---|---|---|
| F217 | **So sánh giá có nhập ZIP chậm 8–48 s** khi đủ 25 bảng đang dùng (không ZIP: 0,5–2,5 s). Mỗi dịch vụ tra lại danh sách vùng xa của cả đại lý (278 dịch vụ × 3 truy vấn) | Mỗi bảng chỉ tra một lần. 17 ca ZIP: kết quả giống hệt trước khi sửa (2.800 lựa chọn); chậm nhất 47,9 → 3,1 s. Trên Chrome, tuyến UK có ZIP mất 2,2 s |
| F216 (D32) | "Tạo bản chỉnh sửa" bảng lớn giữ khoá DB liền 29 s; có lượt đăng nhập bị 503 | Khoá dài nhất 3,1 s; 64/64 lượt đăng nhập thành công. Bản chép giống bản gốc từng dòng (4.399 giá / 115.166 phụ phí / 212.765 dòng sheet); không để lại dòng mồ côi |
| F218 (R112) | 2 câu báo lỗi tiếng Anh của framework | Đổi sang tiếng Việt |
| F219 (F195) | Bấm "Xem thêm" lần cuối làm tiêu điểm rơi về đầu trang | Tiêu điểm sang điểm vừa hiện |
| F220, F221 | Trang link báo giá và cổng khách: lúc "Đang mở / Đang tải" trình đọc màn hình không báo gì | Báo được (role=status); Chrome thấy đúng lúc tải |

- **Test mới:** mỗi lỗi có test đỏ trên code cũ, xanh trên code mới (ingest-lock +2, priority-fixes +1, http-hardening +1, vitest +4).
- **Nạp file thật:** 2 vòng, n27n (sau F217) và n27o (bản build cuối của backend, có F216–F219). Cả hai vòng giống hệt nhau:
  - 18 Excel + F22 đọc xong; 6 ảnh/PDF báo "chưa có AI";
  - 40.549 giá; so với vòng trước khác 0, lệch 0, thiếu 0; 1.660 câu hỏi còn mở;
  - 0 dòng mồ côi; nạp lại file đã có bị chặn là trùng; log 0 lỗi.
- **Sales "Tạo phiếu" có ZIP** (3 vùng, 5 phiếu TEST trên bản sao DB): 128–146 ms, giá bán trùng giá ở So sánh.
- **Rà thêm, không phải lỗi:**
  - log container đã giới hạn dung lượng;
  - phiên đăng nhập hết hạn được tự dọn;
  - nút "Tạo phiếu" đã khoá khi đang lưu (D6 giữ hoãn).

## 2. Commit và nhánh

- Ca sáng: db9b7f8 (F216), 780dee7 (F217), 9726429 (F218), 165a83a (F219), bb60d42 (F220), 0bec70a (F221) + commit tài liệu. Đã push nhánh `overnight/2026-12-26` (không force). Main trên GitHub vẫn ở 5a4bad0.
- Kiểm tra cuối:
  - Backend: tsc 0 lỗi; `npm test` 258/12/139/138 và golden đạt (F220/F221 chỉ đổi frontend).
  - Frontend: tsc 0 lỗi; vitest 72 file / 265 test; build OK.

## 3. Chưa làm được

- **D34 / N26:** bảng so sánh dài, chờ anh/chị chọn cách hiện.
- **Màn "2. Xem giá" với sheet lớn:** khoảng 1,4 s trên máy yếu (giả lập 4x).
- **D35:** máy chủ tắt đúng lúc "Tạo bản chỉnh sửa" thì còn bản chép dở. Không ảnh hưởng giá, chỉ tốn chỗ; chưa tự dọn vì sẽ phải xoá dữ liệu lúc khởi động.
- **R114:** khoảng 7 dòng "Đang tải…" ở màn nội bộ chưa báo cho trình đọc màn hình.
- **Nợ cũ còn lại:** D1 (component lớn), D6, D24 (cân dạng khoảng trong CSV), D31.
- **Chưa kiểm** trên VPS thật, với HTTPS thật và CI GitHub của nhánh.

## 4. Chứng minh còn yếu

- **F217:** đo trên bản sao DB, trong đó mọi phụ phí chờ duyệt đều được coi là đang dùng (chỉ để đo, gần với lúc đã kích hoạt hết). Thực tế có thể ít dòng hơn, nên nhanh hơn.
- **F216 và F217:** số đo lấy trên Windows, chưa đo trên VPS.
- **F219:** lần bấm "Xem thêm" cuối mới chỉ thử bằng vitest. Trên dữ liệu thật, màn hội thoại không mở được sheet có hơn 20 điểm nên xem; Chrome chỉ kiểm phần mở danh sách.
- **F221:** phần "Đang mở báo giá…" trong cổng khách chỉ thử bằng vitest (DB thử chưa có phiếu cho khách); phần "Đang tải…" đã thấy trên Chrome.

## 5. Lệnh chạy lại

```bash
cd D:/work/freelance/k33/mvp-v1-overnight            # nhánh overnight/2026-12-26
cd backend && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npm test   # tắt BE 3014 trước
cd ../frontend && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npx vitest run
cd ../backend && node --require ./test/support/isolate-env.js --test test/integration/ingest-lock.test.js   # F212/F214/F215/F216
node --require ./test/support/isolate-env.js --test --test-name-pattern=F217 test/integration/priority-fixes.test.js
```
