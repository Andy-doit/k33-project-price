# UPLOAD_RESULTS — đêm 24/12/2026

Mã file F01–F25 theo `upload-manifest.csv` (chỉ mã + sha256; bảng tên thật để ngoài repo). Không ghi giá thật.

Cách kiểm mỗi file Excel: nạp qua `POST /api/v1/intake/uploads` (đường giao diện dùng, qua proxy FE, tài khoản Ops) → chờ đọc xong → đọc DB chỉ đọc:
- đúng 1 phiếu nhận file theo sha256, đúng 1 bảng đang dùng;
- số giá theo từng sheet = mốc `tn/reader-baseline.json`;
- từng giá đã lưu so với ô gốc trong file (đọc thẳng XML, không qua bộ đọc của app);
- không có dòng/bảng mồ côi.

## Vòng 1 (23/12 22:58 – 23:10), AI tắt

| file | sha256 (12 ký tự) | đường | kết quả | giá lưu / mốc | sheet lệch | giá lệch ô gốc | ô không thấy | tiền tệ | câu hỏi mở | chọn NCC tay | giây |
|---|---|---|---|---|---|---|---|---|---|---|---|
| F01 | 1066a102605b | Excel (không AI) | pass | 88 / 88 | 0 | 0 | 0 | VND | 6 | không | 2 |
| F02 | 409a803b7405 | Excel (không AI) | pass | 1501 / 1501 | 0 | 0 | 0 | VND | 55 | không | 13 |
| F05 | 186c71d75458 | Excel (không AI) | pass | 132 / 132 | 0 | 0 | 0 | VND | 50 | không | 1 |
| F06 | d392852e362e | Excel (không AI) | pass | 6739 / 6739 | 0 | 0 | 0 | VND | 227 | không | 43 |
| F07 | d5855a4bc99b | Excel (không AI) | pass | 4084 / 4084 | 0 | 0 | 0 | VND/AUD/UNKNOWN | 98 | không | 52 |
| F08 | 4e143589cdb8 | Excel (không AI) | pass | 4399 / 4399 | 0 | 0 | 0 | VND/AUD/UNKNOWN | 136 | không | 80 |
| F09 | 671dd750b876 | Excel (không AI) | pass | 2164 / 2164 | 0 | 0 | 0 | VND | 77 | không | 36 |
| F10 | 6583592b49ad | Excel (không AI) | pass | 1637 / 1637 | 0 | 0 | 0 | VND/EUR/UNKNOWN/AUD | 100 | không | 34 |
| F11 | 7290b3230c55 | Excel (không AI) | pass | 1019 / 1019 | 0 | 0 | 0 | VND | 63 | không | 28 |
| F12 | fac679e04544 | Excel (không AI) | pass | 125 / 125 | 0 | 0 | 0 | UNKNOWN/USD/VND/EUR | 21 | không | 6 |
| F13 | cdb1a8ddde22 | Excel (không AI) | pass | 580 / 580 | 0 | 0 | 0 | VND | 44 | không | 5 |
| F14 | 9b22d2875883 | Excel (không AI) | pass | 7122 / 7122 | 0 | 0 | 0 | VND | 182 | có | 7 |
| F19 | b4411e7950a1 | Excel (không AI) | pass | 4158 / 4158 | 0 | 0 | 0 | VND/USD/AUD/UNKNOWN | 298 | không | 108 |
| F20 | f2ae8097d390 | Excel (không AI) | pass | 120 / 120 | 0 | 0 | 0 | VND | 6 | không | 1 |
| F21 | f9ff7f0a575f | Excel (không AI) | pass | 434 / 434 | 0 | 0 | 0 | VND | 20 | không | 34 |
| F23 | 19f587fe7dfc | Excel (không AI) | pass | 2164 / 2164 | 0 | 0 | 0 | VND | 77 | không | 29 |
| F24 | 69218670f79d | Excel (không AI) | pass | 580 / 580 | 0 | 0 | 0 | VND | 45 | không | 4 |
| F25 | fa9766a79faa | Excel (không AI) | pass | 1886 / 1886 | 0 | 0 | 0 | VND | 50 | không | 4 |

Tổng: 18/18 file Excel pass, 38.932 giá lưu = mốc, 0 giá lệch ô gốc, 0 dòng/bảng mồ côi.
- Dòng thiếu tiền tệ (130 dòng ở F07, F08, F10, F12, F19) đều có cảnh báo `MISSING_CURRENCY`, không tự gán VND.
- Mọi bảng chờ duyệt; ngày hiệu lực chưa đặt, hỏi qua câu `BATCH_EFFECTIVE_FROM` (gợi ý ngày ghi trong file khi file ghi đủ ngày/tháng/năm; tên file chỉ có "19.10" thì không đoán năm).
- F14 không ghi tên nhà cung cấp → chọn nhà cung cấp lúc nạp (như người dùng làm trên giao diện).
- Lỗi của script kiểm (không phải app): F25 lần đầu không mở được do script chuẩn hoá Unicode đường dẫn (tên file trên đĩa dạng NFD); sửa script, nạp lại pass.

Nạp lại cùng file (F20, cùng sha256):
- Không chọn nhà cung cấp → `isDuplicate: true`, vẫn 1 phiếu, 1 bảng, 120 giá. Không tạo trùng.
- Chọn nhà cung cấp khác → vẫn gộp vào phiếu cũ (đúng quyết định chủ dự án), nhưng trước F75 không báo gì → đã thêm câu báo.

### Vòng 1 — 5 ảnh không được gửi AI (AI tắt), qua API hàng đợi
| file | sha256 (12) | kết quả | ghi chú |
|---|---|---|---|
| F04 | 2b4d10e943dd | pass (đúng mong đợi) | AI_UNAVAILABLE, 0 giá (không sinh giá giả), 1 phiếu, 1 câu hỏi mở; cần chọn nhà cung cấp lúc nạp |
| F15 | 46eba9bdc78c | pass (đúng mong đợi) | như trên |
| F16 | 11df7eb79b17 | pass (đúng mong đợi) | như trên |
| F17 | 677ba0e42648 | pass (đúng mong đợi) | như trên |
| F18 | 8bd1598b502f | pass (đúng mong đợi) | như trên |

