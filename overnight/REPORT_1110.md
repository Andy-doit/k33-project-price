# Báo cáo bổ sung trưa 26/12/2026 (09:50 → 11:10)

Tiếp nối ca sáng (REPORT_1100.md), cùng nhánh `overnight/2026-12-26`. Anh/chị bảo "làm tiếp đi, hoàn thiện cho tôi" nên em chọn luôn N25 và N26 theo đúng đề xuất. Chỉ chạy trên máy (localhost). **Chưa gộp main, chưa deploy.**

## 0. Cần anh/chị quyết

| # | Việc | Hiện tại |
|---|---|---|
| Gộp nhánh | Nhánh hơn main 45 commit (tính cả các commit tài liệu), chưa vào main | Nên gộp lúc không ai dùng (VPS tự deploy) |
| N21–N24, tên miền, N20/D29, D16 | Như REPORT_0700 | Xem NOTES_FOR_OWNER.md |

N25 và N26 đã xong (mục 1).

## 1. Đã làm

| Mã | Việc | Kết quả |
|---|---|---|
| F224 (N25 chọn a) | Sao lưu nén | Bản sao lưu nhỏ khoảng 9 lần: DB 670 MB → 74–78 MB. 17 bản ≈ 1,3 GB thay vì ≈ 12 GB. Khôi phục nhận `.db.gz` và bản `.db` cũ, mất 20–30 s. Không đổi gì từ lần trước thì không sao lưu lại |
| F223 (N26 chọn b) | So sánh giá dài | Khi đủ 25 bảng: 1.351 lựa chọn. Nay hiện 100 rẻ nhất, có "Xem thêm 100", "Xem tất cả", "Thu gọn". DOM 78.000 → 7.931 phần tử, trình duyệt đứng 485 → 100 ms |
| F225, F227 | Nút **"Cho AI đọc cả N file"** ở màn Trợ lý | Cho mọi file nạp lúc chưa có key AI: ảnh/PDF và Excel đang chờ duyệt (CSV không qua AI). Chỉ hiện khi AI đã bật và có key. Đọc lần lượt, ảnh/PDF trước; nếu AI vẫn không đọc được (key sai, hết hạn mức) thì dừng, không gửi tiếp. Excel giữ câu đã trả lời, giá sửa tay nếu file ra đúng số cũ; chỗ không giữ được thì ghi rõ để sửa |
| F222 (R114) | 12 dòng "Đang tải…" ở màn nội bộ | Đã gắn role=status để trình đọc màn hình báo (kiểm bằng vitest và Chrome: thấy role=status lúc đang tải; chưa thử bằng trình đọc màn hình thật) |
| F226 | Test trang Bảng giá chập chờn khi máy bận | Cho thời gian chờ 20 s như test bên cạnh |

**Lúc có key AI thì làm gì:**
1. Vào "Cài đặt AI", lưu key.
2. Vào Trợ lý, bấm "Cho AI đọc cả N file": đọc cả ảnh/PDF lẫn Excel nạp lúc chưa có key.
3. Muốn đọc riêng một bảng: ảnh/PDF bấm "Cho AI đọc lại"; Excel vào Kiểm duyệt bấm "Đọc lại bằng AI".

## 2. Kiểm tra

- **Backend:** tsc 0 lỗi; `npm test` 259/12/139/138 và golden đạt (sau F224). Test sao lưu 6/6, chạy 3 lần.
- **Frontend:** tsc 0 lỗi; vitest 75 file / 287 test (chạy 4 luồng; lúc máy bận chạy mặc định có test ở màn khác quá giờ, chạy riêng thì qua); build OK. Test mới của F222, F223, F225, F227 đỏ trên code cũ; F224 có ca mtime lẻ dưới ms đỏ trước khi sửa.
- **Sao lưu, trên bản sao DB thật 670 MB:**
  - tạo bản trước cập nhật 21,9 s, RAM 82 MB;
  - giải nén ra giống từng byte;
  - khôi phục 30,9 s, số dòng bằng nhau.
- **Sao lưu, diễn tập Docker Linux:**
  - bản nén 78 MB;
  - khôi phục 21,8 s, được 25 bảng / 40.549 giá / 568.905 phụ phí / 1.016.977 dòng sheet;
  - kiểm toàn vẹn đạt.
- **Chrome:**
  - So sánh giá với tài khoản Sales TEST;
  - các màn nội bộ trên mạng chậm giả lập;
  - nút đọc cả loạt (Quản trị TEST, DB thử chưa có key): nút không hiện. Khi giả lập "đã có key" trong trình duyệt: chạy 1/6 → 3/6, rồi dừng đúng ở file giả lập lỗi; tiêu điểm đúng chỗ; console sạch; không lệnh đọc lại nào tới máy chủ.
- **Push:** nhánh tới 7b8e7f4, không force; main trên GitHub vẫn 5a4bad0.

## 3. Chưa làm / chứng minh còn yếu

- **F225, F227** chưa thử với AI thật: chỉ F22/F03 được gửi AI, và DB thử không có key. Đã thử bằng vitest và giả lập trong trình duyệt.
- **F224** chưa chạy trên VPS thật. Lúc sao lưu cần chỗ tạm bằng cỡ DB.
- **R115:** hộp xác nhận chung tạm hiện chữ "Đồng ý" trong lúc đang đóng. Có từ trước, nhỏ, để sau.
- **Giữ nguyên như REPORT_1100:** D35, D1, D6, D24, D31; chưa kiểm HTTPS thật và CI GitHub của nhánh.

## 4. Lệnh chạy lại

```bash
cd D:/work/freelance/k33/mvp-v1-overnight/frontend
npx vitest run test/ai-waiting-card.test.tsx test/compare-limit.test.tsx test/loading-status.test.tsx
cd ../backend && node --require ./test/support/isolate-env.js --test test/integration/db-backup.test.js   # cần build dist trước, tắt BE 3014
```