### Vòng 1 — 2 file AI, nạp trên giao diện (Chrome, tài khoản Ops, model mặc định gpt-6.1-terra), mỗi file 1 lần
| file | đường | kết quả | đối chiếu |
|---|---|---|---|
| F03 (ảnh) | AI đọc ảnh | pass | 34/34 giá so từng ô với ảnh (5×2 dòng dưới 20 kg, 9×2 dòng từ 21 kg, 6 dòng cột pallet; ô 1001+ trống không sinh dòng). Ngày hiệu lực 07/07/2026 đúng ảnh; quy đổi /6000 đúng; giá theo kg, VND. VAT "chưa gồm" không ghi % → hỏi, không tự điền; PPXD không ghi → hỏi; 3 nhóm phụ thu vùng xa → câu "quy tắc đặc thù". 52 giây, 2.210/4.447 token, ~$0,024. Không chắc: dòng "Min 1kg" lưu thành mốc 1–1 kg, không lưu cân tối thiểu riêng; khoảng hở 1–2, 5–6… kg chưa có cảnh báo (→ F76) |
| F22 (AI#1) | Excel + AI rà ghi chú | pass | 1.617/1.617 giá = mốc, 0 lệch ô gốc (giá do code đọc). VAT/PPXD từng sheet giống hệt khi đọc không AI (AI không đổi thuế); căn cứ trong file: "chưa bao gồm VAT 8%", "đã bao gồm phụ phí xăng dầu". AI rà 17 sheet, trích 161 ghi chú/phụ phí → câu hỏi; 3 lỗi + 66 cảnh báo cần xử lý. 233 giây, 60.929/27.855 token, ~$0,20 |

## Vòng 2 (24/12 ~23:42 – 00:05) — dữ liệu khôi phục từ snapshot (0 phiếu, 0 giá, 3 tài khoản, integrity ok)

### Nạp đồng thời 23 file (18 Excel + 5 ảnh, AI tắt), gửi cùng lúc vào hàng đợi qua proxy trang web
- 23/23 xong trong 384 giây, 0 lỗi, 0 từ chối. Excel: SUCCESS; 5 ảnh: AI_UNAVAILABLE, 0 giá, 1 câu hỏi.
- Đối chiếu lại toàn bộ (verify): 18/18 Excel số giá = mốc, 0 giá lệch ô gốc, 0 ô thiếu, mỗi file 1 phiếu 1 bảng; 0 dòng/bảng mồ côi.
- So với vòng 1 (nạp lần lượt): F01–F24 giống hệt từng chỉ số (số giá, tiền tệ, số dòng cần sửa, số câu hỏi, trạng thái) → kết quả không phụ thuộc thứ tự hay chạy song song. F25 vòng 1 chạy riêng (lỗi script), vòng 2: 1.886/1.886.
- 2 file AI không gửi lại (chưa có bản sửa nào đụng tới đường đọc của chúng).

### Ca biên bằng file tự tạo (dữ liệu TEST, không dùng file thật)
| ca | kết quả | đánh giá |
|---|---|---|
| .xlsx hỏng (đầu PK giả) / byte ngẫu nhiên / PDF đổi đuôi .xlsx | job FAILED "File Excel bị hỏng hoặc không phải Excel…" | pass |
| file 0 byte | 400 "File … rỗng (0 byte)…" | pass |
| .exe, .txt | 400 "Chỉ nhận file .xlsx, .xls, .csv, .pdf, .png, .jpg, .jpeg." | pass |
| .xlsx không có sheet | FAILED "Không đọc được dòng giá nào… Không tạo bảng giá"; phiếu gốc vẫn lưu (R5) | pass |
| 26 MB qua trang web | trước sửa: 400 "Multipart: Unexpected end of form" → F78; sau sửa: 413 "File quá lớn: tối đa 25 MB" | fixed |
| 12 MB / 24 MB .xlsx hợp lệ qua trang web | trước sửa: hỏng (F78); sau sửa: SUCCESS | fixed |
| tên file có dấu, ngoặc kép, <>, &, ;, %20, emoji, 200+ ký tự, `..\` | SUCCESS, chỉ giữ tên sau dấu `/` `\` cuối | pass |
| tên file `../../../etc/passwd.xlsx` | lưu tên `passwd.xlsx`, không ra ngoài thư mục | pass |
| nhà cung cấp mới "NCC TEST DEM 2" khi đã có "NCC TEST DEM" | FAILED "… gần giống nhà cung cấp đã có…" | pass |
| "ncc test đem" (chữ thường, đ) | khớp đúng nhà cung cấp đã có | pass |
| hai tên dài giống phần đầu | trước sửa: gộp làm một mã (F79); sau sửa: hỏi lại | fixed |
| tên nhà cung cấp 500 ký tự | trước sửa: lưu nguyên (F80); sau sửa: 400 tối đa 120 | fixed |
| cùng 1 file gửi 2 lần cùng lúc | 1 phiếu, 1 bảng (gộp vào cùng việc đang chạy) | pass |
| bảng 3.000 dòng cân | SUCCESS | pass |

### Vòng 2 — luồng duyệt → kích hoạt → so giá (bảng thử NCC TEST DEM, giá TEST)
- Trả lời 5 câu (ngày hiệu lực hôm nay, PPXD đã gồm, VAT đã gồm, tối thiểu 21 kg, làm tròn lên 1 kg) → "Đủ điều kiện duyệt" → tích xác nhận → "Đã kích hoạt bản v4".
- So giá Úc 30 kg (thông tin nội bộ bật): ZONE 1 = 1.650.180 đ (= 30 × 55.006, ô B2), ZONE 2 = 1.830.000 đ (= 30 × 61.000, ô C2); "Đã gồm PPXD", "VAT đã gồm trong giá file" → đúng tay tính. Console sạch, không có request 4xx/5xx.

### Vòng 2 — PPXD/VAT "cộng thêm %" (bảng thử, giá TEST)
- Trả lời PPXD cộng 10%, VAT cộng 8% trên giao diện → duyệt → kích hoạt. Tính giá 1,5 kg: cước 400.000 → All-in 440.000 (+10% PPXD) → giá bán 475.200 (+8% VAT trên cước + PPXD) = đúng tay tính.

## Vòng 3 (24/12 00:20 – 00:31) — khôi phục snapshot, nạp lại trên code mới nhất (e6c393b + 6874793)

### 18 Excel + 5 ảnh (AI tắt), nạp lần lượt
- 18/18 Excel pass: số giá = mốc, 0 lệch ô gốc, 0 ô thiếu, 1 phiếu 1 bảng mỗi file; 5 ảnh AI_UNAVAILABLE, 0 giá. 0 mồ côi.
- So với vòng 2 (nạp song song): 25/25 file, 0 chỉ số khác.

### Idempotency trên file thật (F20)
- Gửi 2 lần cùng lúc → cùng một việc, `isDuplicate`; gửi lần 3 chọn nhà cung cấp khác → `isDuplicate` + câu báo giữ nhà cung cấp cũ (F75). Vẫn 1 phiếu, 1 bảng, 120/120 giá.

### AI#2 (F03, ảnh) gửi lại 1 lần — lý do: F76 sửa đúng đường đọc ảnh, cần kiểm trên ảnh thật
| file | kết quả | đối chiếu |
|---|---|---|
| F03 | pass | 34/34 giá so lại từng ô với ảnh (5 + 5 dòng dưới 20 kg, 9 + 9 dòng từ 21 kg, 6 dòng pallet; ô 1001+ pallet trống không sinh dòng). Ngày hiệu lực, /6000, VAT "chưa gồm" không ghi % → hỏi, PPXD → hỏi: giống vòng 1. **Mới:** có cảnh báo WEIGHT_GAP "Khoảng hở cân nặng 1–2kg và 9 khoảng khác" (F76 đã kiểm trên ảnh thật). 38 giây, model mặc định trong cấu hình. Vẫn chưa chắc: "Min 1kg" lưu thành mốc 1–1 kg |
- AI#1 (F22) không gửi lại: chưa có bản sửa nào đụng tới đường đọc của nó sau vòng 1.

### Đi luồng Sales trên bảng thử (giá TEST, không phải giá thật)
- Bảng thử đường biển 55.555/kg, Úc 30 kg, mức lời +15% (TEST): giá bán hiện 1.916.647 đ; tính tay 30 × 55.555 × 1,15 = 1.916.647,5 → lệch 1 đ do làm tròn dấu phẩy động (D9).
- Trước F83 bảng biển nằm dưới "Đường bay"; sau f117e50 nằm dưới "Đường biển".

## Vòng 4 (24/12 01:03 – 01:12) — khôi phục snapshot, nạp lại trên code mới nhất (0815cf0, có F85 sửa bộ đọc Excel)

### 18 Excel + 6 ảnh (AI tắt), nạp lần lượt
- 18/18 Excel pass: số giá = mốc, 0 lệch ô gốc, 0 ô thiếu, 1 phiếu 1 bảng mỗi file; số câu hỏi từng file giống hệt vòng 3 (F85 không sinh câu mới trên file thật). 6 ảnh (gồm F03 lần này không qua AI) AI_UNAVAILABLE, 0 giá. 0 mồ côi.
- Không gửi AI vòng này: từ vòng 3 không có sửa nào đụng đường AI. Phần giá do code đọc của AI#1 (F22) đã kiểm bằng reader-check sau F85 (19 file, 40.549 giá, không vấn đề).

### Idempotency trên file thật (F13)
- Gửi 2 lần cùng lúc → cùng một việc, `isDuplicate`; lần 3 chọn nhà cung cấp khác → `isDuplicate` + báo giữ nhà cung cấp cũ. Vẫn 1 phiếu, 1 bảng, 580/580 giá.

## Vòng 5 (24/12 01:12 – 01:23) — tắt máy giữa lúc đọc (F07, file thật, khôi phục snapshot trước mỗi lần)
| lần | lúc tắt | sau khởi động lại | dữ liệu |
|---|---|---|---|
| 1 (trước F86) | giây 20: 1 phiếu, 0 bảng | việc tự chạy tiếp, DONE, `isDuplicate:true` (sai) | 1 phiếu, 1 bảng, 4.084/4.084 giá, 0 lệch ô, số câu hỏi = vòng 4 |
| 2 (sau F86) | giây 20: 1 phiếu, 0 bảng | DONE, `isDuplicate:false`, câu báo "đã bóc 4084 dòng" | như trên |

## Vòng 6 (24/12 02:18 – 02:44) — khôi phục snapshot, nạp lại trên code mới nhất (đến F96, chủ yếu sửa giao diện nhập số)
- 18/18 Excel pass: số giá = mốc (tổng 38.932), 0 lệch ô gốc, 0 ô thiếu, 1 phiếu 1 bảng mỗi file; khác vòng 4: 0 trường (trừ 6 ảnh nạp sau, giống vòng 4: AI_UNAVAILABLE, 0 giá). 0 mồ côi.
- Không gửi AI: không có sửa nào đụng đường AI từ vòng 3.
- Idempotency F09: 2 lần cùng lúc → cùng việc, `isDuplicate`; lần 3 đổi nhà cung cấp → `isDuplicate`, giữ nhà cung cấp cũ. 1 phiếu, 1 bảng, 2.164/2.164 giá.

## Vòng 7 (24/12 03:20 – 03:48) — khôi phục snapshot, nạp lại sau F99 (tiền tệ phụ phí từ câu ghi chú)
- 18/18 Excel pass, 0 trường khác vòng 6 (số giá 38.932, số câu hỏi, lệch ô, ô thiếu); 6 ảnh AI_UNAVAILABLE, 0 giá; 0 mồ côi.
- Phụ phí từ câu ghi chú: trước 292 mục tiền tệ "$" thô; sau 0 mục "$" (USD 252, CAD 88 có ghi C$/CAD, VND 1). Câu hỏi tỷ giá chỉ còn mã 3 chữ cái.
- Idempotency F13: cùng việc, `isDuplicate`; đổi nhà cung cấp → giữ cũ. 1 phiếu, 1 bảng, 580/580 giá.
- "Đọc lại file" trên F13 (file thật, sau khi duyệt 1 phụ phí và sửa tay 1 giá TEST +1.000): đọc lại 12 giây, 580/580 giá, phụ phí vẫn "đã duyệt", giá sửa tay giữ đúng (+1.000), câu báo "Đã giữ 2 chỗ sửa tay"; lệch ô gốc 1 = đúng ô đã sửa tay; 1 phiếu, 1 bảng, 0 mồ côi, 44 câu hỏi (= trước khi đọc lại).
- Đi hết luồng trên file thật F01 (88 giá, dữ liệu thử; giá trị trả lời là TEST): trên màn Trợ lý trả lời 3 câu (hiệu lực hôm nay, PPXD "cộng thêm 10%" TEST, từ 21 kg làm tròn lên 1 kg) → "Đủ điều kiện duyệt" → Duyệt & áp dụng → 88 giá đang dùng. Kiểm: giá all-in = ô gốc × 1,10 (làm tròn đồng) ở mọi giá so; So sánh giá 5 kg ra đúng ô gốc của hai vùng; 21,3 kg → tính 22 kg × giá/kg (ô nấc 21–44); 20,6 kg → 21 kg (mốc theo kiện của file dừng ở 20,5 kg); 44 kg ở nấc đầu, 44,5 kg → 45 kg nấc kế. Tất cả đúng tay tính; console sạch.
- Vai Sales trên bảng thật F01 đang dùng (04:33): So sánh giá 21,3 kg → tính 22 kg, giá bán = all-in × 1,125 (biên lãi TEST 12,5%), không lộ đại lý/sheet/ô/giá vốn; bấm Tạo phiếu → phiếu 22 kg cùng số tiền với màn so giá, người lập đúng tài khoản Sales, không lộ thông tin nội bộ. Sau sửa F104 cột PPXD ghi "Đã cộng PPXD vào giá".

## Vòng 8 (24/12 04:50 – 05:24) — khôi phục snapshot, nạp lại sau F100–F105
- 18/18 Excel đạt (lần lượt, AI tắt), 38.932 giá; so vòng 7: 0 khác ở mọi file (số phiếu, bảng, giá, tiền tệ, số câu hỏi, khớp ô gốc); lệch ô gốc 0, ô thiếu 0; 0 mồ côi.
- 6 ảnh: AI_UNAVAILABLE ("chưa đọc được giá"), không sinh giá; không gửi AI.
- Idempotency F21 (file chưa thử ở vòng trước): nạp lại cùng file → trùng, chọn NCC khác → bỏ qua và báo; vẫn 1 phiếu, 1 bảng, 434 giá, 0 mồ côi.
- Kiểm sâu mới: F01 áp dụng (câu trả lời TEST) → "Đọc lại file" trên bảng đang dùng bị chặn 409 kèm câu hướng dẫn → "Tạo bản chỉnh sửa" v2 → đọc lại v2 (9 giây): 88 giá, giữ câu đã trả lời (0 câu chặn), màn ghi "So với bản đang dùng: 88 giá không đổi"; trong lúc đó v1 vẫn dùng, so giá không đổi, danh sách giá 88 dòng (không lẫn v2) → áp dụng v2: v1 "Đã thay thế", vẫn 88 giá, so giá 2 lựa chọn cùng số tiền. Console sạch.

## Vòng 9 (24/12 05:36 – 06:02) — khôi phục snapshot, nạp lại trên code cuối (đến F107)
- 18/18 Excel đạt, 38.932 giá; so vòng 8: 0 khác ở mọi file Excel; lệch ô gốc 0, ô thiếu 0; 0 mồ côi. 6 ảnh AI_UNAVAILABLE, 0 giá (vòng 8 kiểm trước khi nạp ảnh nên bảng so ghi 6 dòng "khác" là ảnh, không phải khác thật).
- F107 trên dữ liệu thật: 24/24 bảng và 24/24 phiếu nhận có giờ tạo thật (không còn "CURRENT_TIMESTAMP"), sắp mới trước đúng.
- Idempotency F25: hai lần nạp cùng lúc (lần này gộp vào một việc trong hàng đợi; vòng 8 là hai việc — cả hai cách đều ra "trùng") → 1 phiếu, 1 bảng, 1.886 giá; chọn NCC khác → bỏ qua và báo; 0 mồ côi.
- reader-check trên code cuối: 19 file, 40.549 giá khớp ô gốc, không vấn đề.

| File | Loại | Đường đọc | Vòng 9 | Giá | Lệch ô gốc |
|---|---|---|---|---|---|
| F01 | xlsx | Excel, không AI | đạt | 88 | 0 |
| F02 | xlsx | Excel, không AI | đạt | 1.501 | 0 |
| F03 | ảnh | AI#2 (AI tắt ở vòng 9) | đúng: chưa đọc được, 0 giá | 0 | – |
| F04 | ảnh | ảnh, AI tắt | đúng: chưa đọc được, 0 giá | 0 | – |
| F05 | xlsx | Excel, không AI | đạt | 132 | 0 |
| F06 | xlsx | Excel, không AI | đạt | 6.739 | 0 |
| F07 | xlsx | Excel, không AI | đạt | 4.084 | 0 |
| F08 | xlsx | Excel, không AI | đạt | 4.399 | 0 |
| F09 | xlsx | Excel, không AI | đạt | 2.164 | 0 |
| F10 | xlsx | Excel, không AI | đạt | 1.637 | 0 |
| F11 | xlsx | Excel, không AI | đạt | 1.019 | 0 |
| F12 | xlsx | Excel, không AI | đạt | 125 | 0 |
| F13 | xlsx | Excel, không AI | đạt | 580 | 0 |
| F14 | xlsx | Excel, không AI | đạt | 7.122 | 0 |
| F15 | ảnh | ảnh, AI tắt | đúng: chưa đọc được, 0 giá | 0 | – |
| F16 | ảnh | ảnh, AI tắt | đúng: chưa đọc được, 0 giá | 0 | – |
| F17 | ảnh | ảnh, AI tắt | đúng: chưa đọc được, 0 giá | 0 | – |
| F18 | ảnh | ảnh, AI tắt | đúng: chưa đọc được, 0 giá | 0 | – |
| F19 | xlsx | Excel, không AI | đạt | 4.158 | 0 |
| F20 | xlsx | Excel, không AI | đạt | 120 | 0 |
| F21 | xlsx | Excel, không AI | đạt | 434 | 0 |
| F22 | xlsx | AI#1 | không nạp vòng 9 (chỉ qua AI, vòng 1 đạt) | – | – |
| F23 | xlsx | Excel, không AI | đạt | 2.164 | 0 |
| F24 | xlsx | Excel, không AI | đạt | 580 | 0 |
| F25 | xlsx | Excel, không AI | đạt | 1.886 | 0 |

## Đêm 24→25/12 — vòng 1 (code sau F108–F110, nhánh overnight/2026-12-25)

Dữ liệu thử data/n1225 (từ snapshot rỗng). Nạp qua POST /api/v1/intake/uploads qua proxy FE :3015, backend :3014 **không AI** cho 18 Excel + 5 ảnh; đối chiếu đọc DB chỉ đọc + đọc thẳng XML file gốc (verify.js).

- 18/18 Excel DONE, 38.932 giá; so với vòng 9 đêm trước: 0 khác ở mọi cột (số giá, loại tiền, số dòng cần sửa, câu mở, trạng thái, nguồn ô); lệch ô gốc 0, ô thiếu 0; ORPHANS 0/0.
- 5 ảnh không được gửi AI (F04, F15–F18): AI_UNAVAILABLE, 0 giá, báo "chưa đọc được".
- Idempotency F05 (chưa thử ở các vòng trước): 2 lần gửi cùng lúc → cùng một việc trong hàng đợi, báo "đã có"; gửi lại với NCC khác → "đã có", NCC bị bỏ qua. DB: 1 phiếu nhận, 1 bảng, 132 giá.
- AI#1 (F22) và AI#2 (F03): xem mục AI vòng 1 bên dưới.

### AI vòng 1 (backend bật AI chỉ trong lúc nạp 2 file này; mỗi file 1 lần nạp)
| File | Kết quả | Kiểm |
|---|---|---|
| F22 (AI#1, Excel) | pass | HYBRID_EXCEL_AI, AI rà 17/17 sheet, 0 sheet lỗi, 4 câu hỏi rà soát. 1.617/1.617 giá khớp ô gốc; so từng ô với bộ đọc Excel không AI chạy tại máy: giá, PPXD, VAT, loại tiền giống hệt 1.617/1.617 (AI không tự đổi số). 13 lượt gọi AI, 0 lỗi, ~61k token vào / 27k ra |
| F03 (AI#2, ảnh) | pass | 34/34 giá so từng ô với ảnh (5+5 dòng ≤20 kg, 9+9 dòng từ 21 kg, 6 dòng pallet; ô pallet 1001+ trống và vùng "không áp dụng" không sinh dòng). Ngày hiệu lực 07/07/2026, /6000, theo kg, VND đúng ảnh. VAT "không bao gồm" không ghi % → câu bắt buộc; PPXD không nhắc → câu bắt buộc; khoảng trống 20–21 kg và bước cân → câu khuyên trả lời. 3 dòng phụ phí vùng xa 5/10/15% giữ dạng ghi chú NEED_REVIEW, không tự gán số. Giờ tạo phụ phí là giờ thật (F108 trên dữ liệu thật). 1 lượt gọi AI, 0 lỗi |

## Đêm 24→25/12 — vòng 2 (code sau F113–F115)
- Khôi phục snapshot (0 bảng, 3 user) → 18/18 Excel DONE, 38.932 giá, = vòng 1 ở mọi cột; lệch ô gốc 0, ô không thấy 0, mồ côi 0/0. 5 ảnh AI_UNAVAILABLE.
- Idempotency F12 (file khác vòng 1): 2 lần gửi cùng lúc → cùng job id, dup=true; gửi lại với NCC khác → dup=true, NCC bị bỏ qua. DB: 23 receipt / 23 batch, 38.932 giá (không sinh bản trùng).
- Kiểm sâu (vòng xanh): đọc số trong ô. Ô số 3 số lẻ bị đọc ×1000 (F116), ô chữ "4.125" cột ngoại tệ (F117), CSV mất loại tiền (F118), câu phụ phí "4.125 USD" (F120). Tất cả thử bằng file giả trong test; quét 25 file thật chỉ đọc: 44 ô số 3 số lẻ (F19 sheet thuế nhập 43, F06 1), 0/243 giá ngoại tệ ở dạng chữ mơ hồ; file thật không có CSV.

## Đêm 24→25/12 — vòng 3 (code sau F116)
- Khôi phục snapshot → 18/18 Excel DONE + 5 ảnh AI_UNAVAILABLE. 38.932 giá, = vòng 1 ở mọi cột trừ F19 câu mở 298 → 297 (câu "ô chưa đọc" của cột E sheet thuế nhập chỉ sinh ra do lỗi F116; sheet vẫn có câu "sheet chưa hỗ trợ"; xem D18). Lệch 0, thiếu 0, mồ côi 0/0.
- Sau F117: đọc 19 file Excel thật (gồm F22, không AI) bằng bản trước/sau sửa: hash ô/giá/tiền/cân + ô chưa đọc giống hệt (0/19 khác).

## Đêm 24→25/12 — vòng 4 (code sau F117–F120)
- Khôi phục snapshot → 18/18 Excel DONE + 5 ảnh AI_UNAVAILABLE. 38.932 giá, = vòng 3 ở mọi cột; lệch 0, thiếu 0, mồ côi 0/0.
- Phụ phí: NEED_REVIEW 2.478 → 2.485, PENDING_REVIEW 527.619 → 527.612, HOLD 468 như cũ (đúng 7 ghi chú điều kiện ghi số ngoại tệ kiểu "x.xxx USD", F120).

## Đêm 24→25/12 — vòng 5 (code sau F121)
- Khôi phục snapshot (0 bảng, 3 user) → 18/18 Excel DONE + 6 ảnh (F03 lần này cũng nạp không AI) AI_UNAVAILABLE. 38.932 giá, = vòng 4 ở mọi cột (số giá, tiền, câu mở Excel, trạng thái); lệch ô gốc 0, thiếu 0, mồ côi 0/0.
- Phụ phí: NEED_REVIEW 2.485 → 2.492 (+7: các dòng ghi chú trước bị dính nay tách đúng, thêm mục cần duyệt; không mục nào mất khỏi danh sách duyệt), PENDING_REVIEW 527.612 và HOLD 468 như cũ.
- Idempotency F05 (file đã có trong DB): 2 lần gửi cùng lúc → 2 job id khác nhau (file nhỏ, việc đầu xong trước khi việc sau tới), cả hai dup=true; gửi với NCC khác → dup=true, NCC bị bỏ qua. DB 24 receipt / 24 batch như trước khi thử — không sinh bản trùng.
- Lưu ý cách kiểm: lần chạy verify đầu tiên quên đặt DATA nên đọc nhầm DB cũ n1224; đã chạy lại đúng n1225, số trên là từ lần đúng.

## Đêm 24→25/12 — vòng 6 (code sau F122–F124)
- Khôi phục snapshot (0 bảng) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá, = vòng 5 ở mọi cột; lệch ô gốc 0, thiếu 0, mồ côi 0/0; câu mở 1.560 (1.554 Excel như vòng 5 + 6 ảnh × 1).
- Phụ phí: NEED_REVIEW 2.492, PENDING_REVIEW 527.612, HOLD 468 = vòng 5.
- Idempotency F25: 2 lần gửi cùng lúc → cùng job id, dup=true; gửi với NCC khác → dup=true, NCC bị bỏ qua. DB 24 receipt / 24 batch như trước khi thử.

## Đêm 24→25/12 — vòng 7 (code sau F125–F128)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 6: 0/24 file khác ở mọi cột; lệch ô gốc 0, thiếu 0, mồ côi 0/0; câu mở 1.560; phụ phí NEED_REVIEW 2.492 / PENDING_REVIEW 527.612 / HOLD 468 như cũ.
- Idempotency F13 (file đã có): 2 lần gửi cùng lúc → 2 job id (việc đầu xong trước), cả hai dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24/24 như trước.
- Kiểm sâu thêm: file MỚI (file giả TEST, 2 dòng giá) gửi cùng lúc 2 lần → cùng job id, 1 phiếu + 1 bảng mới (24 → 25), không sinh bản trùng.

## Đêm 24→25/12 — vòng 8 (code sau F129)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 7: 0/24 file khác ở mọi cột; lệch ô gốc 0, thiếu 0, mồ côi 0/0; câu mở 1.560; phụ phí NEED_REVIEW 2.492 / PENDING_REVIEW 527.612 / HOLD 468 như cũ.
- Idempotency F09: 2 lần gửi cùng lúc → cùng job id, dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu như trước.
- Kiểm sâu (file giả TEST): file hỏng, cắt cụt, sai đuôi, 0 byte, tên NCC quá dài, 3.000 dòng → báo đúng (R20). File nén phình to 100/300 MB → F130 (sau sửa: câu báo "quá nặng", 1 lần thử, máy chủ vẫn chạy).

## Đêm 24→25/12 — vòng 9 (code sau F130–F131)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 8: 0/24 file khác ở mọi cột; lệch ô gốc 0, thiếu 0, mồ côi 0/0; câu mở 1.560; phụ phí NEED_REVIEW 2.492 / PENDING_REVIEW 527.612 / HOLD 468.
- Idempotency F10: 2 lần gửi cùng lúc → 2 job id (việc đầu xong trước), cả hai dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.
- Đo thêm (file thật, chỉ đọc): xem tiêu đề cột từng sheet (sheet-headers) chặn luồng chính tối đa 0,8 giây/lần (F07/F08), mỗi sheet mở một lần → chấp nhận, không sửa.

## Đêm 24→25/12 — vòng 10 (code sau F132–F133)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 9: 0/24 file khác; lệch ô gốc 0, thiếu 0, mồ côi 0/0; câu mở 1.560.
- Idempotency F11: 2 lần gửi cùng lúc → cả hai dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.
- Kiểm sâu: "xem ô gốc" qua API trên 216 giá lấy ngẫu nhiên (12/file × 18 file) → 216/216 đúng ô, đúng chữ gốc (R27). Trước đó cùng vòng: 6 file tên lạ nạp đồng thời (R26), CSV ANSI/UTF-16 (F132), CSV ô gốc (F133) — đều bằng file giả.

## Đêm 24→25/12 — vòng 11 (code sau F134–F135)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI; 6 ảnh thật qua được kiểm chữ ký F135). 38.932 giá; so vòng 10: 0/24 file khác ở mọi cột; lệch giá 0, thiếu ô 0, mồ côi 0/0; câu mở 1.560.
- Idempotency F12: gửi lại cùng lúc → cùng job id, dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.
- Kiểm sâu (file giả): .jpg là văn bản, .pdf là văn bản, .png là zip → cả 3 FAILED đúng câu hướng dẫn, không tạo phiếu (vẫn 24).

## Đêm 24→25/12 — vòng 12 (code sau F136–F138)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 11: 0/24 file khác; lệch giá 0, thiếu ô 0, mồ côi 0/0; câu mở 1.560.
- F138 trên file thật: 9 phụ phí F06 trước gấp 1000 lần giá trị ô → nay bằng đúng giá trị ô (tỷ lệ 1,000), vẫn NEED_REVIEW kèm cảnh báo. Phụ phí lớn nhất toàn DB giảm từ ~5,1 tỷ xuống mức ghi chú hạn mức bảo hiểm (R33).
- Idempotency F13: cùng job id, dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.

## Đêm 24→25/12 — vòng 13 (code sau F139; kiểm sâu: nạp đồng thời)
- Khôi phục snapshot → gửi **cùng lúc** 23 file không AI (17 Excel + 5 ảnh + F14 có chọn NCC) vào hàng đợi, rồi F03 riêng: 18/18 Excel SUCCESS, 6 ảnh AI_UNAVAILABLE; tổng 305 giây. So vòng 12 (nạp lần lượt): 0/25 dòng khác ở mọi cột; mồ côi 0/0. Log backend chỉ có 6 dòng "Demo đang tắt AI" (đúng, ảnh không gửi ra ngoài).
- Idempotency F14 (có chọn NCC): cùng job id, dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.

## Đêm 24→25/12 — vòng 14 (code sau F140)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 13: 0/25 dòng khác; mồ côi 0/0; câu mở 1.560.
- Idempotency F19 (file lớn nhất): gửi lại → dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.

## Đêm 24→25/12 — vòng 15 (code sau F141–F142)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.561.
- So vòng 14: 1/25 dòng khác — F12 thêm 1 câu "ngày hiệu lực cũ" (STALE_EFFECTIVE_DATE). File ghi hiệu lực 25/10/2026; ngưỡng là quá 60 ngày, vòng 14 chạy ngày 24/12 (60 ngày) còn vòng 15 chạy sau 0 giờ ngày 25/12 (61 ngày). Kiểm A/B: tắt tạm F142 rồi đọc lại F12 vẫn ra 22 câu → không do code mới. Đúng hành vi.
- F142: `source_sheet_index` trên DB thử từ 1 giá trị lên 37 giá trị (đúng thứ tự sheet).
- Idempotency F20: gửi lại → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua; DB vẫn 24 phiếu / 38.932 giá.

## Đêm 24→25/12 — vòng 16 (code sau F143–F144)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 15: 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.561.
- Idempotency F07: gửi lại → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu / 38.932 giá.
- Kiểm sâu (file giả TEST, trước khi khôi phục): tên NCC gõ tay toàn chữ Hán → trước đây gán theo tên file "<NCC-B>…" (F144), nay 400 nói rõ; tên pha Latin + Hán gần giống NCC TEST đã có → hỏi lại như cũ.

## Đêm 24→25/12 — vòng 17 (AI, code sau F144)
Trên DB vòng 16 (đủ 18 Excel + 6 ảnh không AI). Backend bật AI chỉ trong lúc xử lý 2 file được phép, rồi tắt ngay. Bộ nhớ đệm AI đã bị xoá khi khôi phục snapshot, nên đây là lượt gọi thật.
| File | Đường | Kết quả | Kiểm |
|---|---|---|---|
| F22 (AI#1) | nạp mới, Excel + AI rà ghi chú | pass — HYBRID_EXCEL_AI, aiStatus SUCCESS, 0 sheet lỗi, AI rà đủ mọi sheet (không cắt ô), 4 câu rà soát; 240 giây | 1.617/1.617 dòng so từng ô với bộ đọc Excel không AI chạy tại máy: giá, PPXD, VAT, loại tiền giống hệt (0 khác) — AI không tự đổi số. Log backend: 0 lỗi |
| F03 (AI#2) | "Cho AI đọc lại" ảnh đã lưu ở trạng thái chờ AI (đường chưa thử ở vòng 1) | pass — AI_VISION, aiStatus SUCCESS; 37 giây; 1 lượt gọi | 34/34 giá so từng ô với ảnh (5+5 dòng ≤20 kg, 9+9 dòng từ 21 kg, 6 dòng pallet; ô pallet 1001+ trống và vùng "không áp dụng" không sinh dòng). Ngày hiệu lực đúng ảnh (tự chốt từ file), /6000, theo kg, VND. VAT "không bao gồm" chưa ghi % → câu bắt buộc; PPXD không nhắc → câu bắt buộc; 3 phụ phí vùng xa giữ dạng ghi chú NEED_REVIEW. Giống vòng 1 |
- Tổng sau vòng: 25 phiếu, 40.583 giá (= 38.932 + 1.617 + 34); bộ nhớ đệm AI 14 lượt (13 + 1), khớp số lượt vòng 1.
- Idempotency F22 (khi AI đã tắt): gửi lại → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua; không sinh phiếu/giá mới, không gọi AI.

## Đêm 24→25/12 — vòng 18 (code sau F145)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 16: 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.561.
- Idempotency F11: gửi lại → dup=true; NCC khác → dup, NCC bị bỏ qua; DB 24 phiếu.

## Đêm 24→25/12 — vòng 19 (code sau F146)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI). 38.932 giá; so vòng 18: 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.561.
- Idempotency F02: 2 lần gửi cùng lúc → cùng job, dup=true. Script gửi "NCC khác" bằng đúng NCC của F02 nên báo không bỏ qua (đúng); gửi lại với NCC thật sự khác → dup=true, NCC bị bỏ qua. DB 24 phiếu.
- F146 (luật hoà mức cân) đã so riêng: 24.089 lượt so sánh trước/sau, 0 ô đổi.

## Đêm 24→25/12 — vòng 20 (code sau F147, chỉ đổi FE)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI) + F22 qua đường Excel không AI (SUCCESS, 1.617 giá; các vòng không AI trước bỏ qua F22). 25 phiếu, 40.549 giá = 38.932 + 1.617; so vòng 19: chỉ dòng F22 khác (vì có nạp); 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660 (1.561 + 99 của F22 khi chưa có AI).
- Idempotency F13: 2 lần gửi cùng lúc → cùng job, dup=true; NCC khác → dup=true, NCC bị bỏ qua. DB vẫn 25 phiếu/25 bảng/40.549 giá.
- Log backend: 6 dòng ERROR, đều là "Demo đang tắt AI" của 6 ảnh (đúng).

## Đêm 24→25/12 — vòng 21 (code sau F148, chỉ đổi bộ đọc CSV)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE (không gọi AI) + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 20: 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F19 (chạy 2 lượt): gửi cùng lúc → dup=true (lượt 2 là 2 job id vì việc đầu xong trước); NCC khác → dup=true, NCC bị bỏ qua. DB vẫn 25/25/40.549.
- Log backend: 0 dòng ERROR ngoài 6 dòng "Demo đang tắt AI".
- Đường CSV (không có trong 25 file thật) kiểm bằng file TEST: nạp qua giao diện (chọn "Nhà cung cấp mới") → 6 giá đúng ô, mốc cân như Excel; 2 file TEST "Đọc lại file" sau F148 → mã riêng cho từng dịch vụ/vùng.

## Đêm 24→25/12 — vòng 22 (AI, code sau F149)
- Khôi phục snapshot → AI tắt: 18/18 Excel SUCCESS, 5 ảnh (F04, F15–F18) AI_UNAVAILABLE. Bật AI (app tự đọc key, không mở file key) → nạp mới F22 rồi F03, mỗi file 1 lần gọi → tắt AI ngay. Log lúc bật AI: 0 dòng ERROR; ai-cache 14 mục.

| file | đường | kết quả | so sánh |
|---|---|---|---|
| F22 (AI#1) | nạp mới, Excel + AI rà ghi chú | pass — SUCCESS, 230 giây, 1.617 giá, 104 câu mở | 1.617/1.617 ô giống bộ đọc Excel không AI (giá, PPXD, VAT, tiền); 0 lệch ô gốc |
| F03 (AI#2) | nạp mới, AI đọc ảnh | pass — AI_VISION SUCCESS, 39 giây, 34 giá, 5 câu mở | 34/34 khớp ảnh (xem trong phiên); "Min 1kg" → 1–1 kg (D26); ô trống của cột cuối không đọc; mỗi cột một mã (F149 không đổi mã vì không có cột bị tách) |

- Tổng: 25 phiếu, 40.583 giá (= 38.932 + 1.617 + 34); so vòng 21 chỉ F03/F22 khác (do có AI); 0 lệch giá/0 thiếu ô; mồ côi 0/0.
- Idempotency F03 (AI đã tắt), gửi đúng đuôi .jpg: 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua; không gọi AI, DB giữ 25/25/40.583. Script cũ gửi ảnh với tên "dup.xlsx" → FAILED "File Excel bị hỏng hoặc không phải Excel…", không lưu gì (đúng: sai đuôi thì từ chối).

## Đêm 24→25/12 — vòng 23 (code sau F150)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 21 (vòng không AI gần nhất): 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- "Đọc lại file" trên file thật sau F150: F06 SUCCESS (46 giây), F21 SUCCESS (12 giây); verify sau đọc lại: 0/25 dòng khác.
- Idempotency F14: 2 lần cùng lúc → dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.549.
- F150 ở API thật (file TEST 10.000 giá): bấm Từ chối trong lúc đang đọc lại → đọc lại trả 409, bảng REJECTED, 10.000 dòng giữ nguyên.

## Đêm 24→25/12 — vòng 24 (code sau F151)
- Khôi phục snapshot → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 23: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F23: 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.549.
- F151 ở API thật (bảng TEST CSV + 2 phụ phí TEST chèn vào DB dev): duyệt khi chờ duyệt 200; bảng đã chốt: khoản tuỳ chọn duyệt muộn 200 có ngày hiệu lực; khoản bắt buộc 409; id không có 404.

## Đêm 24→25/12 — vòng 25 (code sau F152, F153: chỉ đổi FE)
- Khôi phục snapshot (0 phiếu/0 bảng/0 giá/3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS, nạp qua FE mới. 25 phiếu, 40.549 giá; so vòng 24: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F24: 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.549.

## Đêm 24→25/12 — vòng 26 (code sau F154: hàng đợi giữ file xong 24 giờ)
- Khôi phục snapshot (0/0/0, 3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 25: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F25: 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.549.
- F154 ở API thật: 25 CSV TEST không rõ đại lý gửi liền nhau → 25/25 lời hỏi còn trong danh sách (trước: 20). Giao diện: thả 25 file TEST → "25 file cần chọn đại lý".

## Đêm 24→25/12 — vòng 27 (code như vòng 26)
- Khôi phục snapshot (0/0/0, 3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 26: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F01: 2 lần cùng lúc → cùng job, dup=true. Lần gửi kèm đại lý trong script trùng đúng đại lý của F01 nên không có gì bị bỏ qua (ign=no là đúng); DB 25/25/40.549.

## Đêm 24→25/12 — vòng 28 (code sau F155, F156: chỉ đổi FE)
- Khôi phục snapshot (0/0/0, 3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 27: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F02: 2 lần cùng lúc → cùng job, dup=true; lần gửi kèm đại lý trùng đại lý của F02 nên ign=no là đúng. DB 25/25/40.549.

## Đêm 24→25/12 — vòng 29 (code như vòng 28)
- Khôi phục snapshot (0/0/0, 3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 28: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F03 (ảnh, tên dup.jpg): 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup. DB 25/25/40.549.
- Sai loại file (ngoài kế hoạch, do em chạy nhầm script Excel cho ảnh): ảnh F03 gửi với tên đuôi .xlsx → 3/3 lượt FAILED, không tạo phiếu/bảng nào (DB vẫn 25/25/40.549).

## Đêm 24→25/12 — vòng 30 (code sau F157: giá gồm PPXD lúc nạp)
- Khôi phục snapshot (0/0/0, 3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 29: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660. Phân bố giá gồm PPXD (EXCL 8.539 / gồm 18.380 / chưa rõ 13.630) giống vòng 29.
- Idempotency F05: 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.549.

## Đêm 24→25/12 — vòng 31 (code sau F158: chỉ đổi FE)
- Khôi phục snapshot (0/0/0, 3 user) → 18/18 Excel SUCCESS + 6 ảnh AI_UNAVAILABLE + F22 Excel không AI SUCCESS. 25 phiếu, 40.549 giá; so vòng 30: 0/26 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.660.
- Idempotency F06: 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.549.

## Đêm 24→25/12 — vòng 32 (AI, vòng nạp cuối; code sau F157, F158)
- Khôi phục snapshot (0/0/0, 3 user) → AI tắt: 18/18 Excel SUCCESS, 5 ảnh (F04, F15–F18) AI_UNAVAILABLE; 23 phiếu, 38.932 giá. Bật AI (app tự đọc key, không mở file key) → nạp mới F22 rồi F03, mỗi file 1 lần gọi → tắt AI ngay. Log lúc bật AI: 0 dòng lỗi; ai-cache 14 mục.

| file | đường | kết quả | so sánh |
|---|---|---|---|
| F22 (AI#1) | nạp mới, Excel + AI rà ghi chú | pass — SUCCESS, 225 giây, 1.617 giá, 104 câu mở | 1.617/1.617 ô giống bộ đọc Excel không AI (giá, PPXD, VAT, tiền); 0 lệch ô gốc |
| F03 (AI#2) | nạp mới, AI đọc ảnh | pass — AI_VISION SUCCESS, 41 giây, 34 giá, 5 câu mở | 34/34 khớp ảnh (em xem ảnh trong phiên, 5 nhóm dịch vụ 5+5+9+9+6); VAT chưa gồm, theo kg, thể tích /6000 đúng ghi chú; PPXD chưa rõ (ảnh không ghi) → hỏi; phụ phí vùng xa → câu "quy tắc đặc thù"; "Min 1kg" → 1–1 kg (D26, chưa đổi) |

- Tổng: 25 phiếu, 40.583 giá (= 38.932 + 1.617 + 34); so vòng 22 (vòng AI trước): 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0.
- Idempotency F03 (ảnh, dup.jpg, AI đã tắt): 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua. DB 25/25/40.583. Không có lần gọi AI nào sau khi tắt.

## Đêm 24→25/12 — vòng 34 (VÒNG CUỐI, AI; code cuối sau F161)
- Khôi phục snapshot (0/0/0, 3 user) → AI tắt: 18/18 Excel SUCCESS, 5 ảnh (F04, F15–F18) AI_UNAVAILABLE; 23 phiếu, 38.932 giá. Bật AI (app tự đọc key) → nạp mới F22 rồi F03, mỗi file 1 lần gọi → tắt AI ngay. Log lúc bật AI: 0 dòng lỗi.

| file | đường | kết quả | so sánh |
|---|---|---|---|
| 18 file Excel | Excel, không AI | pass — SUCCESS, 38.932 giá | 0 lệch giá, 0 ô thiếu so với ô gốc; 0 khác vòng 32 |
| F22 (AI#1) | nạp mới, Excel + AI rà ghi chú | pass — SUCCESS, 230 giây, 1.617 giá | 1.617/1.617 ô giống bộ đọc Excel không AI |
| F03 (AI#2) | nạp mới, AI đọc ảnh | pass — AI_VISION SUCCESS, 40 giây, 34 giá | 34/34 dòng giống hệt vòng 32 (vòng 32 đã so từng ô với ảnh); thể tích /6000 |
| F04, F15–F18 | AI tắt | đúng — AI_UNAVAILABLE, 0 giá giả | chưa gửi AI (N2) |

- Tổng: 25 phiếu, 40.583 giá; so vòng 32: 0/25 dòng khác; 0 lệch giá/0 thiếu ô; mồ côi 0/0; câu mở 1.669.
- Idempotency F22 (AI đã tắt): 2 lần cùng lúc → cùng job, dup=true; NCC khác → dup, NCC bị bỏ qua; không có lần gọi AI nào. DB 25/25/40.583.
- Sau vòng 34 (06:0x): idempotency cả 25 file lần 2 (R90): 75/75 lần báo trùng, DB không đổi (33/33/42.839 gồm phiếu TEST của các ca kiểm sâu R79–R87; 25 phiếu thật vẫn 40.583 giá).
