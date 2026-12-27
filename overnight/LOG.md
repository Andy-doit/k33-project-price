# LOG (chỉ ghi thêm)

## Chuẩn bị — 01:00–01:20
- Quyết định: làm trong worktree mới `mvp-v1-overnight`, nhánh `overnight/2026-12-23`. Lý do: thư mục cũ có ~55 file chưa commit; chép nguyên sang làm commit gốc be240f7 để rà đúng code mới nhất, thư mục cũ không đụng.
- Quyết định: KHÔNG push. Repo GitHub đang public, nhánh có tên nhà cung cấp thật trong test cũ; để chủ quyết.
- Quyết định: không có skill `fe-audit` trong máy. Thay bằng fe-clean (audit), fe-a11y, fe-sec, fe-ux (review) — các skill FE gần nhất.
- Quyết định: không có Playwright trong dự án. Dùng Chrome DevTools MCP (trình duyệt đang có) cho kiểm thử giao diện; không cài trình duyệt.
- Đo tải (scale.js trên bản sao DB chạy thử): 1 bảng → so sánh giá 102–136 ms; 41 bảng (~66k giá) → 6,7–12 s mỗi lần, 5 lần song song 25 s, RSS 1,4 GB. Ghi F1.

## Vòng 1 — 01:10
- Rà: báo cáo be-audit cũ (.audits/be/backend-2026-12-22.md) 10 mục đã sửa hết trên nhánh, trừ mục 10 (index khoá ngoại ít dùng — để khi chuyển PostgreSQL, đúng đề xuất cũ).
- F1: đo trên bản sao 41 bảng: 4 truy vấn phụ phí đầu mỗi lần so sánh giá quét toàn bảng 1,58 triệu dòng (EXPLAIN: SCAN). Thêm 3 index + đọc coverage song song. CANADA 3,4 s → 0,6 s; USA 12 s → 2,3 s. Toàn bộ test backend pass. Commit 6981e55.

## Vòng 1 — upload thử (01:00–01:15)
- B (không AI) `fixtures/fake-rates-b.csv`, NCC "Đại lý Thử B": RULE_ONLY_NO_AI, 5 giá đúng, trả lời 3 câu trên UI (ngày, PPXD gồm, VAT gồm), duyệt → ACTIVE. So sánh 2 kg → 340.000 QUOTABLE. PASS. Bằng chứng evidence/iter-1/iter-1-B-active.png.
- A (AI) `fixtures/fake-rates-a.png`, NCC "Đại lý Thử A": AI_VISION, ~28 s, 4 nấc giá đúng như ảnh, VAT chưa gồm 8%, PPXD gồm, ngày 2026-12-01, 0 câu mở → duyệt → ACTIVE. Báo giá 0,5 kg 378.000; 3 kg và 5 kg 1.069.200. PASS. Bằng chứng evidence/iter-1/iter-1-A-active.png.
- Cả hai: console sạch, không API ≥400, log backend không có chuỗi giống key.
- F2: xem code — không phải lỗi (giải thích trong FINDINGS). Quyết định: không sửa.
- F3: sửa + test (vitest 113 pass, BE 191/12/100/105 + golden pass). Commit 4341363.
- Ghi chú (chưa thành finding): mã giao P0 dùng giờ UTC (P0-VER-20261222181226 lúc 01:12 VN); báo giá 0,5 kg ra QUOTABLE_WITH_ASSUMPTIONS khác 3 kg — xem ở vòng 2.

## Reset FE sau vòng 1 — 01:20
- Dừng app overnight (task của em), lưu log cũ vào evidence/iter-1, xoá frontend/.next, build lại sạch (exit 0), chạy lại backend với `--reset` (chỉ xoá data/overnight do em tạo).
- Rà code màn upload (UploadDrawer.tsx) theo fe-a11y/fe-ux: có nhãn, role=alert/status, aria-busy, chặn bấm hai lần, Esc đóng. Kéo thả không lọc đuôi file → thử thật ở vòng 2.

## Vòng 2 — file biên (01:23–01:40)
- Kết quả (evidence/iter-2/edge-upload-responses.txt):
  - file rỗng 0 byte → 400 "Vui lòng chọn file tải lên!" → sai lời, ghi F4.
  - chỉ có header → job FAILED "Không đọc được dòng giá nào…", không tạo bảng. Đúng.
  - .txt → 400 "Chỉ nhận file .xlsx…". Đúng (kéo thả sai loại cũng bị server chặn).
  - .xlsx giả → FAILED "File Excel bị hỏng…". Đúng.
  - tên lạ "Bảng giá thử (B2) #1 – ü.csv" → DONE, giữ đúng tên tiếng Việt. Đúng.
  - CSV 100k dòng (2,8 MB) → DONE sau ~47 s, 100k dòng. Trong lúc đọc, API khác vẫn trả 2–27 ms (evidence/iter-2/large-list-latency.txt); mở bảng: summary 1,1 s, items phân trang 0,1 s. Không lỗi.
- Thấy 1 lần proxy ECONNRESET (người dùng sẽ thấy "Internal Server Error"). Nghi keep-alive 5 s mặc định của Node. Thử tái hiện 42 lần không ra → F6 hoãn, không sửa khi chưa có bằng chứng.
- Thông báo CSV hiện mã nội bộ và hứa AI rà thêm → F5.
- F4+F5 sửa, thêm test; BE 192/12/100/105 + golden pass, FE tsc OK, vitest 114 pass. Commit 1889f51.
- Báo giá 0,5 kg "có giả định" ở vòng 1: đúng thiết kế (WEIGHT_BOUNDARY_AMBIGUOUS: đúng mốc giữa 2 nấc). Mã P0 dùng giờ UTC: ID nội bộ, giữ nguyên.

## Vòng 2 — upload trên giao diện (01:38–01:57)
- File rỗng qua UI → "File "edge-empty.csv" rỗng (0 byte)…" (F4 kiểm trên UI). 400 trên console là phản hồi mong đợi.
- B `fake-rates-b.csv` (không AI), NCC "Đại lý Thử B": RULE_ONLY_NO_AI, 5 giá, dòng "Đọc bởi" mới cho CSV (F5 kiểm trên UI). Trả lời 3 câu → bấm đúp "Duyệt & áp dụng": thấy 2 lệnh approve (201 + 409) → F7. Bảng ACTIVE. So sánh MULTI_ZONE 2 kg → 340.000 QUOTABLE. PASS.
- Tên lạ "Bảng giá thử (B2) #1 – ü.csv" qua UI, bấm đúp "Phân tích file": chỉ 1 job (không tái hiện nhân đôi) → không sửa. Nội dung trùng B → isDuplicate, dùng lại bảng B nhưng ngăn upload bảo "xem lại giá rồi chốt duyệt" → F8.
- A `fake-rates-a.png` (AI thật, gpt-6.1-terra mặc định): 42 s, 9.497/1.938 token, ~$0,0192. 4 nấc giá đúng ảnh (350k/420k/560k/990k, VAT chưa gồm 8%, PPXD gồm, từ 01/12/2026). Thấy "AI đọc được 0 sheet" → F9. Bấm đúp duyệt sau F7: 1 approve + 1 activate, không 409. ACTIVE. PASS. Bằng chứng evidence/iter-2/iter-2-A-active.png.
- Báo giá: 0,5 kg 378.000 (có giả định đúng mốc), 2 kg 604.800, 3 kg 1.069.200 = 990.000×1,08. So sánh giá hiện mã "DAI_LY_THU_A" → F10; sau sửa + khởi động lại backend: "Đại lý Thử A". Tạo phiếu QT-20261223015604-F2826F: 1.069.200 đ, không lộ tên đại lý cho khách.
- Console sạch sau cùng; mọi API 2xx trừ 400/409 mong đợi đã nêu.
- Kiểm tra sau mỗi sửa: BE 193/12/100/105 + golden pass; FE tsc OK, vitest 119 pass; next build exit 0.
- Ghi chú: lịch sử chạy AI lưu ở data/ai-runs.jsonl ngoài thư mục dữ liệu → reset không xoá (sổ chi phí chung). Không sửa; ghi NOTES.

## Vòng 3 — rà sâu (01:58–)
- Tắt ngang backend lúc đang đọc CSV 100k dòng (job RUNNING, file chờ nằm trong raw/_queue), bật lại: job tự chạy lại → DONE, đúng 1 bảng (BAT-DAI_LY_THU_SAP-V1-…), 100k dòng, không nhân đôi. PASS (evidence/iter-3/crash-resume.txt).
- Ngay sau khi bật lại, 1 request qua proxy bị ECONNRESET (socket cũ tới tiến trình đã chết) → thêm vào F6.
- Bàn phím: mở ngăn upload bằng Enter → tiêu điểm vào nút Đóng (đúng); Esc → tiêu điểm rơi về body → F11. Sửa chung trong Modal, test (bỏ sửa thì test hỏng), FE 120 test pass, build lại, kiểm trên trình duyệt: tiêu điểm về "Nạp bảng giá mới". Commit a417f4b.
- Quyền Sales (evidence/iter-3/sales-access.txt): uploads/batches/items/approve/activate/reparse/download đều 403. ai-config trả 200 kèm key đã che (cố ý, @Roles STAFF) → ghi NOTES, không đổi API.
- Duyệt cùng lúc: approveBatch dùng updateMany where PENDING_REVIEW (compare-and-set) trong transaction → an toàn. NIT: câu 409 hiện mã "APPROVED".
- Khổ hẹp: Chrome không thu dưới 501 px; ở 501 px không cuộn ngang. 360 px chưa kiểm được.

## Vòng 3 — upload lại từ dữ liệu sạch (02:00–02:20)
- Reset: dừng app, `--reset` data/overnight, xoá .next, build lại (exit 0).
- B `fake-rates-b.csv` để "Tự động nhận diện" → job FAILED "Không nhận ra nhà cung cấp… hãy chọn" (đúng). Nạp lại với NCC mới "Đại lý Thử B", trả lời PPXD "Cộng thêm 10%" (TEST đêm), VAT gồm → ACTIVE. 2 kg 374.000 = 340.000×1,1; 5 kg 649.000 = 590.000×1,1. PASS (evidence/iter-3/B-quotes.txt). Thấy khay vẫn hỏi đại lý cho lần lỗi → F12.
- F12 sửa, test, build lại, kiểm UI bằng file C mới (lỗi rồi nạp lại): khay chỉ còn "Đã xong 1 file". Commit 77773e8.
- A `fake-rates-a.png` (AI thật): 29 s, 9.497/1.472 token, ~$0,0169; "AI đọc trực tiếp cả file ảnh/PDF" (F9 đúng trên UI). 4 giá đúng, ACTIVE. 0,5 kg 378.000; 3 kg 1.069.200. PASS. Thấy giờ UTC trong lịch sử chạy → F13 (sửa, test bắt được lỗi khi bỏ sửa). Commit c3e4346.
- Kiểm tra: BE 193/12/100/105 + golden pass; FE tsc OK, vitest 122 pass.

## Vòng 4 (02:15–02:30)
- Rà sâu BE (be-audit, be-authz): link báo giá công khai (token 24 byte ngẫu nhiên, lưu băm SHA-256, chặn định dạng, không phân biệt sai/hết hạn/thu hồi) — ổn. Thu hồi có kiểm quyền xem phiếu — ổn. Cổng khách chỉ xem phiếu của chính mình (customerId + QUOTED) — ổn.
- F14 (BE-6): close() đọc rồi ghi không điều kiện → 2 lần đóng đồng thời đều 200. Sửa bằng updateMany có điều kiện; test mới đỏ khi bỏ sửa ([200,200]), xanh khi có sửa. Commit b5db419.
- F15 (NIT đã ghi vòng 3): thông báo 409 hiện mã thô → nhãn tiếng Việt chung ở domain/batch-status-label.ts. Test đỏ khi bỏ sửa. Commit 0467192.
- NIT ghi lại, không sửa: thu hồi lại link đã thu hồi sẽ ghi đè người/giờ thu hồi (không ảnh hưởng an toàn).
- Kiểm tra: BE 193/12/100/105 + golden pass (2 lần); FE tsc OK, vitest 33 file/122 test pass; next build exit 0 (xoá .next trước, khôi phục next-env.d.ts/tsconfig.json).
- Reset dữ liệu overnight (--reset), khởi động lại BE 3014 + FE 3015.
- B `fake-rates-b.csv` (không AI, đại lý NCC_THU_B qua API proxy): DONE 42 ms, thông báo F5 đúng; trên UI trả lời ngày hiệu lực hôm nay, PPXD +10% (TEST đêm), VAT gồm → duyệt → ACTIVE. 2 kg 374.000; 5 kg 649.000. PASS (evidence/iter-4/B-quotes.txt).
- A `fake-rates-a.png` (AI thật, qua UI, đại lý mới "Đại lý Thử A"): 23 s, 9.497/1.350 token, ~$0,0162. 4 giá, "Đọc bởi: AI (file ảnh/PDF)…" (F3), "AI đọc trực tiếp cả file ảnh/PDF" (F9), lịch sử chạy "23/12/2026 02:28" giờ VN (F13 đã kiểm trên UI). Duyệt → ACTIVE. 0,5 kg 378.000 (có giả định, đúng thiết kế); 3 kg 1.069.200. PASS (evidence/iter-4/A-quotes.txt, A-ai-run-F13.png).
- Console: 0 lỗi/cảnh báo; network: 0 phản hồi ≥400. Log BE: 0 error/exception; quét secret log BE/FE: 0.

## Vòng 5 (02:30– ) rà sâu
- be-auth: băm scrypt + timingSafeEqual, băm giả cho tên không tồn tại, token 32 byte lưu băm, khóa theo tên|máy, trust proxy = loopback (Next proxy nối thêm IP thật nên không giả được X-Forwarded-For) — ổn. F16 sửa (05b9184).
- NIT ghi lại: đổi mật khẩu của chính mình nhập sai mật khẩu cũ không có khóa riêng (đã cần phiên hợp lệ + giới hạn chung 300 lần ghi/phút/máy).
- fe-sec: không có dangerouslySetInnerHTML/innerHTML/eval; NEXT_PUBLIC_* chỉ URL/cờ; không có .map trong .next/static; không chuỗi sk- trong bundle; có CSP frame-ancestors/object-src — ổn.
- be-async hàng đợi nạp: F17 sửa (183c936). NIT: nạp cùng file khi file đó còn chờ nhưng chọn đại lý khác thì dùng lại job cũ (đại lý chọn sau bị bỏ qua) — ghi vào NOTES.
- File biên mới `fixtures/edge-multi.xlsx` (tạo bằng `fixtures/make-edge-xlsx.js`, dữ liệu giả): 4 sheet (ô gộp tiêu đề, giá công thức có giá trị lưu sẵn, ô giá chữ "400.000", sheet trống, sheet ẩn, ô #REF!). Chạy bộ đọc Excel trực tiếp (không AI).
  - Thấy F18: "400.000" thành 400 rồi mất im lặng. Thử sửa lần 1 (parseTagValue:false toàn bộ) → so 19 file mẫu thật trong máy: 1 file mất 531 dòng giá (tiêu đề vùng "06" hết khớp) → bỏ cách đó (git checkout). Sửa lần 2 hẹp: chỉ giữ chữ cho dạng "N.NNN" → 19 file y hệt trước, file biên đúng 400.000. Commit 98d4d45.
  - Thấy F19: ô #REF! giữa bảng giá mất im lặng. Kiểm 19 file mẫu: 2.991 ô lỗi ở 3 file nhưng 0 ô nằm trong cột giá → báo ô lỗi trong cột giá không thêm nhiễu. Commit ebcfe5a.
  - Sheet ẩn chỉ báo khi có giá (đúng thiết kế); sheet trống bỏ qua đúng.
  - Quyết định: không bật/tắt AI bằng công tắc trong app vì công tắc ghi vào file .env (K33_ENV_FILE trỏ .env thật). Muốn chạy không AI thì khởi động lại backend không có --ai.
- BE 196/12/100/105 + golden pass sau F19.
- Nạp `edge-multi.xlsx` qua UI (backend chạy không --ai; đếm ai-runs.jsonl trước/sau: 4 → 4, không gọi AI): 4 giá, "Đọc bởi: hệ thống (… AI đang tắt …)". Bảng giá: USA 1/2/3 kg = 200.000/300.000/400.000 (B5 ô chữ, F18 đúng trên UI). Khung "File gốc" thấy "400" → F20 sửa (34add2a), khởi động lại, UI hiện "400.000". Console 0 lỗi, network 0 ≥400.
  - Ghi nhận (không phải lỗi app): khung xem ô gốc của sheet AIR UK hiện sheet 1 vì file biên tự tạo thiếu xl/_rels/workbook.xml.rels (file Excel thật luôn có). Ô #REF! sheet UK không được báo vì cột chỉ có 1 giá đọc được (dưới ngưỡng 3 của F19) — giới hạn đã biết.
  - Ghi nhận: demo.js không --ai chỉ thay isConfigured nên hộp nạp vẫn liệt kê model và câu "Nội dung file được gửi tới nhà cung cấp AI" (chỉ ở bản demo; code thật trả [] khi AI tắt). Không sửa (ngoài phạm vi app).
- BE 196/12/101/105 + golden pass sau F20.
- File biên `fixtures/edge-csv-formats.csv` (BOM, CRLF, "210,000" trong ngoặc kép, "1.265.000", " 590 000 ", dòng trống): 4/4 dòng đúng. PASS.
- Mức cân lẻ (bảng B 0,5/1/2/5/10 kg): 2,3 kg → mức 5 kg; 7 kg → mức 10 kg; 0,2 kg → mức 0,5 kg; 10,5 kg → BLOCKED kèm lý do rõ ("ngoài phạm vi 0,5–10 kg"). Đúng.

## Vòng 5 upload (03:20–03:23), sau reset
- Backend --ai --reset (backend-iter5.log). FE không đổi từ c3e4346 nên dùng bản build vòng 4.
- B: DONE 5 dòng → UI trả lời ngày hôm nay, PPXD +10% (TEST đêm), VAT gồm → ACTIVE. 2 kg 374.000; 5 kg 649.000. PASS (evidence/iter-5/B-quotes.txt).
- A (AI thật, UI, "Đại lý Thử A"): 26 s, 9.497/1.528 token, ~$0,0171; 4 giá; ACTIVE. 0,5 kg 378.000; 3 kg 1.069.200. PASS (evidence/iter-5/A-quotes.txt).
- Console 0, network ≥400: 0, log BE 0 error, quét secret log: 0.

## 03:24–03:35 Rà FE sau vòng 5 (fe-a11y / fe-contrast, Lighthouse snapshot)
- Chia sẻ báo giá công khai (QT-…-2A9B76, 3 kg, lời 20%): trang công khai chỉ có tổng 1.283.040, không lộ đại lý/giá vốn/sheet/ô. Thu hồi → 404; token bịa → 404; thử ../ → 404. PASS.
- Lighthouse a11y: Trợ lý 100; khay nạp 91 → 100 (F21 19947fa, F22 e71f80f); So sánh giá 100; Kiểm duyệt ?tab=intake 91 → 100 (F23 674eb8c).
- Sau F23 chạy lại toàn bộ tab: Tính giá nhanh, Bảng giá đang dùng, Lịch sử báo giá, Yêu cầu báo giá, Khách hàng, Phiên bản & vùng giá, Ghi nhớ theo đại lý — đều 100/100/100, 0 audit hỏng. Console 0 lỗi/cảnh báo. Báo cáo: data/overnight-evidence/iter-5/lh-*.
- FE mỗi đợt: tsc OK, vitest pass, next build 0; khôi phục next-env.d.ts/tsconfig.json sau build.

## 03:35–03:41 Trang đăng nhập + cổng khách hàng
- Lighthouse (navigation, ngữ cảnh riêng chưa đăng nhập): trang đăng nhập 100. Tạo khách TEST "KTEST" + tài khoản CUSTOMER `khachtest` (mật khẩu ngẫu nhiên, chỉ ở scratchpad, dữ liệu demo đêm). Cổng khách: Lighthouse 100.
  - Ghi nhận (không phải lỗi app): tên khách gửi bằng curl trong Git Bash bị lỗi dấu vì curl gửi argv không phải UTF-8; gửi lại bằng file UTF-8 → đúng "Khách TEST đêm".
- F24: gõ cân nặng -3 → nút khóa, không báo gì. Viết test (đỏ) → sửa → test xanh; FE tsc OK, vitest 125 pass, build 0 (evidence/iter-5/fe-build-f24.txt). UI: hiện "Cân nặng phải là số lớn hơn 0, ví dụ 2,5.", ô có invalid + mô tả. Commit e466e13.
- Luồng khách → Sales → khách: khách gửi YC261223-9EC929 (Mỹ, 3 kg) → Ops thấy ở "Yêu cầu báo giá" → "Báo giá" mở So sánh giá điền sẵn → 1.069.200 đ (khớp vòng 5) → Tạo phiếu QT-20261223033923-8E4A10 → cổng khách hiện "Đã có báo giá", mở xem đúng tổng. PASS.
  - API phiếu của khách: chỉ có snapshot_code, created_at, customer_name, prepared_by, currency, chargeable_weight_kg, total, vat_included, shipment, customer_view, document, link_expires_at — không có đại lý/giá vốn/ô (evidence/iter-5/portal-quote.json). Khách mở phiếu của người khác → 404; GET /customers, /intake/uploads, /users → 403.
- Console 0 lỗi ở cả hai trang.

## Vòng 6 (03:40–03:55), reset dữ liệu dev lúc 03:40
- B qua UI (hộp nạp có tên "Nạp Bảng Giá Mới" — F21 đúng trên UI), NCC mới "Đại lý Thử B": 5 dòng, 3 câu. Lần này chọn PPXD "Đã gồm" (khác vòng trước), VAT gồm, ngày hôm nay → duyệt → ACTIVE. MULTI_ZONE 2 kg 340.000; 5 kg 590.000 (không cộng PPXD, đúng). PASS (evidence/iter-6/B-quotes.txt).
  - Thấy thông báo kích hoạt hiện "Kho P0 chính thức (ACTIVE · P0-VER-…)" → F25. Test đỏ → sửa → BE tsc OK, 196/12/101/105 + golden pass (evidence/iter-5/be-test-f25.txt). Commit d407cf4. Khởi động lại backend không reset.
  - Thấy hộp nạp hứa gửi CSV tới AI → F26. Test đỏ → sửa → FE tsc OK, vitest 126 pass, build 0. UI đúng. Commit 6bd69a5.
- A qua UI (AI thật, ảnh, "Đại lý Thử A"): 19 s, 9.497/977 token, ~$0,0144; 4 giá; tự đủ điều kiện → duyệt → thông báo mới "Đã kích hoạt bản v1: bảng giá đang dùng để báo giá." → ACTIVE. 0,5 kg 378.000 (có giả định); 3 kg 1.069.200. PASS (evidence/iter-6/A-quotes.txt). ai-runs.jsonl 5 → 6 (đúng 1 lần gọi AI).
- Console 0, resource ≥400: 0, log BE 0 ERROR, quét secret log: 0.
- 03:55–03:57 Rà toàn backend tìm câu lộ mã trạng thái (grep chuỗi thông báo có ACTIVE/APPROVED/…/P0): 3 câu → F27 (a4d3289). BE tsc OK, 196/12/101/105 + golden pass (evidence/iter-6/be-test-f27.txt). Giữ nguyên các nhãn "Giữ lại (HOLD)" vì đã có lời đi kèm; "RV-06 HOLD" trong giả định báo giá và "Lọc kho P0" trong tóm tắt câu hỏi AI để lại (ít gặp, ghi vào báo cáo).
- 03:58–04:10 Rà sâu be-sec với file xlsx ác ý (dữ liệu giả, tạo trong scratchpad, bản sao ở fixtures/edge-zip-bomb-lying.xlsx):
  - XML "billion laughs" + entity ngoài (file:///) với đúng tuỳ chọn của source-workbook.ts (processEntities, maxTotalExpansions 1e9): entity DTD không được mở rộng, entity ngoài bị từ chối ("External entities are not supported"). Không có lỗ.
  - Bom nén khai sai: file 300 KB, sheet1 khai 1.000 byte nhưng thật 300 MB. Bộ nhớ backend 128 → 140 MB, job FAILED sau 6 ms (adm-zip 0.6.1 dừng ở cỡ khai báo). An toàn. Nhưng thông báo "Hệ thống lỗi… Hãy nạp lại file này" và thử lại 2 lần → F28.
  - Lần sửa 1 (đổi lỗi giải nén thành 400) qua test nhưng server thật vẫn báo cũ → tìm ra worker thread làm mất `code` lỗi. Lần sửa 2: chuyển `code` qua worker. Test: upload-safety + cpu-worker (đỏ khi bỏ sửa). BE tsc OK, 197/12/102/105 + golden pass (evidence/iter-6/be-test-f28b.txt). Server thật: "File Excel bị hỏng (nén lỗi…)", 1 lần thử (evidence/iter-6/edge-zip-bomb.txt). Commit 68af5a8.
  - Ghi nhận: lần nạp lỗi vẫn lưu phiếu nhận file + file gốc (thiết kế lưu trữ bất biến, giống CSV không có giá); không tạo bảng giá.
- 04:10–04:13 Thử API dữ liệu xấu (evidence: chạy fuzz.sh trong scratchpad): cân âm/0/chữ, kích thước âm, mức lời âm/1e9, region là object, số kiện 1e9 → đều 400 có lý do. Cân 1e308 → 201 nhưng BLOCKED đúng (chữ "1e+308kg" xấu); region dài 100k ký tự → 201, 0 phương án. Cửa so sánh giá thiếu giới hạn trên như cổng khách (Max 100.000 kg) → ghi NOTES (đổi hợp đồng API).
- Màn 360 px (emulate 360x780 mobile): 10 tab, không tab nào cuộn ngang (scrollWidth = 360). Thấy khung giá CSV ghi "cột R" → F29. Test đỏ → sửa → FE tsc OK, vitest 129 pass, build 0. UI: "cột B". Commit 19a3b8b.
- 04:13–04:18 Màn 360 px So sánh giá có kết quả: gọn, không tràn (data/overnight-evidence/iter-6/m360-compare.png, m360-intake.png). Tắt emulate.
- be-authz: định thử bằng API với tài khoản Sales các cửa duyệt/kích hoạt/từ chối/tạo user → lệnh bị bộ phân loại an toàn chặn (có thể ghi dữ liệu thật nếu quyền hỏng). Không chạy lại. Thay bằng rà tĩnh: guard toàn cục (APP_GUARD, mặc định chỉ Quản trị), mọi cửa POST/PATCH/PUT/DELETE đều có @Roles ở lớp hoặc hàm; duyệt/kích hoạt/từ chối/nạp file/đọc lại/trả lời câu hỏi = PRICE_EDITORS (Admin, Ops); user/audit = ADMIN; cổng khách = CUSTOMER; hộp yêu cầu của nhân viên = STAFF. Có sẵn test sales-view.test.js, auth.test.js. Không thấy lỗi. (Chỉ chứng minh bằng đọc code + test có sẵn — ghi vào mục "chứng minh yếu".)

## Vòng 7 (04:14–04:24) — reset 04:14, đi đường "AI không chạy rồi đọc lại"
- Backend không AI (--reset, không K33_ENV_FILE). Nạp ảnh A qua UI: bản demo chặn gọi AI → bảng AI_UNAVAILABLE, 0 giá, màn trợ lý "Em chưa đọc được giá nào…" + nút "Cho AI đọc lại"; không đoán giá. USA chưa có phương án nào. Khay vẫn ghi "Đã đọc xong: 0 dòng cước" tích xanh → F30 (911739d): test đỏ → sửa → FE tsc OK, vitest 130 pass, build 0; UI đúng.
  - ai-runs.jsonl 6 → 7: lượt ghi của lần bị demo chặn ($0, 0 token, không gọi mạng).
- B qua API, trả lời trên UI: ngày hôm nay; PPXD "Cộng thêm %" — gõ thử -5 → báo "Mức % phải từ 0 đến 100." (đúng), rồi 5 (TEST đêm); VAT gồm → duyệt → "Đã kích hoạt bản v1: bảng giá đang dùng để báo giá." MULTI_ZONE 2 kg 357.000; 5 kg 619.500 (= ×1,05). PASS (evidence/iter-7/B-quotes.txt).
- Bật lại AI (không reset), bấm "Cho AI đọc lại" ở ảnh A (lần gọi AI duy nhất của vòng): 17,7 s, 9.497/1.051 token, ~$0,0148, 4 giá, "Đủ điều kiện duyệt". Thấy màn vẫn hiện câu ngày hiệu lực cũ dù DB đã ANSWERED (ngày 2026-12-01) → F31 (ec75a12): test đỏ → sửa → FE vitest 131 pass, build 0. Tải lại trang → đúng. Duyệt → ACTIVE. 0,5 kg 378.000 (có giả định); 3 kg 1.069.200. PASS (evidence/iter-7/A-quotes.txt). ai-runs.jsonl 7 → 8.
- Console 0, resource ≥400: 0; log BE: 1 ERROR là lỗi mong đợi của demo chặn AI; quét secret log: 0.

## 04:25–04:35 — Viết REPORT_0700.md
- Viết bản báo cáo 5 mục. Đối chiếu mã lỗi với FINDINGS.md (sửa nhầm F14/F16 trong bản nháp).
- Quét bí mật trong overnight/ (khóa sk-, Bearer, mật khẩu demo): 0 kết quả.
- Quyết định: không commit overnight/ (có log lớn và fixture 100k dòng); để chủ xem rồi quyết. Không push.
- 04:35 Dừng mở việc mới; lý do ghi trong STATE.md.

## Vòng 8 — 23/12 08:33 (chạy ban ngày, dừng 11:00)
- Nhánh audit/2026-12-23-day tách từ main 9a8f79a. FE mốc: tsc sạch, vitest 35/131 qua.
- F32 sửa (mã tiền tỷ giá). F33 hoãn, ghi NOTES. Quyết định: không đổi cách ghi tên người sửa vì đụng nhiều API.
- 08:42 Upload B (CSV) qua API → PENDING_REVIEW 5 giá. Upload A (PNG) qua API → AI_UNAVAILABLE: log "OpenAI 400 Invalid MIME type" — script gửi octet-stream (hôm qua A đi qua Chrome nên có image/png). → F34.
- 08:45 Sửa F34, build, khởi động lại (không reset). "Cho AI đọc lại" A: 1 lần gọi thật, 15,8 s, ~$0,0154, 4 giá. ai-runs.jsonl 10 dòng (1 lần lỗi 400 không tốn token đầu ra + 1 lần thành công).
- UI (Chrome): A duyệt → "Đã kích hoạt bản v1". B: ngày hôm nay, PPXD gồm, VAT gồm → kích hoạt. Thấy thông báo ghi ngày ISO → F35.
- Giá: MULTI_ZONE 2 kg 340.000, 5 kg 590.000; USA 0,5 kg 378.000 (có giả định), 3 kg 1.069.200. Khớp vòng 6. PASS (evidence/iter-8/quotes.txt). Console 0 lỗi, network 0 lỗi ≥400.
- F33 hoá ra báo nhầm (đã có ActorNameInterceptor) → no_change, bỏ khỏi NOTES.
- BE sau F34: 197/12/103/106 + golden qua. FE sau F35: tsc sạch, vitest 35/132 qua.
- File C (CSV TEST): ngày hôm nay, PPXD "Chưa rõ – hỏi đại lý", VAT gồm → duyệt được → so giá MULTI_ZONE 1 kg: C BLOCKED, không có giá (đúng: không đoán). Thẻ duyệt hứa "3 dòng giá sẽ dùng để báo giá" → F36 (9118b6d). Kiểm lại bằng file D trên bản build .next-f36: hiện đúng câu mới. F35 kiểm UI: "Đã ghi: Áp dụng từ hôm nay (23/12/2026)".
- 08:57–09:04 Tính giá nhanh: F38 (4c1e575) cân nặng sai không còn bị đoán; F39 (0f47c2e) bỏ mã QUOTABLE/OPS_CONFIRMED; F40 (065a0d5) "Ô R4C2" → "Ô B4". Mỗi mục: test đỏ trước, vitest toàn bộ qua (37 file / 140 test), build riêng .next-f3x, kiểm trên Chrome, console 0 lỗi.
- F37 (last-admin ngoài transaction) ghi NOTES, không sửa (vùng auth, xác suất rất thấp).

## Vòng 9 (23/12 sáng, file thật, AI tắt, chặn mạng ra ngoài)
- 09:05 Reset DB thử overnight, nạp 19 file Excel thật (AI tắt). 19/19 DONE, số dòng theo sheet khớp reader-baseline 19/19. Chứng cứ có tên/giá thật để ở data/overnight-evidence-real/ (không commit). 6 ảnh thật không chạy (chưa được duyệt gửi AI).
- 09:18 Đi trọn 1 file thật (1 sheet, 88 dòng) trên giao diện: ngày = hôm nay, PPXD và làm tròn = "Chưa rõ – hỏi đại lý" → duyệt + kích hoạt → so giá: BLOCKED, không có giá, lý do "Chưa rõ PPXD" (đúng, không đoán).
- Sửa câu làm tròn sau khi duyệt: được. Sửa PPXD sau khi duyệt: không có cách trong Trợ lý, hướng dẫn sai → F41 (b71cde7).
- Đường mở khóa thật: Màn chi tiết → "Tạo bản chỉnh sửa (v2)" (chép cả câu trả lời) → sửa PPXD bằng giá trị TEST → duyệt → so giá QUOTABLE_WITH_ASSUMPTIONS ở 0,5/5/25 kg; 21,3 kg tính 22 kg (đúng câu làm tròn); giá theo kg × số kg khớp.
- v3 đặt lại PPXD "Chưa rõ" để xem câu hướng dẫn sau duyệt: hiện đúng. Console 0 lỗi, network 0 lỗi ≥400. FE: tsc sạch, vitest 37 file / 142 test qua.
- F42 (VAT không chọn sẵn ở bản chỉnh sửa) ghi lại, chưa sửa.
- 09:30 So sánh giá trên giao diện sau khi duyệt v3 (PPXD "Chưa rõ"): vẫn ra giá "Đã gồm PPXD" → F43 BLOCKER. Nguyên nhân: trả lời giữ khóa không đụng dòng nào, dòng vẫn mang câu trả lời cũ (chép từ v2).
- 09:36 Sửa F43 (bf63ab9), test đỏ trước, BE toàn bộ qua. Build lại backend, khởi động không reset. Kiểm lại v4: đã gồm → chưa rõ → duyệt → BLOCKED, lý do PPXD. Console 0 lỗi, network 0 lỗi ≥400.
- File thật thứ hai (dịch vụ bưu chính, 2 sheet, 120 dòng): ngày theo tên file, tỷ giá USD "Ops nhập sau", PPXD/VAT giá trị TEST → duyệt → so giá USA ra giá (cước là VND, USD chỉ ở phụ phí đang giữ) — đúng.
- 09:40–09:53 Nạp lại file NZ (trùng): mở bản v1 đã thay, câu báo "đang chờ duyệt" → F44 (af4df50). Tóm tắt bảng đang dùng mà sheet khóa ghi "đang được dùng để báo giá" → F46. Cửa sổ nạp file nói gửi AI khi chưa có Key → F45 (ghi lại). FE 38 file / 145 test; BE 198/12/105/106 + golden. Console 0 lỗi, network 0 lỗi ≥400.
- Nút Copy / Tạo phiếu của dòng bị khóa ở So sánh giá: bị vô hiệu (đúng).
- 09:55–10:05 F47: câu VAT do file xác định, sửa sang "chưa rõ" vẫn ra giá → sửa (2ff39e7), kiểm v5 trên giao diện: BLOCKED vì VAT. F48: bỏ mã RV-xx khỏi lý do khóa (d625358). BE 198/12/106/106 + golden, FE 38/145. Console 0 lỗi, network 0 lỗi ≥400.
- 10:05 Dừng mở việc mới. Bảng thử NZ đã qua v1→v5 (chỉ DB thử overnight).
- 10:15–10:40 F49 theo quyết định chủ dự án "chặn duyệt khi chưa rõ luôn": PPXD/VAT "Chưa rõ" giờ chặn duyệt (c27980a). Kiểm v6 trên giao diện: "Trước khi duyệt còn" ghi sheet chờ đại lý trả lời VAT, không có nút duyệt; trả lời VAT bằng giá trị TEST → "Đủ điều kiện duyệt", nút duyệt hiện. Console 0 lỗi, network 0 lỗi ≥400.

## Vòng 10 (23/12 trưa)
- Sửa nốt 3 việc đã hoãn: F37 (9a25f6f), F42 (cdc093d), F45 (7546802). BE 199/12/106/106 + golden, FE 39/148, tsc sạch, build OK. UI: cửa sổ nạp file khi chưa có Key không còn chọn model/hứa gửi AI. Console 0 lỗi, network 0 lỗi ≥400.
- Còn lại cần chủ dự án quyết: đổi câu tỷ giá sang "giữ ngoại tệ" có xoá tỷ giá chung hay không. F6 vẫn không tái hiện được.
- F50 (tỷ giá "giữ ngoại tệ" khi đã có tỷ giá chung): từ chối kèm lý do (a395f48). BE 199/12/106/106 + golden. F6 vẫn không tái hiện được, giữ theo dõi.

## Vòng 11 (23/12 trưa, file thật, AI tắt)
- F51 (b63fc5b), F52 (f6e1119), F53 (57ec4b0). Quét 1.548 tên dịch vụ và VAT/PPXD theo sheet của 19 file thật, so với ô gốc. F53: một sheet ghi rõ "đã bao gồm VAT" bị đọc thành "chưa gồm" (người dùng sẽ cộng VAT lần nữa). Đọc lại file thật trên DB thử: câu VAT/PPXD tự chốt đúng theo file. BE 199/12/106/108 + golden, reader-check 19 file 40.549 giá qua. Console 0 lỗi, network 0 lỗi ≥400.
- Bảng "Đại lý thử F42" (file giả) tạo trên DB thử trước khi chủ dự án dặn chỉ dùng file thật; còn ở trạng thái đang dùng trong DB thử.
- 12:45 Quét sheet thật còn "chưa rõ" VAT/PPXD mà ghi chú có nói: ~17 sheet do 2 bộ đọc khác không đọc ghi chú → F54 (mở, làm lần sau). Dừng 13:00.

## Vòng 12 (23/12 chiều, file thật, AI tắt)
- F54/F55 (9369c3d): bảng ngang và bảng bậc thang đọc ghi chú VAT/PPXD của sheet; 11 nhóm sheet đổi, soát từng nhóm với ghi chú gốc. Mã dịch vụ không đổi.
- F56: quét ngày hiệu lực + tiền tệ 19 file thật; 5 file từng tự nhận ngày của một sheet cho cả file dù sheet cước khác không ghi ngày → nay hỏi, gợi ý ngày trên tên file. BE 200/12/106/109 + golden, reader-check 19 file 40.549 giá qua, mã dịch vụ 0 đổi. Đọc lại bảng cũ không còn giữ ngày máy nhận sai (BE 201/12/106/109 + golden); UI đã kiểm, console/network sạch.

## Vòng 13 (23/12 tối, file thật; AI chỉ cho 1 ảnh + 1 Excel theo lệnh chủ dự án)
- 20:00 F57: ghi chú "AIR-CAD … X" (X là số tiền VND) lưu thành CAD → sửa (8c392b5). Chụp phụ phí + giá 19 file trước/sau: 8 ghi chú đổi, 0 giá cước đổi.
- 20:12 Dữ liệu thử mới data/eve-ai. AI bật: 1 Excel (38 lần gọi, ~12 phút, ~0,6 USD, 4.084 giá = đúng mốc không AI) và 1 ảnh (1 lần gọi, 23 s, 20 giá, cả 20 khớp ảnh). Ảnh không nhận ra nhà cung cấp → phải chọn "Nhà cung cấp mới" (đúng, không đoán).
- Ảnh: trả lời PPXD/làm tròn bằng giá trị TEST → duyệt → kích hoạt → so giá 1/7/30/31,2/150 kg đúng tính tay (VAT 8%, có cảnh báo "đúng mốc" và "tính nấc trên rẻ hơn").
- AI thêm 7 câu cho file Excel, đều có dẫn chứng, không tự điền số. Một câu thừa: sheet danh bạ nhân viên bị hỏi như quy tắc (ghi lại, chưa sửa).
- 20:30 AI tắt: nạp 18 file thật còn lại → 17 xong, số giá khớp mốc 16/16 (+1 khớp golden); 1 file phải chọn nhà cung cấp (đúng).
- F59 (0778200), F60, F61, F62. BE 202/12/106/110 + golden (trước F61); FE 39/149, tsc sạch. UI .next-f60: câu tự chốt ghi "Theo file: …", câu VAT hai nhánh mở lại.
- 21:00 F63 (d398c04): ô phí "C$"/"$" đứng riêng giờ được báo là chưa đọc. BE 205/12/106/111 + golden, reader-check qua.
- F64: bỏ câu thừa cho sheet danh bạ nhân viên (chỉ lô nạp mới).
- 21:40 Quét 19 file thật: khe/chồng mức cân, giá theo mốc và theo kg tụt/nhảy bất thường → không thấy đọc nhầm (khe mức cân đã được chặn kèm lời giải thích; giá/kg tăng ở mức trên của 2 bảng là đúng như file).
- F65: thẻ VAT chỉ ra ô có câu VAT gốc. BE flow 206 / guidance 12 / upload 107 / priority 111 + golden; FE tsc sạch, vitest 39/150, build .next-f65; UI kiểm, console/network sạch.
- 21:50 F66: ô % VAT không giành focus lúc mở trang. FE tsc sạch, vitest 39/151, build .next-f66; UI: mở không focus, bấm chọn thì focus; console/network sạch.
- F67: AI không còn tự điền mức % VAT mà câu trích không ghi. Test chạy file thật với AI giả (không gọi mạng). BE 206/12/108/111 + golden.
- 21:55 F68 ghi mở (chưa tái hiện trên file thật).

## Vòng 14 (23/12 tối, "test hết lỗi tồn đọng")
- F6: 60 lần gọi qua proxy canh mốc nghỉ 5 s → 0 lỗi, vẫn không tái hiện.
- F68 sửa (đã tái hiện bằng sheet thử, cả không AI). F69 thu hồi link 2 lần. F70 giới hạn cân/kích thước/tên vùng ở API so giá. F71 mã tiền AI từ ảnh.
- Còn cần chủ dự án quyết (không đổi): gộp file trùng khác đại lý; quyền xem key AI của Sales; sửa thẳng VAT/PPXD trên bảng đang dùng; CSV lớn; lịch sử chạy AI ngoài thư mục dữ liệu.

## Đêm 24/12 — Phase A (22:55)
- Nhánh overnight/2026-12-24 từ main 66f93cf. BE/FE build mới, chạy trên data/n1224 (máy này). Snapshot data/n1224-snap, integrity ok.
- Manifest 25 file (19 xlsx, 6 jpg) → overnight/upload-manifest.csv chỉ có mã F01–F25 + sha256 (không tên thật).
- Chọn file AI: AI#1 = F22 (đúng file chủ dự án chỉ định; một file khác cùng nhà cung cấp (F10) đi đường Excel). AI#2 = F03 (ảnh có độ phân giải cao nhất, nhiều tình huống nhất: 3 tầng giá, quy đổi /6000, cột "không áp dụng"). 5 ảnh còn lại (F04, F15–F18) không được gửi AI → nạp khi AI tắt để kiểm app báo đúng.
- Không có Playwright ghim sẵn → dùng Chrome DevTools MCP cho phần giao diện; nạp hàng loạt qua đúng endpoint hàng đợi giao diện dùng.

## Đêm 24/12 — Vòng 1 (22:58 – ~23:40)
- Audit BE (be-audit checklist BE-1..36, đọc code từng chỗ): BE-3 không có gọi ngoài trong transaction; BE-5 mọi khoá ngoại có index; BE-14 chỉ health/auth/link công khai là @Public; BE-21 không log bí mật, không console.*; BE-31 mọi fetch ra ngoài đi qua gateway; BE-23 gọi AI có timeout. Xác nhận F72, F73, F74. Bác bỏ R2, R3.
- Audit FE (fe-clean, fe-sec, fe-a11y): không có sink XSS; NEXT_PUBLIC_* chỉ URL/cờ; npm audit --omit=dev 0 lỗ hổng cả BE/FE; header bảo mật có (CSP thiếu script-src → D2, đã có quyết định cũ); không `any`/ép kiểu. Bác bỏ R1 (map chỉ ở server/build), R4. Hoãn D1 (component lớn).
- Không kiểm được: check-env-secrets (phải đọc .env — không mở); gọi API vai khác để thử quyền (đã có test auth tự động thay); NVDA/VoiceOver.
- Sửa lô 1 (0fbca4d): F72, F73, F74, F75. BE 210/12/109/112 + golden; FE 152; reader-check 19 file 40.549 giá không vấn đề.
- Nạp: 18 Excel pass (38.932 giá = mốc, 0 lệch ô); 5 ảnh AI tắt đúng mong đợi; nạp trùng không tạo bản sao; F03 (ảnh, AI) 34/34 đúng; F22 (AI#1) 1.617/1.617 đúng.
- Lỗi mới từ lượt nạp: F76 (ảnh/CSV không có cảnh báo khoảng hở cân), F77 (ngăn nạp giữ nhà cung cấp cũ). Đã sửa, đang chạy test.

## Đêm 24/12 — Vòng 2 (23:42 – 00:05)
- Khôi phục data/n1224 từ snapshot, chạy lại BE không AI. Nạp đồng thời 23 file: 23/23 xong, kết quả giống hệt vòng 1 (Excel 18/18 = mốc, 0 lệch ô).
- Ca biên tự tạo: hỏng/rỗng/sai loại/không sheet/tên lạ/đường dẫn/tên NCC gần giống/trùng cùng lúc/3.000 dòng đều đúng. Tìm ra F78 (file 10–25 MB hỏng qua proxy Next), F79 (tên NCC dài bị gộp mã — BLOCKER), F80 (tên NCC không giới hạn). R5 bác bỏ.
- Sửa lô 3 (e6c393b). BE 210/12/112/112 + golden; FE tsc + 153 test; FE build OK; reader-check 19 file 40.549 giá không vấn đề. Thử thật F78 qua :3015.
- 00:05–00:16 Đi luồng giao diện: F79 hiện đúng câu trong ngăn nạp; khay ghi sai lý do → F81; câu "gần giống" ghi mã → F82. Sửa lô 4 (6874793): BE 210/12/113/112 + golden; FE tsc + 154 test; FE build OK; kiểm trên trình duyệt. Duyệt → kích hoạt → so giá bảng thử đúng tay tính. R6 bác bỏ; D4, D5 hoãn.
- 00:17–00:33 BE-6 kích hoạt song song (R7, test 3bf9369). BE-9 phiếu báo giá (D6). 360 px không tràn ngang (D7). PPXD/VAT cộng % tính đúng. Bảng chỉ có "ZONE n" không có nước → D8.

## Đêm 24/12 — Vòng 3 (00:20 – 00:31)
- Khôi phục snapshot. Nạp lần lượt 18 Excel + 5 ảnh: 0 khác biệt so với vòng 2. Idempotency F20 đúng. Gửi lại F03 qua AI đúng 1 lần (lý do F76): 34/34 giá đúng ảnh, có cảnh báo khoảng hở cân. Bật AI chỉ trong lúc nạp F03 rồi tắt.
- 00:31–00:50 Audit thêm: BE-15/BE-16/BE-21 không có lỗi; Lighthouse màn Trợ lý A11y 100 / BP 100 (R8 bác bỏ). Đi luồng Sales trên bảng thử biển (giá TEST) → F83 (biển hiện "Đường bay"). Sửa f117e50: BE 211/12/114/112 + golden; FE tsc + 155 test; FE build OK; kiểm lại trên trình duyệt đúng nhóm "Đường biển", console sạch. Lệch 1 đ khi cộng % → D9 (hoãn).
- 00:42–01:02 Vòng 4 audit: Sales tạo phiếu → lịch sử → xem & in đúng; link gửi khách không lỗi. fe-sec: CSV xuất bảng giá không chặn công thức → F84 (57125a5). Ca biên mới: ô công thức chưa có kết quả bị mất im lặng → F85 (0815cf0), BLOCKER để người duyệt xác nhận. BE 211/12/115/112 + golden; FE tsc + 157 test; FE build OK; reader-check 19 file 40.549 giá không vấn đề; kiểm trên trình duyệt. D10 hoãn.
- 01:12–01:23 Vòng 5: thử tắt backend giữa lúc đọc F07 (giây 20: có phiếu, chưa có bảng). Khởi động lại: việc trong hàng đợi tự chạy tiếp, dữ liệu đúng 4.084/4.084, 0 mồ côi; câu báo sai "đã có sẵn" → F86 (8f09b0c). BE 211/12/116/112 + golden. Thử lại sau sửa đúng.
- 01:23–01:31 Rà luồng phiên bản/hẹn ngày: bảng áp dụng sau một bảng đã hẹn không bị thay tới ngày → F87 (e4ce329). BE 214/12/116/112 + golden. Chạy thật trên app bằng 2 bảng TEST cùng NCC: hẹn 15/01/2027 + bản sửa hôm nay → bản sửa dùng tới 14/01/2027. Ghi N4.
- 01:31–01:35 Lighthouse các màn Sales/Ops chưa đo: So sánh giá A11y 95 → F88 (tương phản xanh, cấp tiêu đề). Sửa, FE tsc + 158 test, build; đo lại: So sánh giá / Bảng giá đang dùng / Kiểm duyệt đều 100.
- 01:35–01:36 Lighthouse 8 màn còn lại + trang link khách: đều 100. Link khách không lộ dữ liệu nội bộ. Phiếu bảng TEST đúng tay tính.
- 01:36–01:51 Đi luồng cổng khách bằng tài khoản thử (KH TEST): gửi yêu cầu → ops báo giá → khách thấy phiếu; đúng số, không lộ dữ liệu nội bộ. Cân lẻ ghi "30.5 kg" → F89 (ec837fa). BE 215/12/116/112 + golden; FE tsc + 159 test; build; kiểm trên trình duyệt "30,5 kg", console sạch.
- 01:52–02:01 Vòng audit mới trên ô nhập số (fe-ux, fe-i18n): F90 ô cân So sánh giá tự thành 0,5 → "0.530"; F91 ô kích thước Tính giá nhanh "30,5" → 305 cm; F92 phiếu lưu theo ô đã sửa sau khi so, khác giá đã thấy. Cả ba tái hiện trên trình duyệt trước khi sửa; mỗi lỗi có test đỏ trước. FE tsc + 164 test; build; kiểm lại trên trình duyệt, console sạch. Phiếu thử nằm trong dữ liệu thử n1224.
- 02:01–02:13 Rà tiếp các ô số: F93 ô PPXD/VAT % "8,5" → 85 (tái hiện trên trình duyệt), F94 ô biên lãi "12,5" → 125%. Sửa, test đỏ trước; FE tsc + 172 test; build; kiểm trên trình duyệt, console sạch.
- 02:13–02:20 F95 ô sửa số tiền phụ phí "120.000" → 120; F96 ô tỷ giá ở Trợ lý "165,5" → 1655. Test đỏ trước; FE tsc + 177 test. R9 bác bỏ.

## Đêm 24/12 — Vòng 6 (02:18 – 02:44) — khôi phục snapshot, nạp lại trên code mới nhất (sau F89–F96)
- 18 Excel: 18/18 pass, 38.932 giá, số câu hỏi từng file giống vòng 4; 6 ảnh AI_UNAVAILABLE; 0 mồ côi. Không gửi AI (đường AI không đổi từ vòng 3).
- Nạp trùng F09: cùng việc, `isDuplicate`, đổi nhà cung cấp → giữ cũ; 1 phiếu, 1 bảng, 2.164/2.164 giá.
- Có lại dữ liệu chờ duyệt → kiểm F95, F96 trên trình duyệt (chặn lệnh gửi trong trang để không đổi dữ liệu), console sạch.
- 02:45–03:03 Rà cách đọc số nghìn: F97 ô cân "1.200" → 1,2 kg (So sánh giá, Tính giá nhanh, cổng khách), F98 câu tìm nhanh "1.200kg". Sửa theo hướng không đoán (bắt viết lại), ghi N5/N6, D11 hoãn. FE tsc + 179 test; BE 216/12/116/112 + golden; build; kiểm trên trình duyệt + gọi API, console sạch. Tạo lại khách TEST + tài khoản khách sau khôi phục để kiểm cổng khách.
- 03:04–03:16 Rà câu trả lời tỷ giá ở máy chủ: câu hỏi đòi tỷ giá "$" không trả lời được → F99 (phụ phí từ câu ghi chú lưu tiền tệ "$" thô). Sửa, BE 217/12/116/112 + golden, reader-check 19 file không vấn đề. R10 bác bỏ.

## Đêm 24/12 — Vòng 7 (03:20 – 03:48) — khôi phục snapshot, nạp lại sau F99 (bộ đọc phụ phí đổi)
- 18/18 Excel pass, 0 khác vòng 6 (số giá, câu hỏi, lệch ô); 6 ảnh AI_UNAVAILABLE; 0 mồ côi; 0 phụ phí "$". Nạp trùng F13 đúng (1 phiếu, 1 bảng, 580/580). Không gửi AI (đường AI không đổi).
- 03:50–04:00 Thử "Đọc lại file" trên F13 thật sau khi duyệt 1 phụ phí và sửa tay 1 giá (TEST): giữ đúng cả hai, 0 mồ côi, số câu hỏi không đổi. Không có lỗi mới.
- 03:52–04:09 Rà module khách hàng (không lỗi: Sales chỉ thấy khách mình, đổi người phụ trách chỉ Quản trị) và danh mục/PPXD: F100 tên người duyệt bịa, F101 thay quy tắc không kiểm phạm vi, F102 PPXD > 100%. Test đỏ trước, sửa, BE 220/12/116/112 + golden, kiểm trên trình duyệt (PPXD TEST trên dữ liệu thử). Commit a671b6e.
- 04:09–04:20 Rà settings (chỉ Quản trị sửa, giới hạn độ dài đủ), notification, rates: F103 (500 khi max_weight sai) sửa, commit 6154a4c; D12 hoãn (danh sách giá không trần). Các tham số số khác đã chặn đúng.
- 04:20–04:26 Kiểm sâu: đi hết luồng nạp → trả lời → duyệt → áp dụng → so giá trên file thật F01 (giá trị TEST) qua màn Trợ lý; giá báo khớp ô gốc × PPXD TEST, làm tròn cân đúng ở 4 biên. Không ra lỗi mới. Số câu ở danh sách (3) khác số câu mở trong API (6): có chủ đích, đếm như màn hội thoại gom câu.
- 04:26–04:32 Vai Sales trên bảng thật F01: không lộ đại lý/sheet/ô/giá vốn; giá đúng tay tính. F104 nhãn "Chưa gồm PPXD" cạnh giá đã cộng PPXD: test đỏ trước, sửa, FE 180 test + build, kiểm trên trình duyệt. Commit e9451f4.
- 04:33–04:49 Vai Sales tạo phiếu trên bảng thật F01 (đúng số, không lộ nội bộ). Ops xem Bảng giá đang dùng: F105 thiếu % PPXD, sửa BE+FE, test đỏ trước, kiểm trên trình duyệt. Commit 3a13e0b.
- 04:50–05:24 Vòng 8: khôi phục snapshot, 18/18 Excel đạt, 0 khác vòng 7, 6 ảnh AI_UNAVAILABLE, idempotency F21 đúng, kiểm sâu bản chỉnh sửa trên bảng đang dùng (F01) đúng. Trong lúc chờ: rà notification/clarification-answer (không lỗi), viết nháp REPORT_0730. F106 giờ UTC ở màn Ghi nhớ: sửa, commit 2f8b92b. D13 hoãn.
- 05:24–05:36 Rà màn Phiên bản & vùng giá: D14 (bảng vùng thiếu cột đại lý). Từ đó thấy F107 (created_at lưu chữ "CURRENT_TIMESTAMP", danh sách sắp ngẫu nhiên): test đỏ trước, sửa, BE 222/12/117/112 + golden, commit 7840c1b; D15 hoãn. Phụ phí 530 nghìn dòng là danh sách mã bưu chính vùng sâu / bảng mã bưu chính → vùng có trong file, đúng.
- 05:36–06:02 Vòng 9 trên code cuối: 18/18 Excel đạt, 0 khác vòng 8, 6 ảnh đúng, F107 kiểm trên dữ liệu thật, idempotency F25 đúng, reader-check 19 file 40.549 giá. Viết NOTES N8–N9, cập nhật STATE. Không mở thêm sửa mới (sau 06:00 chỉ chốt).

- 06:05 — Báo cáo REPORT_0730.md xong, quét không có khoá/mật khẩu/tên NCC. Nhánh overnight/2026-12-24 push thường lên origin, main không đụng. Không mở batch mới; tắt backend/frontend thử.

## Đêm 24→25/12/2026 — nhánh overnight/2026-12-25 (từ main d48927e)

- 17:18 — Phase A. Giờ máy = UTC+7 (Bangkok). Làm tới 06:30, không mở batch mới sau 06:20, rà + báo cáo 06:30–07:00.
- 17:18 — Worktree cũ D:/work/freelance/k33/mvp-v1-overnight, nhánh mới overnight/2026-12-25 từ main d48927e (cây sạch). Dữ liệu thử riêng data/n1225 chép từ snapshot rỗng data/n1224-snap; snapshot đêm nay data/n1225-snap.
- 17:18 — Báo cáo trước: REPORT_0730.md (24/12) → REPORT_prev.md; REPORT_0700.md (23/12) → REPORT_prev_1223.md. Báo cáo đêm nay sẽ là REPORT_0700.md.
- 17:18 — Manifest: 25/25 file đúng sha256 như upload-manifest.csv; thư mục còn 1 zip + 2 json (không phải báo giá, không nạp).
- 17:18 — Backlog từ REPORT_prev + FINDINGS (D1–D15) + NOTES (N1–N9) + §4 "chứng minh yếu". Không có câu trả lời mới của chủ dự án cho N1–N9 → giữ mặc định.
- 17:48 — Vòng 1 (sửa backlog): F108 (giờ tạo dòng giá/phụ phí/vùng, 16c3f6d), F109 (USD mất số lẻ khi Ops sửa PPXD + cộng % lệch 1 đ, D9, 63ea5bf), F110 (hai bảng hẹn cùng ngày, 7a16e47). Mỗi sửa có test đỏ trước; BE 225/12/118/112 + golden.
- 17:48 — Vòng 1 nạp: 18/18 Excel = vòng 9 đêm trước (38.932 giá, 0 lệch, 0 mồ côi); 5 ảnh AI_UNAVAILABLE; idempotency F05 đạt.
- 17:48 — Rà module chưa rà các đêm trước (customer, pricing-policy, notification, settings, guidance; FE QuoteSharePanel, /q/[token], UsersScreen): R11, R12 bác; D16 hoãn; F111 (chép link lỗi không báo), F112 (quá 50 file chờ thì chuông bỏ lặng). D6 giữ hoãn: thêm cột phải prisma generate trên node_modules dùng chung (junction sang repo chính).
- 18:07 — Kiểm F109 trên trình duyệt (F12 ô B3, EUR 3,5, PPXD TEST 10%): DB baseline 3,85 (code cũ ra 4). Phát hiện F113: hộp đối chiếu ô gốc ghi cứng "đ". Sửa + test đỏ trước; FE tsc + 188 test; build lại .next-n25; trình duyệt hiện "3,5 EUR (EUR/kg)", "3,85 EUR"; console chỉ có 404 do em gọi thử.
- 18:18 — Rà tiếp chỗ ghi cứng "đ" sau F113: F114 (engine cộng phí bắt buộc ngoại tệ như tiền đồng; tiềm ẩn, dữ liệu thật chỉ có phí bắt buộc VND) và F115 (ghi chú phụ phí, thẻ phí bắt buộc, nhãn ZIP ghi "đ"; 2.200+ phụ phí ngoại tệ thật). Test đỏ trước; BE 230/12/118/112 + golden; FE 52 file/190 test; build lại; trình duyệt "7 mã ZIP · 5,5 AUD/kg", console sạch. D17 hoãn (nhãn ZIP chỉ lấy nhóm đầu).
- 18:41 — Vòng 2: khôi phục snapshot (0 bảng/3 user); nạp 18 Excel = vòng 1 (38.932 giá, 0 lệch, 0 thiếu ô, 0 mồ côi); 5 ảnh AI_UNAVAILABLE; idempotency F12 đạt (cùng job id, dup=true, NCC khác bị bỏ qua; 23 receipt/23 batch).
- 18:41 — Kiểm sâu (vòng 2 xanh): đọc số ô. F116: ô số 3 số lẻ bị đọc ×1000 (4,125 USD → 4125; cột trộn → VND). Quét 25 file thật: 44 ô dạng này, không ô nào là bảng cước. Sửa + test đỏ trước; BE 230/12/118/115 + golden. Vòng 3: khôi phục snapshot, nạp lại 18 Excel + 5 ảnh với bộ đọc mới: 38.932 giá như vòng 1, chỉ F19 298→297 câu (câu ô chưa đọc do lỗi). N11 (làm tròn 2 số lẻ), D18 hoãn.
- 18:54 — F117: chữ "4.125" ở cột ngoại tệ (cả cột cùng dạng) bị lưu 4125 USD. Sửa: để thành ô chưa đọc. Test đỏ trước; 19 file Excel thật đọc giống hệt trước/sau (so hash); BE 230/12/118/117 + golden.
- 18:59 — F118: CSV mất loại tiền ("12.5 USD" lưu 12,5 đ; "$12.5" bị bỏ). Sửa đọc tiền ở ô/tiêu đề; test đỏ trước (kiểm lại bằng stash); BE 230/12/120/117 + golden. D19 hoãn (CSV không có báo ô chưa đọc).
- 19:03 — Audit màn FE chưa rà (fe-ux forms §1–§4, heuristics; be-audit BE-16): Login/Đổi mật khẩu/Khách hàng/AI key đạt (R14); R13 bác (phân trang nhật ký chưa dùng); F119 màn Nhật ký (nút Lọc + báo trần 200). Test đỏ trước; FE 193 test; build; trình duyệt kiểm bằng admin demo local, console sạch.
- 19:14 — F120: câu phụ phí "4.125 USD/kg" đọc 4125 và coi là chắc. Sửa: cần người kiểm. Test đỏ trước; BE 230/12/121/117 + golden. Vòng 4 (khôi phục snapshot, nạp 18 Excel + 5 ảnh): 38.932 giá = vòng 3, 0 lệch, 0 thiếu ô, 0 mồ côi; phụ phí NEED_REVIEW 2478→2485 (đúng 7 ghi chú điều kiện ngoại tệ).
- 20:13 — F121: chữ rich-text nhiều đoạn bị ép số ("125."+"000" → 1250) và mất xuống dòng. Sửa đọc thẳng XML. Kiểm 19 file thật trước/sau: lộ 2 hệ quả (min 100 kg cả sheet SEA CANADA ở F07/F08/F19; Dim/5500 lan sang 4 cột AIR US F10/F22) → sửa luật cho đúng ý file; 3 lần thử luật DIM (lần 1–2 làm mất DIM chung ở F21/F10) trước khi giống hệt bản cũ. 4 test đỏ trước; BE 230/12/121/121 + golden. Vòng 5 khớp (UPLOAD_RESULTS). D20 hoãn.
- 20:20 — Vòng 6 audit BulkRulePanel (chưa rà lần nào; fe-ux heuristics + forms §4): F122 (đơn vị %/kiện hiện sai), F123 (lỗi lượt sau che mất số đã duyệt). Test đỏ trước; FE 54/196 xanh, build OK; trình duyệt localhost ops demo: "2,4%" đúng, console/network sạch.
- 20:27 — Audit BE API duyệt hàng loạt (R16 đạt; R15 → N12). Đào tiếp đọc ô: R17 không lỗi; F124 (inlineStr rich-text thành ô trống, tiềm ẩn) sửa, test đỏ trước; BE 230/12/121/122 + golden.
- 20:38 — Vòng 6: quét FE chỗ ghi "đ" cố định → F125 (mức sàn), F126 (màn từng khoản, giống F122). Test đỏ trước; FE 55/198, build OK. Nạp lại toàn bộ (vòng 6) khớp vòng 5; idempotency F25 đạt.
- 20:44 — Vòng 7 audit bộ tính giá (phí bắt buộc theo đơn vị/loại tiền): F127 sửa, D21 hoãn. 3 test đỏ trước; BE 233/12/121/122 + golden. Đã đẩy nhánh overnight/2026-12-25 (không force) lúc trước khi bắt đầu vòng này.
- 20:48 — F127 chỉnh: theo kiện mà chưa nhập số kiện thì tính 1 kiện + ghi giả định (cùng cách phụ phí vùng xa đã có), không khoá; phí một lần giữ nguyên cách tính. BE 234/12/121/122 + golden.
- 20:55 — Quét BE chữ "đ" cố định / tên NCC trong câu hiển thị: F128 sửa (TIER_CLIFF + 2 câu báo giá). Phần còn lại đúng (tỷ giá là đ/1 ngoại tệ; nhánh chỉ có VND). BE 234/12/121/123 + golden.
- 21:03 — Vòng 7 nạp lại: khớp vòng 6 (0/24 khác). Idempotency F13 + file mới gửi đồng thời (1 phiếu/1 bảng). UPLOAD_RESULTS cập nhật.
- 21:08 — Vòng 8: R18 (link chia sẻ) đạt, R19 (cổng khách) đạt; ca biên tên sheet: F129 sửa (mã ký tự số), D22 hoãn (xlsx có tiền tố namespace). BE 234/12/121/124 + golden.
- 21:30 — Vòng 8 nạp: 18/18 Excel = vòng 7, idempotency F09 đạt. Kiểm sâu file giả: F130 sửa (file phình to → câu báo đúng, không thử lại), R20 đạt, R21 false-positive. BE 237/12/121/124 + golden (betest-n25-f130.txt).
- 21:42 — Vòng 9 rà: fe-a11y 10 màn đạt (R22), ô tick nhỏ chưa rõ (R23); F131 sửa (tra file gốc chặn luồng chính 9 giây → dưới 1 giây). BE 238/12/121/124 + golden (betest-n25-f131.txt).
- 21:51 — Vòng 9 nạp lại: 18/18 Excel = vòng 8, idempotency F10 đạt. be-auth phiên đạt (R24); trùng tên NCC đạt (R25), gõ sai 1 chữ hoãn (D23). sheet-headers ≤0,8 s/lần, chấp nhận.
- 21:57 — Vòng 10: nạp đồng thời 6 file tên lạ đạt (R26); F132 sửa (CSV không phải UTF-8 bị hỏng chữ âm thầm → từ chối kèm cách lưu). BE 238/12/122/124 + golden (betest-n25-f132.txt).
- 22:04 — Vòng 10: rà ca biên CSV (file giả). F133 sửa (ô gốc CSV tô sai ô, dòng trống lệch số dòng, tiêu đề nhiều dòng lệch tên vùng); D24 hoãn (cân dạng khoảng/tab/cân >200 kg ở CSV). BE 238/12/124/124 + golden (betest-n25-f133.txt).
- 22:13 — Vòng 10 nạp lại: 18/18 Excel = vòng 9, idempotency F11 đạt; ô gốc file thật 216/216 (R27).
- 22:15 — Vòng 11 rà: BE-21 nhật ký (R28), fe-sec (R29), đọc lại đồng thời (R30) — đạt / chấp nhận.
- 22:21 — Vòng 11: kiểm sâu từ chối rồi nạp lại F20 (DB thử) → F134 sửa (báo rõ bảng đã hủy, nút "Mở xem"); N14 cho chủ dự án. FE 55/199, build OK (febuild-n25h.txt). File >25 MB → 413 "tối đa 25 MB" (đạt); /health, Swagger tắt khi production, nginx 30m (đạt).
- 22:35 — Vòng 11: F135 sửa (file đổi đuôi thành ảnh/PDF bị nhận rồi chờ gửi AI → kiểm chữ ký file, báo rõ). BE 238/12/125/124 + golden (betest-n25-f135.txt). Nạp lại vòng 11 trên DB sạch: 18/18 Excel = vòng 10 (0 khác), 6 ảnh vẫn nhận, idempotency F12 đạt; 3 file giả FAILED đúng câu, UI + console sạch. R32 cửa công khai đạt.
- 22:52 — Vòng 12: rà be-audit BE-16 các DTO báo giá/phụ phí → F136 (số món không trần), F137 (tiền phụ phí không trần); rà số tiền lớn bất thường → F138 (ô số 3 số lẻ ở sheet phụ phí bị nhân 1000, 9 phụ phí F06). BE 240/12/125/125 + golden (betest-n25-f138.txt). Nạp lại vòng 12: 0 khác ở giá cước, 9 phụ phí F06 đúng; idempotency F13 đạt; API 3015 trả đúng câu lỗi.
- 22:56 — Vòng 12 (tiếp): quét ô số dạng khoa học trên 18 file thật → R34 (chỉ 2 ô, dưới ngưỡng giá; thử sửa rồi hoàn lại). D25 + N15: số dưới ngưỡng ở cột giá bị bỏ không báo — cần chủ dự án quyết.
- 23:01 — Vòng 12 (tiếp): rà so sánh/tính giá (be-audit + be-logistics): tải phụ phí ở chế độ xem trước chỉ vài trăm dòng (không nặng); F139 sửa (miễn phụ phí của file khác cùng đại lý bị áp). BE 240/12/125/126 + golden (betest-n25-f139.txt).
- 23:11 — Vòng 13: nạp đồng thời 23 file = kết quả nạp lần lượt (0 khác), idempotency F14 đạt. Rà FE ô số món → R35 false-positive (trình duyệt chặn "2.5"), hoàn lại bản sửa thử.
- 23:13 — Vòng 13 (tiếp): R36 so sánh xem trước trên bảng lớn nhất ≤0,6 s, gate "chưa duyệt chưa gửi khách" đạt; R37 BE-6 duyệt/kích hoạt có điều kiện; R38 Lighthouse 100/100/100, LCP 845 ms, CLS 0.
- 23:21 — Vòng 14: R39 kiểm chéo 2.421 phụ phí thật (đạt); F140 sửa (BE-19: biến môi trường số âm lọt qua → dừng khởi động kèm câu rõ). BE 241/12/125/126 + golden (betest-n25-f140.txt).
- 23:31 — Vòng 14 nạp lại: 18/18 Excel = vòng 13 (0 khác), 6 ảnh nhận, idempotency F19 đạt.
- 23:37 — Vòng 14 (tiếp): R40 đọc lại 4 file thật = kết quả cũ, không nhân đôi; luồng chính khựng tối đa ~2 giây khi đọc lại F06.
- 23:38 — Vòng 14 (tiếp): R41 sửa tay giữ qua đọc lại; R42 fe-clean phần FE đêm nay (chỉ NIT).
- 23:39 — Vòng 14 (tiếp): R43 rà BE-3/BE-11/BE-13 — đạt / chấp nhận.
- 23:43 — Đo D25 trên 18 file thật: 0 ô giá bị bỏ vì ngưỡng (20 ô dưới ngưỡng ở F02 là cột cân); N15 đổi đề xuất sang giữ như cũ.
- 23:46 — R44: quét 18 file thật tìm ô giá bị bỏ im lặng trong vùng giá → 0 (các ô còn lại là số vùng/cột cân).
- 23:50 — R45: kiểm cân nặng 36.298 giá thật với nhãn dòng/cột gốc → khớp hết (3 ô '+1KG' đúng nghĩa).
- 23:57 — R45 phủ đủ 38.932 giá (tên sheet chuẩn hoá NFC); ô gốc của 6 sheet tên chưa chuẩn hoá đúng 20/20.
- 23:58 — R46: thử kiểm vùng bằng so chuỗi — không kết luận được (tên vùng ghép), ghi là chưa chứng minh đủ.
- 23:58 — R47: kiểm độ lớn theo loại tiền trên 38.932 giá thật — đạt.

## 00:26 — vòng 15
- Quét trùng mã dịch vụ (từ kiểm đơn điệu F14) → F141 (giữ song song 2 bảng cùng dịch vụ: báo giá chi tiết lấy giá bất kỳ không cảnh báo; so sánh/tra nhanh trộn 2 bảng) và F142 (thứ tự sheet luôn 0). Sửa + test đỏ→xanh, commit 471ec56. N16 cho chủ dự án.
- BE đầy đủ: 241/12/125/128 pass, 0 ✖, golden đạt (betest-f142.txt).
- Nạp lại toàn bộ (snapshot sạch): 18/18 Excel SUCCESS, 6 ảnh AI_UNAVAILABLE; khác vòng 14 đúng 1 câu hỏi F12 do qua ngày (A/B xác nhận). Idempotency F20 đạt.

## 00:49 — vòng 16
- Rà BE-25/24/26 (R48 đạt/NIT), BE-6 ở trả lời câu hỏi: F143 (duyệt chen giữa lúc AI hiểu câu trả lời → sửa bảng đã duyệt) sửa ở dd0fbce; hai người cùng trả lời: R49 sai (đã có hàng đợi theo bảng).
- Kiểm sâu tên NCC: F144 (tên toàn chữ Hán → đoán NCC từ tên file) sửa, commit e704036.
- BE đầy đủ: 242/12/126/128 pass, 0 ✖, golden đạt (betest-f144.txt).
- Nạp lại toàn bộ: 18/18 Excel SUCCESS, 6 ảnh AI_UNAVAILABLE, 0 khác vòng 15. Idempotency F07 đạt.

## 00:57 — vòng 17 (AI)
- Rà BE-15 cổng khách/link chia sẻ: R50 đạt.
- AI#1 F22 nạp mới có AI: 1.617/1.617 giống bộ đọc không AI. AI#2 F03 "Cho AI đọc lại": 34/34 đúng ảnh. Tắt AI ngay sau đó. Idempotency F22 đạt. Chi tiết UPLOAD_RESULTS vòng 17.

## 01:09 — vòng 18
- BE-20: lỗi bị nuốt trong so sánh/tra nhanh — đo 150 lần so sánh trên 25 bảng thật: 0 lỗi; vẫn thêm log (F145, b8cb9ec).
- BE đầy đủ: 242/12/126/129 pass, 0 ✖, golden đạt (betest-f145.txt).
- Nạp lại toàn bộ: 18/18 Excel SUCCESS, 6 ảnh AI_UNAVAILABLE, 0 khác vòng 16. Idempotency F11 đạt.

## 01:25 — vòng 19
- Kiểm dữ liệu: mã có dòng khác đơn vị chồng mốc cân → F146 (F05 "COMBO 5KG"/">5KG", chọn theo thứ tự DB) sửa 84f6eca; 0 ô đổi trên 24.089 lượt. F03 "Min 1kg" → R51/D26/N17.
- BE đầy đủ: 242/12/126/130 pass, 0 ✖, golden đạt (betest-f146.txt).
- Nạp lại toàn bộ: 18/18 SUCCESS, 6 ảnh AI_UNAVAILABLE, 0 khác vòng 18. Idempotency F02 đạt.

## 01:46 — vòng 20
- Đi thử F141 trên trình duyệt (dữ liệu TEST, 2 bảng song song): Tính giá nhanh hiện cảnh báo đúng; So sánh giá khoá Copy nhưng không hiện lý do → F147 (FE) sửa bf3c1d8; FE tsc 0 lỗi, vitest 55 file/200 test pass, build đạt; trình duyệt: dòng hiện lý do, console sạch. R52 (BE-16), R53 ghi FINDINGS.
- Nạp lại toàn bộ sau khôi phục snapshot: 18/18 Excel SUCCESS, 6 ảnh AI_UNAVAILABLE, F22 Excel không AI SUCCESS; 0 lệch, 0 mồ côi. Idempotency F13 đạt.

## 02:02 — vòng 21
- Đi thử nạp CSV qua giao diện (dữ liệu TEST): đọc đúng; dòng ghi chú PPXD/VAT trong CSV không được hiểu → D27 (hoãn, hỏi lại là an toàn). Dò thêm: CSV gộp 2 dịch vụ cùng vùng / các cột của tên đại lý dài vào 1 mã → F148 (BLOCKER) sửa 3fd005d.
- Kiểm cổng gửi khách khi trả lời yêu cầu báo giá: `shareBlockReason` chặn trước `markQuoted` → đạt (R54).
- BE đầy đủ: 242/12/127/130 pass, 0 ✖, golden đạt (betest-f148.txt). Build đạt.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 20. Idempotency F19 đạt.

## 02:25 — vòng 22 (AI)
- Dò đường ảnh AI: 2 bảng cùng tên cột, cùng nước bị chung mã → F149 sửa dcc0fad. Lighthouse 5 màn: 100 (R55). BE-9 lưu phiếu: NIT chấp nhận (R56).
- BE đầy đủ: 242/12/128/130 pass, 0 ✖, golden đạt (betest-f149.txt). Build đạt.
- Vòng AI: F22 1.617/1.617 giống bộ đọc không AI; F03 34/34 khớp ảnh. AI tắt ngay sau đó. Idempotency F03 đạt. Chi tiết UPLOAD_RESULTS vòng 22.

## 02:41 — vòng 23
- Kiểm sâu BE-6 các thao tác ghi trên bảng: "Đọc lại file" ghi đè bảng vừa duyệt/áp dụng/từ chối → F150 (BLOCKER) sửa 5ed8141; duyệt phụ phí kiểm ngoài transaction (cửa sổ mili-giây) → D28 hoãn; các chỗ khác đạt (R57).
- BE đầy đủ: 242/12/129/130 pass, 0 ✖, golden đạt (betest-f150.txt). Build đạt. API thật: race Từ chối/Đọc lại → 409, bảng giữ nguyên.
- Nạp lại toàn bộ: 0 khác vòng 21; đọc lại F06, F21: 0 khác. Idempotency F14 đạt.

## 03:01 — vòng 24
- R60 (BR-4/BR-6: cửa, job nền, CLI, model AI, vòng đời) và R61 (mọi mã chặn gửi khách hiện lý do ở So sánh giá) đạt.
- D28 sửa thành F151 (3ab3fa1): duyệt một phụ phí giữ quyền ghi từ đầu transaction. Test đỏ trước; BE đầy đủ 242/12/130/130 pass, 0 ✖, golden đạt (betest-d28.txt). Build đạt. API thật trên TEST: 200/200/409/404.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 23. Idempotency F23 đạt.

## 03:18 — vòng 25
- Kiểm danh sách dài (bảng 297 câu mở) trên trình duyệt: R62 đạt. Nhãn lúc đang tải "Đang chờ" → F152 sửa (09c4225).
- Trang chủ gọi lại danh sách đại lý 3 lần → tìm ra F153 (WARN, có từ trước): máy chủ chỉ giữ 20 file xong nên từ file thứ 21 danh sách bảng giá không tự hiện bảng mới. Sửa theo id (9d3b2ff), 2 test đỏ trước; FE vitest 56/202, build OK; trình duyệt: bảng TEST mới hiện sau 2 giây khi máy chủ giữ đủ 20 file.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 24. Idempotency F24 đạt.

## 03:33 — vòng 26
- Rà tiếp các chỗ hỏi định kỳ / làm mới (fe-data): ngăn nạp theo dõi theo id (đạt). Khung tiến độ chỉ hiện job còn trong danh sách 20 của máy chủ → F154 (WARN, có từ trước): 25 file cần chọn đại lý chỉ còn 20 lời hỏi, 5 file biến mất không báo. Sửa fb2a9ec (giữ 24 giờ, luôn 20 gần nhất, trần 200). Test đỏ trước; BE 242/12/131/130 + golden (betest-f154.txt); API thật 25/25; giao diện 25/25.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 25. Idempotency F25 đạt.

## 03:45 — vòng 27
- Rà: cửa nạp đồng bộ cũ (R63), tên đại lý gõ tay lạ (R64), xlsx công thức chưa có kết quả + Excel có mật khẩu + BE-20 (R65), quét mạng/console 10 màn (R66, 1 NIT), sheet ẩn trong file thật (R67), cổng gửi khách ở các đường còn lại (R68) — đều đạt.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 26. Idempotency F01 đạt.

## 04:06 — vòng 28
- Rà: nạp cùng file qua 2 đường (R69), ô tỷ giá (R70). Ô mức phí ngoại tệ "4.500" ghi 4.500 USD → F155 (e5ce664); mở rộng ra mọi ô gõ tiền: "Sửa giá" điền sẵn "4.125" rồi Lưu thành 4125, "4,125" USD thành 4125 → F156 (64ae82f, hàm chung, WARN, tiềm ẩn trên dữ liệu hiện có). Test đỏ trước; FE vitest 57/207, build OK; trình duyệt với giá/câu TEST. Cân nặng đã đúng (R71).
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 27. Idempotency F02 đạt.

## 04:17 — vòng 29
- Rà: ô % lợi nhuận + xuất CSV (R72), sửa giá ở máy chủ (R73 → đề xuất N19, hành vi mới nên chưa làm). Không có lỗi cần sửa.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 28. Idempotency F03 (ảnh) đạt; ảnh mang đuôi .xlsx bị từ chối sạch.

## 04:30 — vòng 30
- Rà: quản lý tài khoản, kích hoạt bảng, làm tròn tiền (R74, đạt). Giá gồm PPXD lúc nạp bỏ qua % PPXD có sẵn → F157 (c87cc06, NIT tiềm ẩn). Test đỏ trước; BE 242/12/132/130, build OK.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 29. Idempotency F05 đạt.

## 04:35 — vòng 31
- Rà: xử lý 409 ở giao diện. Sửa giá/trả lời câu đã tải lại; duyệt phụ phí/duyệt/áp dụng/từ chối thì chưa → F158 (5395ab2, NIT). Test đỏ trước; FE 58/212, build OK; đi thử trên trình duyệt với bảng TEST.
- Nạp lại toàn bộ sau khôi phục snapshot: 0 khác vòng 30. Idempotency F06 đạt.

## 04:55 — vòng 32 (AI, vòng nạp cuối)
- Khôi phục snapshot → 18 Excel + 5 ảnh không AI → bật AI chỉ cho F22 và F03 (mỗi file 1 lần gọi) → tắt AI. F22 1.617/1.617 giống bộ đọc không AI; F03 34/34 khớp ảnh. So vòng 22: 0 khác. Idempotency F03 đạt.

## 05:03 — vòng 33
- Rà: cổng khách tạo yêu cầu (R75). Kiểm sâu tắt máy chủ giữa lúc đọc file TEST lớn rồi nạp lại (R76) — đạt.
- Rà ô nhập cổng khách: số kiện/kích thước đọc sai hoặc bỏ im lặng → F159 (026f9b8, WARN). Test đỏ trước; FE 58/213, build OK; đi thử với khách TEST.
- Quét các chỗ đọc số còn lại: ô % (0–100) không có nhầm hàng nghìn; So sánh giá đọc kích thước sai → F160 (9dda27e, NIT; sửa lại nhận định ở R71).
- Kiểm sâu CSV kiểu Excel Việt ("120.000", "0,5", ";"): đọc đúng. Giá đồng rất nhỏ trong CSV dạng cột → D29 (thử sửa làm đỏ test F76 → hoàn tác, đề xuất N20). Excel "ĐVT: 1.000 VNĐ" → từ chối rõ ràng, không ghi giá sai.
- R23 đo lại trên trình duyệt: đạt ngoại lệ khoảng cách của SC 2.5.8 (vùng bấm khác cách tâm ≥ 32 px).
- R46 làm lại bằng bộ đọc ô gốc: 93% giá khớp tiêu đề cột/nhãn dòng/số vùng; phần còn lại là 3 kiểu đặt tên đã xem mẫu, chưa thấy gán sai. Vẫn để ở §4.
- fe-a11y rà lại F159/F160: lỗi kích thước chưa gắn aria → F161 (a1889c9, NIT).
- Idempotency cả 25 file thật một lượt: 25/25 báo trùng, DB không đổi (R78).

## 05:38 — vòng 34 (VÒNG CUỐI, AI)
- Khôi phục snapshot → 18 Excel + 5 ảnh không AI → bật AI chỉ cho F22, F03 (1 lần gọi mỗi file) → tắt AI. F22 1.617/1.617; F03 34/34 giống vòng 32 (đã so với ảnh). So vòng 32: 0 khác. Idempotency F22 đạt.
- Sau khi tắt AI, em lỡ khởi động backend bằng "&" (không theo dõi được theo id) → tìm đúng tiến trình đó theo cổng 3014 và tắt, khởi động lại có theo dõi. Không đụng tiến trình khác.

## 05:47 — sau vòng cuối (chỉ rà, không đổi code)
- Cập nhật RUNBOOK + STATE (53e333b).
- Kiểm sâu tên file TEST: 240 ký tự NFD + emoji → đạt (R79). Tên 2.004 ký tự lưu nguyên, menu chọn bảng tràn khung nhìn → D30 (NIT, hoãn để vòng 34 vẫn chạy trên code cuối). DB dev thêm 2 phiếu TEST (TESTLONG, TESTLONG2); 25 phiếu thật không đổi.
- fe-a11y rà form quản trị: `Field` không gắn gợi ý/lỗi vào ô → F162 (df45a71, NIT). Chỉ FE; vòng 34 vẫn đúng với code nạp file cuối (BE không đổi từ c87cc06).
- Rà thêm (chỉ đọc): sw.js/thanh mất mạng (R80), khách hàng theo Sales (R81), quản lý tài khoản (R82), cookie phiên + kiểm Origin (R83) — đạt. F162 đi thử thêm form Thêm tài khoản (admin demo, DB thử, không gửi). Kiểm sâu 2 file TEST cùng lúc cùng tên đại lý mới viết khác nhau → một mã (R84).
- Quét overnight/: 0 bí mật; 3 dòng thêm đêm nay có mã đại lý → thay bí danh (8043289). Báo cáo viết gọn còn ~2 trang.
- Kiểm sâu thêm (file TEST): PDF khi AI tắt (R85), cùng tên file nội dung mới (R86), Excel 150 sheet (R87) — đạt. DB dev thêm các phiếu TEST; 25 phiếu thật không đổi. Sẽ khôi phục snapshot ở bước kiểm cuối.
- Rà thêm: trang lỗi toàn cục (R88), quyền GET /rates (R89, false-positive: @RequiresCost cấp class). Idempotency cả 25 file lần 2 trên dữ liệu vòng 34 (R90): 75/75 báo trùng, DB không đổi.
- Rà thêm (chỉ đọc): api-client (R91), giờ/ngày (R92, đo nửa đêm trên Node + Chrome), tỷ giá gõ tay (R93 false-positive nhờ khoảng hợp lý), gợi ý nặng hơn rẻ hơn (R94), giữ khóa PPXD/VAT (R95) — đạt. Cờ `is_simulation` vẫn áp câu trả lời → D31 (NIT, hoãn).
- Rà thêm: trí nhớ câu trả lời (R96), đi một vòng 15 màn trên bản build cuối (R97: console sạch, request đều 200), gọi danh sách mô hình AI (R98), CSV BOM + CRLF (R99) — đạt.
- Rà thêm: CSV ô chữ/số âm (R100, xác nhận D19 còn, 0 giá giả), guard default-deny + vai khách (R101), rate limit + trust proxy (R102), health (R103) — đạt. Memory đã ghi overnight-run-20261225.
- Rà thêm: tải file gốc tên đặc biệt (R104), trang báo giá công khai noindex/no-referrer (R105), bundle không có key và không có source map (R106) — đạt.
- Soát log máy chủ phiên cuối (R107): 12 dòng ERROR đều là AI bị chặn tại chỗ khi nạp lại file đang chờ AI / PDF TEST; không gửi gì ra ngoài. Quét bí mật cả overnight/ (gồm log không commit): 0.
- Rà thêm: cache phiên trên trình duyệt (R108), mẫu phiếu báo giá logo/website (R109) — đạt. Log AI vòng 32/34: 0 lỗi, 0 chuỗi giống key.
- Rà thêm: chặn số chép từ tài liệu hướng dẫn (R110), CSV chống chèn công thức (R111) — đạt. 06:16: dừng rà, chuẩn bị kiểm cuối.

## 06:20–06:30 — kiểm cuối (không đổi code)
- Tắt backend/frontend của phiên. BE: tsc 0, `npm test` đạt hết + golden, build OK. FE: tsc 0, vitest 59/217, build OK; đã trả lại next-env.d.ts/tsconfig.json.
- Test F157–F162 chạy lại riêng: 15/15 đạt.
- Bảng nạp file trong REPORT khớp UPLOAD_RESULTS vòng 34 (38.932 / 1.617 / 34 / tổng 40.583 / 1.669 câu hỏi mở).
- Giữ ai-cache vòng 34 (14 mục) ở data/n1225-aicache-it34; khôi phục snapshot: 35/35/42.842/3 → 0/0/0/3, 0 phiên. DB thật không đổi (mtime 21/12).
- Quét overnight/ (435 file): 0 bí mật; dòng thêm đêm nay: 0 tên đại lý thật.
- 06:30: không có thay đổi chưa kiểm → không hoàn tác. Điền số liệu cuối vào REPORT_0700.

# Ca chiều 25/12/2026 (13:00–18:00) — chuẩn bị deploy sáng 26/12, nhánh `release/2026-12-26` từ main e5ba3bb

## 12:56–13:25 — gốc + sửa bắt buộc
- Gốc: BE tsc 0; reader-check 19 file / 40.549 giá khớp ô gốc. `npm test` lần đầu đỏ 1 test đo giờ F131 ("luồng chính bị chặn 155 ms") lúc máy nặng; chạy lại cả bộ trên code mới: 243/12/133/130 + golden đạt, F131 đạt → ghi §4 (test đo giờ dễ đỏ khi máy nặng).
- F163 (N8): mã RCP-/BAT- theo giờ VN, hàm chung vnStamp (aaeb113). Giờ tạo created_at: mọi chỗ tạo đã ghi giờ thật (F107/F108); máy chủ mới chạy DB trống → không cần lấp dữ liệu cũ.
- F164 (N19, chủ dự án đồng ý): giá sửa tay lệch ≥ ×10 → 400 "Giá bất thường", hỏi "Vẫn lưu?" (87e7040).
- Xếp D16–D31: sửa D19 → F165 (95c4528, d8f0070), D30 → F166 (1e74a57, ea8fad1). Cần chủ dự án: N20/D29, D16. Còn lại để sau đợt dùng thử (tính năng mới / phần đọc số / file thật chưa gặp).
- FE: tsc 0; vitest 61 file / 224 test; build OK.
- Đi thử trên trình duyệt (localhost, DB thử data/n1226, file TEST): N19 hỏi lại → Hủy thì lỗi cạnh ô (aria-invalid), Vẫn lưu thì lưu + lịch sử; D19 câu chặn duyệt hiện ở Trợ lý (sửa địa chỉ R3 → R3C2); D30 menu/Trợ lý cắt "…", hộp đối chiếu tràn → sửa xuống dòng; API tên 300 ký tự → 400. Console: chỉ 2 dòng 400 cố ý của bước hỏi lại.
- Viết kịch bản nghiệm thu overnight/NGHIEM_THU.md (41 bước, 6 nhóm).
- Push release/2026-12-26 (không force).

## 13:25– — làm trước việc ca tối: thử đóng gói như deploy (Windows)
- Build FE như CI (`npm run build`, .next mặc định); đóng gói đúng danh sách tệp của deploy.yml → 4,0 MB, không có .env/DB/khoá; giải nén vào thư mục trống.
- WSL không có node/pm2/sqlite3, Docker Desktop đang tắt → chưa chạy được remote-deploy.sh (symlink, pm2, rollback); không tự cài/bật, hỏi chủ dự án lúc 18h.
- Gói chạy từ thư mục trống: `npm ci` + `prisma generate` + `npm ci --omit=dev` OK; `prisma db push` trên DB trống: 23 bảng, 67 index, đủ 9 index của prisma/sql. `create-user.js` tạo admin/ops/sale (mật khẩu ngẫu nhiên, không in). Backend :3001 + FE :3000 từ gói: readiness 200, đăng nhập quản trị OK, nạp CSV TEST → mã BAT- đúng giờ VN.
- **F167 (BLOCKER, 3cdf378)**: script deploy/rollback kiểm `/api/v1/health` → 404 (chỉ có /health/readiness, /health/liveness) → mọi lần deploy sẽ tự quay về. Sửa sang readiness + test đối chiếu URL trong deploy/*.sh với route thật (đỏ trước).
- Sao lưu nóng (node:sqlite backup) → tắt backend → thay DB → bật lại: readiness 200, đăng nhập 200, dữ liệu còn đủ. Từ e5ba3bb không đổi schema → quay về bản trước an toàn.
- server-setup.sh có cài sqlite3 (dùng cho sao lưu trong remote-deploy.sh); rclone cài tay theo docs/CICD.md khi bật sao lưu ngoài.

## 13:31–13:45 — chạy lại 25 file trên code cuối (không AI, DB sạch data/n1226)
- 18 Excel DONE; 25 phiếu / 25 bảng / 40.549 giá; lệch giá 0, thiếu ô 0, không mồ côi.
- So với vòng it34 (có AI): chỉ khác F22 (giá y hệt 1.617, câu hỏi 104 → 99: 5 câu do AI thêm) và F03 (ảnh, không AI → AI_UNAVAILABLE, 0 giá giả). Đúng mong đợi; vòng có AI chạy ở ca tối.
- Idempotency F09: cùng job id, nạp lại báo trùng, đại lý khác cũng báo trùng; DB không đổi.
- FE tsc 0; vitest 61 file / 224 test đạt (code cuối).
- BE tsc 0; `npm test` đầy đủ trên code cuối: 245/12/134/130 + golden đạt, 0 lỗi (F131 lần này đạt).

## 13:47 — tạm dừng theo yêu cầu chủ dự án
- Đang dở F3 (tắt máy chủ giữa lúc đọc file): script thử đăng nhập bị 403 (sai origin), chưa nạp file nào → chưa có kết quả; DB thử data/n26kill bỏ đi được. Làm lại khi tiếp tục.
- Đã tắt hết máy chủ em bật (3014/3015/3016).

## 15:42–16:10 — làm tiếp ca chiều (chủ dự án cho chạy tới 18h)
- **F3 tắt máy chủ giữa lúc đọc**: nạp F08 (file chạy lâu nhất) vào DB trống, tắt cứng tiến trình khi đang RUNNING → phiếu hàng đợi còn trên đĩa, DB có phiếu nhận nhưng chưa có bảng. Bật lại: tự đọc tiếp, xong; 1 phiếu / 1 bảng / số giá = mốc (không báo trùng, không nhân đôi). Đạt.
- **AI thật trên code cuối (kéo việc ca tối lên)**: DB trống, chỉ F22 (AI#1) và F03 (AI#2). F22: số giá = mốc, lệch 0, thiếu ô 0, số câu hỏi = vòng it34. F03: số giá, ngày áp dụng, số câu = it34; đối chiếu tay từng số với ảnh gốc: khớp hết. Log máy chủ 0 ERROR. Ca tối không cần gọi AI lại.
- **Nghiệm thu trên bản build production** (FE build từ code cuối, backend cổng 3001 như VPS, DB = bản sao vòng AI):
  - B11 Ops trả lời 3 câu F03 (TEST) → Duyệt & áp dụng → đang dùng. Đạt.
  - C1–C3 Sales không xem giá vốn: 4 mốc cân (cân chẵn, cân lẻ làm tròn lên, cân giữa 2 mốc, cân dưới mốc làm tròn) đều khớp tính tay; ngoài phạm vi và nước không có thì báo rõ, không đoán; không thấy giá vốn / tên đại lý. Đạt.
  - C5–C7 Phiếu: mã QT- đúng giờ VN, ghi "giá tạm tính", không tên đại lý; link khách noindex, API không có giá vốn/đại lý/mức lời, đếm lượt xem, thu hồi → 404; link sai báo rõ (không 500). Đạt.
  - A2–A5: mật khẩu dưới 10 ký tự bị chặn cạnh ô; tạo khách + tài khoản khách; mức lời TEST lưu và có trong Nhật ký; logo sai định dạng bị chặn cạnh ô, logo PNG lưu được; Cài đặt AI không lộ key. Đạt.
  - D2 Cổng khách gửi yêu cầu → Sales thấy badge → Báo giá điền sẵn → phiếu hiện ở cổng khách; giá khớp tính tay; API cổng không lộ giá vốn. Đạt.
  - E3 đăng xuất; E4 360 px: 8 màn + cổng khách không tràn; E5 Nhật ký đủ thao tác, đúng tài khoản, giờ VN. Đạt.
  - **F168 (Nhỏ, 657fa96)**: màn Người dùng ghi "Chưa đăng nhập" cho người đã đăng xuất → đổi nhãn; hộp thêm tài khoản Khách khi chưa có khách → gợi ý tạo khách trước. Không đổi DB.
  - Ghi chú (không sửa): lỗi logo sai vẫn hiện sau khi lưu ô khác (đúng sự thật, vô hại); thẻ bảng lớn hiện "Đang đếm câu hỏi…" khoảng nửa giây.
  - Console: chỉ lỗi do em gây ra (FE trỏ nhầm cổng lúc đầu, 1 lần gọi thử API sai đường); còn lại sạch.
- FE tsc 0; vitest 61 file / 224 test đạt sau F168; build OK.

## 16:05–16:12 — nghiệm thu thêm
- C9: tài khoản xem giá vốn (Quản trị) thấy giá mua → vốn → bán, số khớp tính tay; biểu đồ tỷ trọng tách VAT trên tiền lãi khỏi biên lãi (đúng thiết kế, có chú thích trong code). C4 cần AI ("AI lọc") → bỏ qua vì bản thử tắt AI.
- B12: CSV TEST đại lý TEST_B12 bản 1 → trả lời → duyệt; bản 2 (giá khác) → màn trợ lý so với bản đang dùng, liệt kê từng ô cũ → mới, bắt "Khớp file, xác nhận"; câu đã trả lời được gợi ý lại (phải bấm xác nhận); khi duyệt báo trước "Sẽ ngừng dùng: bản 1". Sau duyệt: bản 1 SUPERSEDED (hết hiệu lực hôm nay), bản 2 ACTIVE. Đạt.
- B7: nút "Duyệt & áp dụng" chỉ hiện/bấm được khi hết câu chặn (thấy ở F03 và TEST_B12). Đạt.
- E1: đi 10 màn bằng tài khoản Quản trị (thêm 5 màn quản trị đã đi tay ở trên): 0 lỗi console, 0 request 4xx/5xx. Đạt.

## 16:12–16:30 — rà lại script deploy (đọc kỹ, không chạy được trên Linux)
- Đọc remote-deploy.sh, rollback.sh, deploy.yml, ecosystem.config.js, server-setup.sh (nginx, ufw, pm2 startup): đường dẫn data/storage/ai-runs/DB đều về shared qua link (dist/.. và prisma ../../data); dọn bản cũ giữ đúng KEEP_RELEASES; pm2 xoá rồi bật lại từ current; nginx là server duy nhất cổng 80 nên vào bằng IP trước khi có DNS vẫn được.
- **F169 (Vừa, eec3ec4)**: backend không nạp backend/.env (= shared/backend.env) vào biến môi trường → COOKIE_SECURE=off, K33_REF_SECRET, CORS_ORIGIN trong file bị bỏ qua. Thử thật trên gói deploy chạy production: cookie vẫn Secure dù file ghi off → chạy tạm http là không đăng nhập được. Sửa: main.ts nạp load-env-file trước mọi module (không ghi đè biến có sẵn, không nạp key/công tắc AI). Thử lại gói: cookie không Secure đúng cấu hình. BE npm test 246/12/134/130 + golden đạt.

## 16:14–16:18 — khoá đăng nhập sai qua proxy Next
- 5 lần sai mật khẩu một tài khoản Sales thử qua cổng FE (giả IP khách A bằng X-Forwarded-For) → 401×5 rồi 429. Cùng tài khoản, IP khách B → 401 (không bị khoá). Tức là khoá theo tài khoản + IP thật của khách, không khoá chung mọi người sau proxy. Trên VPS nginx thêm IP thật vào X-Forwarded-For. Đạt, không cần sửa.

## 16:18–16:24 — B8, B10 trên bản build production
- B10 hai tab cùng mở hộp sửa một ô giá: tab 1 lưu (giá TEST) → tab 2 lưu → bị chặn 409, báo rõ ai sửa, lúc mấy giờ (giờ VN), giá trị mới; không ghi đè. Đạt.
- B8 sửa tay một ô: lưu được, ô hiện giá mới, "Gốc" vẫn giữ chữ trong file; lịch sử ghi cũ → mới, đúng người sửa. Đạt, nhưng hộp lịch sử hiện giờ UTC và lý do tiếng Anh → **F170 (Nhỏ)**, đã sửa phần hiển thị; build lại FE và đi lại: giờ VN, lý do bằng chữ, console sạch. FE tsc 0, vitest 61/225.
- Ghi chú (không sửa): sau khi sửa tay, hộp đối chiếu vẫn ghi nhãn "Hệ thống đọc (Cước gốc)" cho giá đã sửa; ô "Ghi chú kiểm duyệt" trong hộp sửa hiện cả mã nội bộ trong ngoặc vuông. Cả hai chỉ là chữ hiển thị, không sai giá.

## 16:24–16:33 — B13, B14 + F171, F172
- B13 màn Phiên bản & vùng giá: danh sách phiên bản đúng từng đại lý, bản thay thế ghi "Đã thay thế" + ngày hết hiệu lực. Bảng tra nước → zone lấy zone của cả bảng chờ duyệt / đã thay thế và không ghi đại lý → **F171 (Nhỏ)**, đã sửa: chỉ bảng đang áp dụng (giống lúc tính giá, vốn đã đúng), thêm cột Đại lý, "Không phục vụ" thay mã. Test đỏ khi bỏ lọc. Chưa xem được cột Đại lý có dữ liệu trên giao diện vì DB thử không có bảng đang dùng nào có sheet zone; phần máy chủ đã có test.
- B14 màn Ghi nhớ theo đại lý: mỗi đại lý một bộ ghi nhớ riêng, không lẫn. Câu trả lời nhập bằng ô % hiện JSON thô → **F172 (Nhỏ)**, đã sửa ở máy chủ (chữ "Đã nhập: …", cố ý không trùng nhãn lựa chọn để không đổi cách ghi nhớ). Thử trên app: PPXD 15% (TEST) lưu đúng, hiện bằng chữ.
- BE npm test 248/12/134/130 + golden đạt; FE vitest 61/225; FE build OK.

## 16:35–16:45 — chạy lại 25 file trên code mới nhất (sau F170–F172, không AI, DB sạch data/n1226b)
- 18 Excel DONE + 7 file ảnh/PDF/AI; 25 phiếu / 25 bảng / 40.549 giá; lệch giá 0, thiếu ô 0, không mồ côi. So với vòng 13:31: giống hệt từng file (không khác dòng nào). Idempotency F09 đạt. Log máy chủ 0 ERROR.

## 16:45–17:09 — rủi ro ngày deploy: nginx, bộ nhớ → F173 (Chặn)
- nginx (server-setup.sh): client_max_body_size 30m > giới hạn app 25 MB; timeout 600 giây; không có SSE/websocket; pm2-logrotate có. X-Forwarded-For nối thêm, backend trust loopback → khoá đăng nhập theo IP thật (đã thử 16:14). Đạt.
- Đo bộ nhớ backend khi đọc 4 file Excel lớn nhất (F19, F08, F07, F06): 1 file đỉnh ~990 MB rồi nhả; nhiều file liền nhau thì dồn lên ~1,4–1,6 GB và nằm yên vẫn giữ ~1,55 GB vì worker đọc file không được bỏ. pm2 đặt max_memory_restart 1G → trên VPS sẽ khởi động lại giữa lúc đọc. **F173**: bỏ worker khi hết việc + nâng ngưỡng 2G + tài liệu RAM 4 GB. Đo lại: ~40 giây trên 1 GB, đỉnh ~1,38 GB, nằm yên ~610 MB.
- Sau F173: cpu-worker test 10/10 (F173 đỏ khi bỏ sửa); BE npm test 249/12/134/130 + golden; 25 file DB sạch n1226c: giống hệt vòng trước (40.549 giá, lệch 0, idempotency đạt). Log: chỉ 6 dòng ERROR "Demo đang tắt AI" của 6 file ảnh/PDF (đúng mong đợi vì tắt AI).

## 17:09–17:14 — backend.env soạn trên Windows
- Thử bộ nạp F169 với file CRLF: đọc đúng. File có BOM đầu (Notepad): biến dòng đầu bị bỏ qua → **F174 (Nhỏ)**, bỏ BOM trước khi đọc; test thêm BOM + CRLF, đỏ khi bỏ sửa. BE tsc 0; npm test 249/12/134/130 + golden.
- Đã xem thêm: remote-deploy giữ 10 bản sao lưu DB trước deploy + 5 bản code, ổ 10 GB đủ.

## Đêm 25/12 (chủ dự án cho làm tới 06:30 sáng 26/12)

### 17:40–17:50 — gói deploy dựng lại từ code cuối, chạy như production
- Build như deploy.yml (backend `npm run build`, frontend `npm run build`), đóng gói đúng danh sách tar của deploy.yml, giải nén vào thư mục trống, `npm ci` + `prisma generate` + `prisma db push`, backend.env TEST (COOKIE_SECURE=off). Tạo Quản trị đầu tiên bằng `scripts/create-user.js` (mật khẩu qua biến môi trường): được.
- NODE_ENV=production, backend 3001 + frontend 3000 (đúng cổng VPS): readiness 200; đăng nhập qua frontend: cookie `k33_session` HttpOnly, SameSite=Lax, không Secure (đúng cấu hình file → F169 có hiệu lực trên gói).
- Nạp 4 file Excel lớn nhất qua frontend: cả 4 DONE; bộ nhớ backend đỉnh ~1,44 GB, không lần nào chạm 2 GB (ngưỡng pm2 mới, F173).
- Màn 768 px và 1024 px: 11 màn không tràn ngang; console sạch.
- Header phản hồi lộ `X-Powered-By: Express` → **F175 (Nhỏ)**, đã sửa + test.
- Đọc lại: đổi vai trò / khoá / đặt lại mật khẩu xoá phiên cũ; quyền xem giá vốn đọc lại mỗi lần gọi. Ghi key AI từ giao diện vào backend.env: ghi xuyên qua link shared/backend.env, giữ nguyên các dòng khác. Đạt.

### 17:55–18:25 — đi hết luồng ngày đầu trên gói production (F17: 13 sheet, trả lời bằng giá trị TEST)
- Trả lời hết câu trong Trợ lý (VAT TEST 8%, tỷ giá TEST, làm tròn, cân tối thiểu, đơn vị tiền, ô chưa đọc). Hệ thống tự hỏi lại 8 ô "phí giao lại" bị đọc như giá cước ở 2 sheet (chặn đúng, không tự đoán); chọn "không phải giá cước" → bỏ 8 giá. "Nặng hơn mà rẻ hơn" 3 ô → "Đúng như file". Duyệt → đang dùng.
- Bấm nhanh hai lần cùng một câu: lần sau bị 409 "câu này vừa được … trả lời", không ghi đôi. Đạt.
- Câu "ô chưa đọc" hiện số dạng máy `0.55000000000000004` → **F176 (Nhỏ)**, đã sửa.
- Sales TEST (tạo qua màn Người dùng): chỉ thấy 4 mục Kinh doanh. So giá nước CA 5 kg, lời 20%: giá = giá file × 1,08 × 1,2, khớp tính tay 2 tuyến. Phản hồi API của Sales không có giá vốn, giá file, tên đại lý. Đạt.
- Cảnh báo trên mỗi giá: "Còn 62227 phụ phí/quy tắc đang giữ" — đếm từng mã ZIP của danh sách vùng xa đang giữ, nêu cả danh sách của nước khác; mỗi lần so giá nạp hết ~62 nghìn dòng (so giá ~2,0 s) → **F177 (Vừa)**, đã sửa: một dòng mỗi danh sách, đúng nước; so giá ~0,5 s, giá không đổi.
- Có ZIP mà danh sách vùng xa đang giữ: câu "đại lý chưa gửi danh sách" sai sự thật → **F178 (Nhỏ)**, đã sửa chữ; vẫn chặn gửi khách như cũ.
- Tạo phiếu → lưu được, PDF, tạo link khách: khách mở không cần đăng nhập, không lộ giá vốn/đại lý; thu hồi link → khách mở lại báo "không còn mở được". Đạt.
- Cổng khách: Quản trị tạo tài khoản Khách hàng gắn khách KH0001 → khách gửi yêu cầu (CA, 5 kg, có ZIP) → Sales thấy yêu cầu, bấm Báo giá mở So sánh giá điền sẵn. Có ZIP + danh sách vùng xa đang giữ → phiếu lưu nội bộ, PDF khoá, yêu cầu vẫn chờ (đúng). Bỏ ZIP → phiếu "GIÁ TẠM TÍNH" gửi được, khách thấy trên cổng. Khách không mở được phiếu của khách khác / phiếu chưa gửi (404), không gọi được API nội bộ (403). Đạt.
- Ghi chú cho chủ dự án (không sửa): Sales xoá ZIP khách đã ghi thì gửi được giá tạm tính — đúng thiết kế (có dòng "GIÁ TẠM TÍNH"), nhưng nên dặn Sales.

### 18:25–19:00 — chậm khi trả lời câu hỏi ở file có bảng ZIP lớn → F179 (Vừa)
- F07/F17 (mỗi file ~115 nghìn dòng ZIP vùng xa + bản đồ ZIP): mỗi lần tải câu hỏi / quy tắc sheet mất ~4,4 s kể cả khi máy rảnh; mỗi lần bấm trả lời màn chờ ~10 s. File không có bảng ZIP: ~0,6 s.
- Đo bằng cpu-profile trên bản sao DB: thời gian nằm ở việc nạp từng dòng ZIP qua Prisma (3,4–4 s), không phải tính toán.
- **F179**: dòng ZIP gộp theo nhóm bằng SQL; chỉ nạp từng dòng cho mã ZIP có hai mức phí. So bảng câu hỏi code cũ và mới trên bản sao DB 25 file (2.237 câu) và DB gói thử (957 câu): giống hệt từng chữ. Đồng bộ 25 file 26,3 s → 10,1 s; file nặng nhất 5,5 s → 1,7 s.


## Tối 25/12 (chủ dự án đổi kế hoạch: rà lỗi tồn đọng, rồi chuẩn bị đủ bộ Docker để 23:00 tự deploy; chưa có tên miền)

### 19:30–19:35 — chốt F179
- BE npm test đủ: 251/12/136/130 + golden. Commit 30bf59c, điền sha c462cce, push.
- Rà lại danh sách D1–D31: D30 phía máy chủ đã có (MAX_UPLOAD_NAME = 255). Phần còn lại là mức nhỏ hoặc chờ chủ dự án quyết (N20/D29, D16), giữ ghi sổ, không sửa thêm trước deploy.

### 19:35–20:15 — bộ Docker (commit 9f193cb, 121087a, 39cc66d)
- File mới: backend/Dockerfile, frontend/Dockerfile, hai .dockerignore, docker-compose.yml (migrate một lần → backend → frontend → caddy), deploy/docker/Caddyfile (`:80` theo IP, đặt tên miền thì tự HTTPS), deploy/docker/compose.env.example, deploy/docker/k33.sh (setup, admin, status, logs, update, rollback, restart, backup, restore, domain), backend/scripts/db-snapshot.js (VACUUM INTO + integrity_check), docs/TRIEN_KHAI_DOCKER.md, .github/workflows/docker.yml (build + chạy thử cụm). backup-offsite.sh nhận thêm SHARED.
- Image không chứa .env, DB, file Excel, data/, storage/ (đã kiểm bằng find trong image). Chạy bằng user node (uid 1000). Prisma và Next tắt gửi số liệu dùng thử. Giờ container theo VN.
- Thử trên máy này (Docker Desktop, DB trống ở thư mục tạm, tài khoản TEST):
  - Qua Caddy: trang 200, readiness 200, API chưa đăng nhập 401, không có header Server / X-Powered-By, có nén.
  - Đăng nhập sai 5 lần với X-Forwarded-For giả khác nhau mỗi lần: lần 6 bị khoá (429), tức không giả IP được. Gọi thẳng frontend với hai IP khác nhau: IP thứ hai không bị khoá theo IP đầu, tức máy chủ tính theo IP thật của từng người.
  - Trình duyệt: đăng nhập (cookie http), nạp F07 → đọc 434 dòng cước, mã bảng theo giờ VN; console sạch, network không lỗi (2 request bị huỷ do tải lại danh sách là bình thường).
  - Nút gạt AI ghi vào .env.backend gắn từ ngoài; khởi động lại backend: vẫn đăng nhập, dữ liệu còn, AI giữ trạng thái tắt.
  - File 27 MB: 413 kèm câu "File quá lớn: tối đa 25 MB mỗi file." (câu của máy chủ, không bị proxy cắt).
- Thử k33.sh trên Ubuntu 24.04 sạch (container privileged chạy Docker riêng bên trong, systemctl thay bằng script khởi động dockerd):
  - setup: cài Docker từ kho chính thức, ufw chỉ mở 22/80/443, tạo .env + .env.backend (600, uid 1000), build, chạy, trang 200.
  - admin (gõ mật khẩu ẩn qua terminal), status, backup, restore (tạm dừng app, giữ bản đang dùng, chạy lại), update (kéo commit TEST, build, thay bản), rollback (về image trước), domain (chặn tên miền chưa trỏ / sai chữ / trỏ nơi khác), Caddyfile hợp lệ khi có tên miền: đạt.
  - **Tìm ra lỗi trong bộ mới:** khi bước migrate hỏng, `docker compose up` đã tắt backend cũ trước → app ngừng. Đã sửa: k33.sh chạy migrate riêng trước (`docker compose run`), hỏng thì dừng, bản cũ vẫn chạy (thử lại: cùng container, healthy, API 200).
  - Lần thử đầu vướng cgroup v2 lồng nhau (riêng môi trường thử, không phải lỗi bộ cài): chia cgroup trước khi khởi động dockerd như image docker:dind.
- FE vitest lần 1 có 3 test hết giờ 5 s lúc máy đang build Docker; chạy lại khi rảnh: 61/225 đạt.

### 20:15–20:40 — bảo mật bộ Docker, F180, F181, đi lại luồng trên bản Docker
- Bảo mật (commit 020acbe): container bỏ hết quyền Linux (`cap_drop: ALL`, Caddy chỉ giữ quyền mở cổng 80/443), `no-new-privileges`, giới hạn RAM từng dịch vụ, log xoay vòng; Caddy thêm HSTS, bỏ header Server, giới hạn thân request 30 MB, không ghi access log. k33.sh setup thêm: cấu hình Docker `live-restore` (khởi động lại Docker không tắt app), cập nhật bảo mật tự động (unattended-upgrades), fail2ban cho SSH, swap 2 GB khi RAM thấp, chặn khi cổng 80/443 đang bị chương trình khác giữ, quyền thư mục data/storage 750. Thử lại trên Ubuntu 24.04 sạch: đạt (đăng nhập, nút AI, nạp F07 434 dòng).
- SITE_PASSWORD (khoá cả trang bằng một mật khẩu chung khi còn chạy http): trang và API 401 khi chưa nhập, `/q/…` (link khách) vẫn 200, nhập đúng 200, để trống thì bỏ khoá. Ghi vào docs (commit 7783e17).
- F180 (nhãn danh sách vùng xa cộng mọi nhóm của sheet), test zip-summary, FE tsc 0.
- D12 đo lại: bảng "Bảng giá đang dùng" khi có 25 file (40.549 giá) trả về một lần 41 MB JSON, mất 4–5 s, backend tăng ~500 MB RAM. Chưa sửa (cần phân trang ở cả hai phía), giữ ghi sổ.
- reader-check trên code cuối: 19 file, 40.549 giá khớp ô gốc.
- Đi lại luồng trên bản Docker đã gia cố (DB trống, tài khoản TEST, F07): ngày áp dụng → tỷ giá TEST → làm tròn từ 21 kg → 2 ô chưa đọc ("không phải giá cần lấy", cột chỉ áp từ 71 kg) → sheet danh sách vùng xa ("có cần dùng, nhắc người báo giá") → "Đúng như file (4 ô)" → duyệt → bảng đang dùng → So sánh giá USA 5 kg: 4 dịch vụ xếp hạng, dịch vụ chỉ có giá từ 21 kg được báo rõ. Console sạch, network toàn 200/201 (vài request bị huỷ do tải lại là bình thường).
- Lúc so giá thấy dòng từ 21 kg ghi "Gồm VAT 8%", dòng ≤20 kg ghi "VAT đã gồm trong giá file". Đối chiếu file: đúng (một ô ghi 0,5–20 kg đã gồm 8%, ô dưới ghi từ 21 kg chưa gồm 8%). Nhưng chứng cứ VAT của dòng giá trỏ về ô cuối sheet nói về một khoản phí khác → **F181** (Nhỏ): giữ ô ghi câu VAT của từng khoảng cân; câu "chưa VAT" sau không ghi % không thay ô chứng cứ đã ghi rõ mức. F07 đọc lại: 400 dòng ≤20 kg và 34 dòng từ 21 kg dẫn đúng ô; trạng thái/mức VAT không đổi. Test priority-fixes F181.
- Thử tiếp trên Docker: tạo phiếu từ So sánh giá (mã QT theo giờ VN), tạo link khách; gọi link không cookie: trang 200, dữ liệu không có tên đại lý, giá vốn, sheet, ô. Biên bản .md tải qua Caddy 200 (tên file đúng), có đủ câu hỏi — nhưng giờ nạp/xuất/trả lời ghi UTC không ghi múi giờ → **F182** (Nhỏ): đổi sang giờ VN, bản JSON giữ UTC.
- `docker compose up -d --wait` (lệnh CI dùng) thoát 0 khi dịch vụ migrate chạy một lần rồi thoát 0 (Compose v5.6.1 trên máy này).
- BE npm test sau F181: 251/12/136/131 + golden.
- Sau F182: BE npm test 251/12/136/132 + golden; FE vitest 62/228; BE tsc 0.

### 21:00–21:35 — diễn tập đúng các bước deploy, thử tải nặng, khởi động lại máy
- Máy Ubuntu 24.04 sạch (container lồng Docker): clone từ GitHub, `git checkout release/2026-12-26` (6dbf7d5), `sudo bash deploy/docker/k33.sh setup`: đạt trong 214 s (cài Docker, ufw, bản vá tự động, fail2ban, build, trang 200). `k33.sh admin` gõ mật khẩu ẩn qua terminal: đạt.
- Nạp 25 file mẫu (19 Excel + 6 ảnh, không AI) qua cổng của máy thử bằng đúng API giao diện dùng: 25/25 DONE, lâu nhất 53 s. RAM cao nhất: backend 1.559 MB / giới hạn 2,5 GB, frontend 68 MB, Caddy 17 MB; không bị kill, không khởi động lại.
- DB thử có 25 bảng đang dùng (700 MB): "Bảng giá đang dùng" 40.549 dòng, 39 MB (gzip), 5–6 s; so giá USA 5/30/150 kg ra 149 phương án < 1,1 s; backend cao nhất 1.128 MB. `k33.sh backup` 9 s, `status` đạt.
- Ổ C: của máy phát triển chỉ còn 1,6 GB nên máy thử bị tắt giữa chừng. Theo yêu cầu chủ dự án đã chuyển dữ liệu Docker Desktop (docker_data.vhdx 17 GB) sang D:\DockerDesktop\wsl (chép, kiểm, đổi CustomWslDistroDir, bật lại, rồi mới xoá bản trên C:); C: còn 18,8 GB. Cấu hình cũ sao lưu ở settings-store.json.bak-20261225.
- Giả lập VPS khởi động lại (xoá /run như lúc boot): backend, frontend, Caddy tự lên, trang 200.
- **F183** (Nhỏ): log k33.sh in giờ VN (VPS chạy UTC). **F184** (Vừa): `update/restart/domain` chạy migrate hai lần → hai bản sao lưu cả DB mỗi lần; sửa còn một lần (restart 24 s, update 18 s khi không đổi image). `k33.sh update` kéo commit mới từ GitHub, build, thay bản, giữ image :prev: đạt.
- Thấy rủi ro ổ đĩa: 15 bản sao lưu của DB 700 MB = 8,6 GB; giữ tối đa 10 auto + 20 trước cập nhật + 20 tay ≈ 35 GB. Không đổi số bản giữ (chủ dự án quyết). **F185** (Vừa): thiếu chỗ cho một bản sao + 1 GB chừa thì không sao lưu — script migrate/backup dừng kèm câu báo (update dừng trước khi thay app), sao lưu tự động bỏ qua và ghi log; `status` hiện số file và dung lượng thư mục sao lưu; tài liệu mục 6 thêm đoạn dung lượng.

### 21:35–21:45 — kiểm lại F185 trên máy thử, mở bảng đang dùng bằng trình duyệt, dọn
- Sau F185: BE tsc 0; npm test 252/12/136/132 + golden; db-backup.test.js 5/5.
- `k33.sh update` lên d803e3e: 108 s, đúng 1 bản sao lưu trước cập nhật. Thử thiếu chỗ (đặt mức chừa rất lớn cho riêng một lần chạy migrate): thoát 1 kèm câu báo, app vẫn chạy, trang 200. `status` hiện "Bản sao lưu: 16 file, 9.2G".
- Trình duyệt trên máy thử (25 bảng đang dùng, tài khoản TEST): "Bảng giá đang dùng" chia trang 100 dòng; lần đầu hiện bảng ~9,5 s (chủ yếu chờ API), tác vụ dài nhất 359 ms, không treo tab; lọc USA 3.714 dòng / 38 trang ~1,4 s. Console không lỗi/cảnh báo, network toàn 200. Backend không khởi động lại, không bị kill vì RAM.
- Dọn: xoá máy thử và volume của nó, các bản DB thử và dữ liệu thử trong thư mục tạm.

## Đêm 25→26/12 — vòng lặp tới 07:00 (nhánh overnight/2026-12-26 từ main 5a4bad0)
- 23:42 chủ dự án: "rà soát các lỗi theo plan … mvp production ổn nhất", rồi "chạy tới 7h sáng mai, cứ theo vòng lặp cũ" và "đảm bảo dùng dữ liệu thật để kiểm tra". Plan = bản đánh giá production tối 25/12 (D12, D3/D10, cảnh báo khi app chết, sao lưu ngoài VPS, SSH bằng khoá, D2 CSP, CSV).
- Quyết định: không gộp main cả đêm (push main = VPS tự deploy); chỉ push nhánh overnight/2026-12-26. Kiểm bằng 25 file thật trong tn/ (không đại lý thử); AI chỉ F22 (AI#1) + F03 (AI#2).
- Phase A: RUNBOOK thêm mục đêm 25→26/12; REPORT_0700 (sáng 25/12) lưu thành REPORT_prev_1225.md; DB thử `data/n1227` từ snapshot rỗng `data/n1227-snap`.

### Vòng 1 (sửa nợ cũ)
- D12 (9d76e3c): đo trên bản sao DB 25 file thật, mọi bảng coi là đang dùng: API cũ 40.549 dòng, 3,3–4,3 s, JSON 41,3 MB, RSS +475 MB lần đầu. Thêm `GET /rates/page` (lọc tuyến / giao nội địa / chữ tìm + chia trang ở máy chủ) và `GET /rates/export` (cột gọn cho CSV); màn đổi sang trang 100 dòng, tìm chờ gõ xong 300 ms, CSV tải khi bấm. Sau: 0,1 MB, 0,6–0,8 s, RSS +73 MB; tổng 40.453 + 96 dòng giao nội địa = 40.549. So cách lọc cũ (trình duyệt) với mới: 176 trường hợp (7 tuyến × cước/nội địa × 11 chữ tìm lấy từ dữ liệu), lệch 0, từng dòng JSON giống hệt. Test: p0-table (D12), sales-view (2 đường mới chặn Sales chưa cấp quyền giá vốn), FE rates-page.test.tsx 4/4.
- D3/D10 (e99ce7d): màn Trợ lý gọi `/clarifications` cho từng bảng chờ chỉ để đếm, mà API này đồng bộ lại câu hỏi mỗi lần gọi (25 bảng ≈ 10 s máy chủ). `/intake/batches` trả `open_question_count` bằng một groupBy với OPEN_REQUIRED_QUESTIONS (cùng định nghĩa cổng chặn duyệt và màn hội thoại). Duyệt phụ phí hàng loạt nay làm mới cả danh sách bảng. Test: sales-view (đếm đúng 3/6 câu mẫu), FE assistant.test 23/23 (không còn gọi /clarifications ở màn đầu).
- 23:59 vòng nạp 1 lần đầu lỗi "fetch failed": script nạp qua proxy FE 3015 mà FE chưa bật; DB vẫn 0 phiếu. Bật FE rồi chạy lại.
- 00:03 vòng nạp 1 (n27a, code sau D12 + D3): 18 Excel + F22 (đọc Excel) DONE, 6 ảnh/PDF AI_UNAVAILABLE (đúng, AI tắt); verify so n26a: diff [], 40.549 giá, lệch 0, thiếu ô 0, open_q 1.660, không dòng mồ côi; idempotency F07: trùng, không thêm phiếu (25/25/40.549).
- Đối chiếu số câu (n27/count-parity.js): 19 bảng chờ, máy chủ = buildInterview (FE) = blocker_open (cổng duyệt) 19/19, không lệch cả trước khi đồng bộ; /intake/batches 31 ms, 19 lần /clarifications 2,3 s.
- Trình duyệt (localhost, bản build .next-n27): màn Trợ lý hiện "Còn N câu hỏi" đúng, không gọi /clarifications, console sạch; mở một bảng chờ: "còn 5 câu hỏi" khớp danh sách. Bảng giá đang dùng (BE trên bản sao 25 bảng đang dùng `data/n27rates`): trang 1 = 100/40.453 dòng, 96 dòng nội địa, 7 tuyến; lọc một tuyến 3.714 dòng 0,27 s; gõ "zone 3" từng chữ → 1 lượt gọi, 2.664 dòng đều khớp; xuất CSV 1,4 MB 1,1 s; console sạch.
- Export: đọc theo lô id 4–5 s → một câu đọc cột cần 1,2–1,3 s (1d7a881), 176 trường hợp vẫn khớp.
- F189 Uptime (a9e1198), F190 ssh-key-only (81f0a92, 22/22 trong container Ubuntu 24.04 + sshd thật).
- F188 CSP (b0714ce): build lại .next-n27, đi mọi mục menu bằng tài khoản Quản trị, logo data: ở Mẫu phiếu báo giá (không lưu), tạo phiếu TEST trên bản sao → Tạo link → mở /q/ ở phiên riêng: hiện tổng, không lộ đại lý/giá vốn; console không có vi phạm CSP.
- Kiểm cuối vòng 1: BE tsc 0, npm test 254/12/136/132 + golden; FE tsc 0, vitest 64 file / 236 test.

### Vòng 2 (be-ops: bộ Docker, cấu hình, thời gian chờ; a11y ô chọn)
- 00:25 be-ops (SKILL + delivery-operations, lifecycle, config-secrets, observability): image gốc trôi → **F192** (48132cd) ghim node 24.24.0 / caddy 2.11.9, digest trùng bản đang dùng; Dependabot thêm docker + docker-compose. Đã đạt, không sửa: nhiều tầng + chạy bằng user node; migrate chạy riêng trước backend; liveness/readiness tách (BE-22) + enableShutdownHooks; mọi lời gọi AI có thời gian chờ (BE-23); K33_REF_SECRET không đặt thì sinh ngẫu nhiên mỗi lần chạy, không có mã bí mật mặc định (BE-19); số trong env sai thì dừng khởi động. deploy.yml chỉ chạy khi CI + Docker xanh trên push main, không dùng action bên ngoài.
- Sao lưu ngoài VPS (deploy/backup-offsite.sh): chạy đúng với SHARED=/opt/k33; cố ý không xoá bản cũ ở nơi lưu (quyết định giữ toàn bộ dữ liệu) → nơi lưu tăng mỗi ngày; ghi NOTES_FOR_OWNER (chọn nơi lưu + có dọn theo vòng đời không).
- 00:29 vòng nạp 2 (n27b, sau F192): 18 Excel + F22 DONE, 6 ảnh/PDF AI_UNAVAILABLE; so n27a: diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 nạp lại: trùng, 25/25/40.549.
- 00:40 F191 (Chrome "form field should have id or name"): quét 15 màn — ô bị báo là `<select>` ẩn của Radix (aria-hidden), nút chọn thật đều có tên → không phải lỗi a11y, để nguyên.

### Vòng 3 (fe-a11y / fe-data trên màn sửa tối nay)
- 00:42 kiểm làm mới cache sau D3: trả lời nhiều câu (answer-many) gọi refreshBatchData → có làm mới /intake/batches (em đọc nhầm lúc đầu, không có lỗi); kích hoạt bảng làm mới khoá ['rates'] → gồm ratesPage. Giá trọn gói ở Bảng giá lấy từ cột đã lưu trên từng dòng, không phụ thuộc bảng PPXD lúc đọc.
- 00:45 fe-a11y trên Bảng giá đang dùng (BE trên bản sao 25 bảng đang dùng `data/n27rates`; mật khẩu tài khoản TEST của bản sao đặt lại bằng hash của DB thử n1227): **F193** (tiêu điểm rơi về body khi bấm Trang sau; trang bị kéo về 1 nếu bấm trong 300 ms đầu — test mới bắt được), **F194** (aria-pressed nút tuyến) → 8eba5c9. Test đỏ khi bỏ sửa, xanh khi có. FE tsc 0; build lại .next-n27; Chrome: Enter thật trang 3→5 giữ tiêu điểm, lọc Mỹ + "zone 3" 18 dòng, network 200 (1 ERR_ABORTED do bấm 2 lần liền — huỷ trang cũ, đúng), console sạch. Vitest 64 file / 238 test.
- F195 (NIT, để lại): "Xem thêm" lần cuối ở điểm nên xem làm mất tiêu điểm.

### Vòng 4 (đi trọn luồng trên file thật, code sau F193/F194)
- 00:47 BE trên `data/n1227` (25 file thật nạp ở vòng 2). Chọn F01 (88 giá, 3 câu bắt buộc). Trên Chrome (Quản trị TEST): trả lời ngày hiệu lực = hôm nay, PPXD = đã gồm, làm tròn = lên 1 kg (lựa chọn TEST trên bản thử) → "Đủ điều kiện duyệt" → tích chịu trách nhiệm → Duyệt & áp dụng → "Đã kích hoạt bản v1".
- Sau kích hoạt: Bảng giá đang dùng 88/88 dòng (một tuyến nên không hiện nút tuyến); huy hiệu Trợ lý 19 → 18; màn đầu 18 bảng chờ / 580 câu = API /intake/batches (PENDING_REVIEW 18 bảng 580 câu, ACTIVE 1 bảng 0 câu).
- So sánh giá (nước nhận đúng tuyến của F01, 5 kg): 2 lựa chọn; giá trên màn = base_rate = baseline_allin = ô gốc (2/2 vùng). Tạo phiếu: tổng = giá so sánh, hạn 7 ngày. Tạo link → mở /q/ ở phiên riêng không đăng nhập: có tổng; chữ trên trang và JSON /public/quotes không có tên đại lý, tên file, giá mua/giá vốn, ô trong file (hai lần dương tính giả: "stylesheet", "extra_costs_possible"). Console trang khách sạch; trang quản trị chỉ còn gợi ý F191.

### Vòng 5 (be-authz: BE-14, BE-15, BR-4)
- 00:52 liệt kê mọi đường API từ metadata Nest (script n27/routes.js trên dist): 108 đường; 4 đường PUBLIC (health, đăng nhập/đăng xuất, xem phiếu qua link) đều có lý do; đường không khai @Roles chỉ Quản trị gọi được (AuthGuard mặc định chặn) → BE-14 đạt.
- 11 đường ghi mà Sales/Khách gọi được đều kiểm phạm vi ở service: khách (scope salesUserId), yêu cầu báo giá (visible), link phiếu (visibleSnapshot), tạo phiếu (customers.usable + assertQuotable), cổng khách (customerOf + portalSnapshotCode). Lọc `customer_id` do người gọi gửi được AND với phạm vi của Sales → BE-15/BR-4 đạt.
- Gọi thật bằng tài khoản Sales TEST (không quyền giá vốn) 10 đường GET không có +cost: so với 96 tên đại lý / tên file trong DB thử → 0 lần khớp, không có chuỗi giống khoá, không có chữ giá vốn; ai-config trả maskedKey null cho người không phải Quản trị. Không có lỗi mới.

### Vòng 6 (fe-skel: màn khi máy chủ đang khởi động lại — deploy tự động gây ra)
- 00:55 tắt BE, mở app: "Đang kết nối…" rồi "Chưa kết nối được máy chủ. Kiểm tra máy chủ đã chạy chưa…"; bật BE lại: 40 s sau vẫn đứng đó → **F196** (4b4a2db): tự hỏi lại mỗi 5 s; lần build đầu thấy câu báo nhảy qua lại với "Đang kết nối…" (TanStack v5 đưa truy vấn chưa có dữ liệu về pending mỗi lượt) → giữ câu báo tới khi kết nối được. Chrome: câu báo đứng yên 20 s khi BE tắt; bật BE → tự vào app sau ~6 s, vẫn đăng nhập.
- Đang dùng app thì BE tắt: Lịch sử, Yêu cầu, Khách hàng, Bảng giá, Kiểm duyệt, Tính giá nhanh đều báo "Không kết nối được máy chủ… thử lại sau ít phút" + nút Thử lại (fe-skel đạt; màn đã có dữ liệu trong cache vẫn hiện dữ liệu cũ). Nhưng các khối lỗi không có role=alert, và Kiểm duyệt bảo "Kiểm tra backend" → **F197** (b76aba4). Kiểm lại trên Chrome: 6/6 màn có role=alert.
- Ghi chú: một lần em chạy FE tách rời (nohup) → đã dừng đúng PID đó và chạy lại dạng tác vụ nền có ID.
- FE tsc 0; vitest 66 file / 241 test.

### Vòng 7 (be-persist: khoá ghi SQLite)
- 01:05 PrismaService đặt busy_timeout bằng PRAGMA một lần. Đo bằng 40 lượt gọi song song trên bản sao DB rỗng: 25 lượt = 10000 ms, 15 lượt = 5000 ms (kết nối khác trong pool giữ mặc định Prisma); `connection_limit=1` hay `socket_timeout=10` thì 40/40 = 10000 → **F198** (6efc34e): `?socket_timeout=10` trong URL DB của schema.prisma; demo.js lấy cùng tham số. `prisma db push` với URL có tham số: tạo đúng file, không dính tham số vào tên.
- Ranh giới thật: build image backend Docker từ nhánh, chạy db-snapshot + `prisma db push` + PrismaService mặc định trong container (cap_drop ALL, no-new-privileges, volume tạm): busy_timeout 40/40 = 10000, journal wal, file DB đúng tên. Xoá volume tạm sau khi đo.
- Test sqlite-pool (đỏ khi bỏ tham số). BE tsc 0; npm test 255/12/136/132 + golden.
- 01:13 vòng nạp 3 (n27c, sau F198): 18 Excel + F22 DONE, 6 ảnh/PDF AI_UNAVAILABLE; so n27b: diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 nạp lại: trùng, 25/25/40.549.
- 01:16 tải đồng thời trên dữ liệu thật: "Đọc lại file" bảng lớn nhất (7.122 giá, 3,6 s, SUCCESS) cùng lúc 30 lượt đăng nhập (mỗi lượt ghi phiên) + 6 lượt đọc danh sách: 36/36 trả 200, chậm nhất 1,7 s; log BE không có "locked"/SQLITE_BUSY.

### Vòng 8 (be-async + be-ops: deploy và bước bật HTTPS)
- 01:20 tắt cứng giữa lúc nạp đã thử chiều 25/12 (tự đọc tiếp, không nhân đôi) → không làm lại.
- Lệnh `k33.sh domain` chưa từng được diễn tập ở chế độ HTTPS. Diễn tập: build image backend + frontend từ nhánh, chạy cụm compose thật (project riêng `k33https`, thư mục tạm trong scratchpad, khoá ngẫu nhiên tạm, tài khoản Quản trị TEST) với SITE_ADDRESS=k33.localhost (Caddy cấp chứng chỉ nội bộ), COOKIE_SECURE=on.
  - Đạt: http→https 308; trang có CSP, HSTS, X-Frame-Options; đăng nhập qua HTTPS đặt cookie `__Host-k33_session` (HttpOnly, Secure, SameSite=Lax), /auth/me nhận phiên; Origin lạ 403. Origin http cùng host được nhận khi không có Sec-Fetch-Site (chỉ client không phải trình duyệt, không mang cookie người dùng) → không phải lỗi.
  - Lỗi: link cũ `http://<IP>/q/…` → 308 sang `https://<IP>/…` → hỏng → **F199** (8c76796). Sau sửa: link cũ theo IP → tên miền, cùng đường dẫn + query, trang khách 200; chế độ IP không đổi (trang 200, trang khách 200, đăng nhập http đạt).
  - Dọn: `compose down -v` project k33https (0 container còn lại). Không đụng image/volume của các lần thử khác.
- NOTES_FOR_OWNER: thêm N21–N24 (nơi sao lưu ngoài VPS, secret UPTIME_URL, ssh-key-only, PR Dependabot).

### Vòng 9 (be-ops cảnh báo + fe-perf màn Kiểm duyệt trên dữ liệu thật)
- 01:28 uptime.yml: curl không theo 308 → sau khi bật tên miền sẽ báo app chết sai → **F200** (64ffa68). Kiểm bằng đúng script của workflow với máy chủ cục bộ trả 308 (trước: exit 1; sau: 200 đạt; cổng đóng vẫn lỗi; secret trống bỏ qua).
- 01:30 đo từng màn (đăng nhập TEST lại vì phiên hết hạn): Kiểm duyệt nặng nhất (7 lượt gọi, ~0,5 MB cho lô lớn); các màn khác < 2 KB. Chọn lô có 115 câu hỏi: INP 138 ms (đạt).
- Bước "2. Xem giá" sheet 1.534 giá: INP 294 ms (1x) / 1.456 ms (4x). Trace: định dạng tiền chiếm 696 ms → **F201** (0210e16). Sau sửa 190 ms (1x); 4x còn ~1,4 s do style/layout bảng lớn → để sau, không sửa khi chưa có cách đo được lợi.
- DraftTablePanel (Trợ lý) cũng định dạng có options nhưng chia trang 200 dòng → ≤ 400 lần gọi (~13 ms) → không sửa.
- FE tsc 0; vitest 66 file / 243 test; FE build lại vào .next-n27 (tác vụ nền mới).
- 01:45 vòng nạp 4 (n27d, sau F200/F201): 18 Excel + F22 DONE, 6 ảnh/PDF AI_UNAVAILABLE; so n27c: diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 nạp lại: trùng.

### Vòng 10 (be-sec BE-16/BE-17: giới hạn mọi đầu vào)
- 01:50 thân yêu cầu: JSON 10 MB, raw 30 MB, file nạp 25 MB (multer). ValidationPipe whitelist; mảng trong DTO đều có ArrayMaxSize(500). Một route tỷ giá dùng kiểu khai tại chỗ (không qua class-validator) nhưng service tự kiểm mã tiền + số > 0 + mức hợp lý, chỉ Quản trị gọi → không phải lỗi.
- Excel là file nén: chặn trước khi đọc nếu tổng kích thước khai > 400 MB hoặc > 10.000 mục; worker đọc có trần bộ nhớ + giờ. Mọi `limit` trên URL có trần (100/200/500); chữ tìm cắt 100 ký tự.
- Không có URL do người dùng nhập được gọi ra ngoài (URL nhà cung cấp AI là hằng) → không có mặt SSRF. Giới hạn ghi 300/phút, trang công khai 60/phút; khoá đăng nhập sai theo tên + IP thật (TRUST_PROXY=loopback,uniquelocal trong compose, Caddy không nhận X-Forwarded-For từ trình duyệt).
- Không có lỗi mới.

### Vòng 11 (fe-a11y: đi bằng bàn phím luồng chính ở Trợ lý, dữ liệu thật)
- 01:52 phím thật trên Chrome: Enter mở bảng 434 giá → focus về body; nút "Về danh sách" cũng vậy → **F202** (46ce0c0). Sau sửa: focus tên đại lý (h2), Shift+Tab tới nút về; về danh sách → đúng dòng vừa mở.
- 01:55 trả lời câu "ngày hiệu lực" bằng Enter (câu trả lời TEST trên bản sao dữ liệu thử): ghi được, có thông báo "Đã ghi", nhưng focus về body → **F203** (02bbd8d). Lần build đầu focus nhảy sang sheet kế tiếp dù sheet đang làm còn câu → sửa thứ tự ưu tiên (ở lại sheet chứa câu hỏi) + test lồng nhau. Kiểm lại: câu trong sheet → focus về đúng sheet đó.
- FE tsc 0; vitest 68 file / 250 test; FE build lại (.next-n27), console sạch.

### Vòng 12 (be-ops: tải thật trên Docker + khoá ghi khi lưu file lớn)
- 02:00 cụm compose thật (image build từ nhánh, project riêng, DB trống, admin TEST): 25 file gửi cùng lúc (nhận hết trong 0,9 s, hàng đợi chạy lần lượt). Lượt đầu 18 SUCCESS + 7 cần chọn đại lý (giống chạy máy: 1 Excel + 6 ảnh); chọn lại → 6 AI_UNAVAILABLE + 1 SUCCESS. Tổng 962 s (ổ gắn từ Windows chậm).
  - Bộ nhớ: backend cao nhất 1.588 / 2.560 MiB, frontend 135 MiB; 0 lần khởi động lại, không OOM. DB trong container: 25 phiếu / 25 lô / 40.549 giá / 1.660 câu mở = bằng bản chạy máy.
  - Dọn: `compose down -v` (0 container còn lại).
- Thấy 2 lượt đăng nhập 500 trong lúc ghi file lớn → dựng lại bằng script: lệnh ghi qua model khi khoá bị giữ → P1008, bộ lọc không nhận là bận → **F204** (2034786). Có từ trước F198.
- Đo khoá ghi (ổ máy, không gắn Windows): "Đọc lại file" F08 61 s, khoá ghi bị giữ tổng 30,3 s, lâu nhất 21,5 s liền (2 đợt). Trong lúc đó mọi lệnh ghi khác (đăng nhập, trả lời câu hỏi) phải chờ, quá giờ thì nhận 503 thân thiện (sau F204). Kiểm HTTP: đăng nhập giữa đợt khoá → 503 sau 22 s, đúng lời nhắn.
- Để lại (cần đổi cấu trúc, rủi ro vừa): chia việc lưu file lớn thành nhiều giao dịch nhỏ để rút ngắn thời gian giữ khoá. Hiện lưu cả lô trong một giao dịch để "được hết hoặc không gì"; chia nhỏ cần thêm trạng thái "đang lưu" để không lộ lô dở. Ghi vào backlog D-mới, không làm đêm nay.
- BE: tsc 0; `npm test` (BE tắt) exit 0, golden đạt (overnight/betest-n27-3.txt, không commit).
- 02:44 vòng nạp 5 (n27e, sau F202–F204): 18 Excel + F22 DONE, 6 ảnh/PDF AI_UNAVAILABLE; so n27d: diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 nạp lại: trùng, 25/25/40.549.
- Nạp trùng F07 hai lần cùng lúc: "cùng mã việc" lúc có lúc không (n27d không, n27e có). Không phải lỗi: file đã có nên lần đầu xong trong vài ms, lần sau tới khi việc đầu đã xong thì tạo việc mới và bị chặn ở bước kiểm trùng trong DB; cả hai đều báo trùng, vẫn 25 phiếu.

### Vòng 13 (nợ cũ D27: ghi chú PPXD/VAT trong CSV)
- 02:50 D27 → **F205** (279a68c): đọc dòng ghi chú đứng riêng của CSV bằng bộ đọc ghi chú Excel. Test đỏ trước; upload-safety 138/138; `npm test` (BE tắt) exit 0: 256/12/138/132 + golden (overnight/betest-n27-4.txt).
- 02:58 vòng nạp 6 (n27f, sau F205): 18 Excel + F22 DONE, 6 ảnh/PDF AI_UNAVAILABLE; so n27e: diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07: trùng.
- 03:00 trình duyệt (Ops TEST, file CSV TEST, đại lý mới tên TEST): 3 giá, chỉ còn câu ngày hiệu lực; sheet CSV "Theo file: Đã bao gồm PPXD (INCLUDED) / VAT (INCLUDED)"; console sạch, không request lỗi.
- 03:05 D24 phần tab → **F206** (4230cbf). upload-safety 139/139. Vòng nạp 7 (n27g, BE build lại sau F205/F206): so n27f diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 trùng. Trình duyệt: CSV tab TEST đọc 4 giá, ô gốc đúng; console sạch.
- Cân dạng khoảng ("0.5-1") trong CSV: không sửa — phải đoán giá là theo kg hay theo lô; hiện hệ thống báo "không đọc được" (an toàn).

### Vòng 14 (fe-layout D7 + fe-a11y: thanh dính chồng nhau)
- 03:15 đo lại D7 trên Chrome 360 px: header dính, cao 205/740 px → **F207** (0a470b7).
- Lúc đo thấy thanh trên màn hội thoại cũng `sticky top-0` nhưng z thấp hơn header → ở desktop cuộn là bị che hết (điểm giữa thanh là header) → **F208** (23d505f). Test vitest 3 mới, đỏ hết với hook rỗng. FE tsc 0; build lại .next-n27 (tác vụ FE mới).
- Kiểm 360/768/1024/1280/1440 px trên bảng 115 câu (dữ liệu thật): thanh luôn ngay dưới header (0/133/93/65/65 px), nút "Về danh sách" thấy được, không tràn ngang, console sạch.
- Tiêu đề bảng `sticky top-0` ở màn Kiểm duyệt nằm trong bảng `overflow: hidden` → không dính theo trang, không bị che → không sửa.

### Vòng 15 (trang khách /q/ trên điện thoại + bàn phím luồng Sales)
- 03:20 dựng phiếu TEST: bảng 88 giá (F01), trả lời TEST (ngày = hôm nay, PPXD đã gồm, làm tròn lên 1 kg), kích hoạt; So sánh New Zealand 5 kg → Tạo phiếu → Tạo link (localhost).
- /q/ ở phiên riêng không đăng nhập, 360 px: không tràn ngang; API công khai không có trường nội bộ (đại lý, giá vốn, ô file); Lighthouse mobile a11y/best practices 100; trang có `noindex, nofollow`, Referrer-Policy strict-origin-when-cross-origin, API `no-store` + `no-referrer` → không có lỗi.
- Đóng phiếu tự mở sau "Tạo phiếu" → focus về body → **F209** (61c312c). FE build lại (.next-n27), kiểm bằng phím thật; vitest 69 file / 255 test.
- 03:27 vòng nạp 8 (n27h, sau F207–F209): so n27g diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 trùng.

### Vòng 16 (AI thật: chỉ AI#1 = F22 và AI#2 = F03)
- 03:33 DB trống (khôi phục snap), backend `--ai` (khoá đọc qua K33_ENV_FILE, không mở .env). Nạp mới F22 (222 s, SUCCESS) rồi F03 (38 s, SUCCESS). Sổ lượt AI: +2 (đúng 2 file). ai-cache 14 mục; giữ bản sao ở data/n1227-aicache-n27. Log máy chủ 0 ERROR. Tắt AI ngay sau đó (bật lại không --ai).
- Đối chiếu: F22 1.617 giá, lệch 0, thiếu ô 0, 104 câu (không AI 99, AI thêm 5) — y hệt vòng it34. F03 34 giá, ngày áp dụng, 5 câu — y hệt it34; so từng dòng (vùng, mốc cân, giá, tiền, PPXD, VAT, đơn vị) với bản it34 đã đối chiếu tay với ảnh: 34/34 trùng.
- Nạp trùng F22 hai lần cùng lúc (không AI): trùng, vẫn 2 phiếu / 1.651 giá, không thêm lượt AI.
- Trình duyệt: F03 "Đọc bởi: AI (file ảnh/PDF)… đối chiếu từng số"; F22 "hệ thống + AI… AI rà ghi chú 17 sheet, gợi ý 110 phụ phí (đang giữ, chưa tính vào giá)"; console sạch.

### Vòng 17 (be-api đường lỗi + be-resilience giới hạn giờ gọi AI)
- 03:38 be-api: 12 yêu cầu sai dạng → đều 4xx có lời nhắn; 2 câu tiếng Anh của framework → R112 (NIT, để lại).
- be-resilience BE-23: thân trả lời AI đọc ngoài giới hạn giờ → **F210** (093ff1d). Test đỏ trước (treo > 4 s), sau sửa đạt; trả hàm cũ về thì đỏ lại. Gọi AI thật 1 lần (F03, DB trống không cache): SUCCESS, 34/34 trùng it34, sổ lượt AI 316 → 317, log 0 ERROR; tắt AI ngay; giữ ai-cache ở data/n1227-aicache-n27b.

### Vòng 18 (fe-ux: ngăn lỗi khi nạp file lớn)
- 03:45 file TEST 27 MB → máy chủ 413 "File quá lớn: tối đa 25 MB mỗi file." sau 102 ms; nhưng trình duyệt tải hết file mới biết, file trên 30 MB còn bị cổng chặn với câu chung → **F211** (111fb62). Test vitest đỏ trước, sau sửa đạt; FE tsc 0; vitest 70 file / 257 test.
- Lần build đầu quên BACKEND_URL → FE gọi cổng mặc định 3001 → 500 ở /auth/me. Build lại có BACKEND_URL (đã ghi trong RUNBOOK: địa chỉ backend chốt lúc build).
- Chrome (Ops TEST): file 27 MB bị chặn ngay ở màn Trợ lý và ngăn Nạp bảng giá ("big-test.xlsx: File quá lớn: tối đa 25 MB mỗi file.", role=alert), không có POST; file CSV TEST nhỏ vẫn gửi (POST 201); console sạch.
- 03:55 push nhánh (111fb62). Vòng nạp 9 (n27i, sau F211): so n27h diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 trùng.

### Vòng 19 (be-persist: khoá ghi khi lưu file có danh sách mã ZIP dài)
- 04:05 gắn tạm dòng đo giờ (đã gỡ, không commit) khi "Đọc lại file" F08: giao dịch chính 21,8 s, trong đó ghi 115.166 dòng phụ phí ~19 s; ghi 212.765 dòng sheet 9,2 s (giao dịch riêng). Đo khoá: giữ 30,6 s, dài nhất 21,5 s.
- Kiểm trước khi sửa: mỗi bảng một phiếu nhận riêng (bản chỉnh sửa tạo phiếu mới) → phụ phí / dòng sheet theo phiếu chỉ thuộc đúng bảng đang đọc; bảng ở INGESTING không duyệt / kích hoạt được; báo giá chỉ lấy phụ phí ACTIVE (bảng đọc lại không có).
- **F212** (c85cd8f). Lần 1 (ghi từng lệnh): khoá dài nhất 5,0 s nhưng chậm; xoá theo danh sách id 14,9 s → đổi sang lệnh xoá theo rowid từng 5.000 dòng. Test thấy hai giao dịch sát nhau không chừa khe cho lệnh khác chen → nghỉ 100 ms giữa đợt. Test cũ "nạp đứt giữa chừng" đỏ → không sửa test mà dựng dòng phụ phí trước giao dịch (lỗi dựng vẫn không để lại bảng).
- BE tsc 0; `npm test` (BE tắt) exit 0: 257/12/139/134 + golden (betest-n27-7.txt + betest-n27-prio.txt, không commit). Lần chạy đầu thấy test hướng dẫn đỏ do F210 → **F213** (b083731).
- Vòng nạp 10 (n27j) và 11 (n27k, code cuối): so vòng trước diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi, F07 trùng; tổng 568.905 dòng phụ phí / 1.016.977 dòng sheet, F08 đúng 115.166 / 212.765 như code cũ; đọc lại F08 xong tổng không đổi.
- F08 thật với code cuối: đọc lại 80 s (trước 62 s), khoá dài nhất 2,6 s (trước 21,5 s), 70/70 đăng nhập trong lúc đọc lại đều 200, chậm nhất 2,1 s. Nạp 18 Excel: 331 → 361 s.

### Vòng 20 (be-async: đọc lại chen vào lúc đang lưu; be-persist: các thao tác ghi lớn khác)
- 04:55 rà lại F212: giao diện coi bảng INGESTING là "bị đứt" và cho bấm "Đọc lại" ngay cả khi file đang lưu bình thường; khoá chống chạy chồng chỉ có cho đọc lại, không có cho lượt nạp đầu → **F214** (b418c15). Test mới đỏ khi bỏ chặn. Lần sửa đầu lỡ chạy prettier làm đổi định dạng cả file → lấy lại bản HEAD, áp lại đúng phần chặn (diff 67 dòng, chủ yếu thụt lề).
- `npm test` (BE tắt) exit 0: 257/12/139/135 + golden (betest-n27-8.txt, không commit).
- Vòng nạp 12 (n27l): gọi đọc lại qua HTTP đúng lúc F08 đang lưu → 409 + lời nhắn; so n27k diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 trùng; 568.905 phụ phí / 1.016.977 dòng sheet (không đổi).
- "Tạo bản chỉnh sửa" F08 (dữ liệu thử): giữ khoá 29,3 s liền, 1/26 lượt đăng nhập 503 sau 22 s → D32 (để sau, rủi ro vừa).
- Kích hoạt: chỉ có lệnh cập nhật hàng loạt; đo trên bản sao DB: đổi trạng thái 115.166 phụ phí 1,1 s → không sửa.
- Nhãn "bị đứt giữa chừng" lúc đang lưu → D33 (NIT, để sau).
- 05:05 cỡ DB đủ 25 file: 0,7 GB (phụ phí mã ZIP + dòng sheet chiếm phần lớn); nén gzip mức nhanh 0,7 GB → 77 MB trong 2 s; 17 bản sao lưu không nén ~12 GB → NOTES N25 (mặc định giữ nguyên, đã có chặn khi thiếu chỗ).

### Vòng 21 (AI sau F212: đúng 2 file AI#1 = F22, AI#2 = F03, dùng cache)
- 05:10 DB trống + chép ai-cache của vòng 16 (14 mục), backend `--ai` (khoá qua K33_ENV_FILE, không mở .env). Nạp F22 (16 s) rồi F03 (2 s): đều SUCCESS, trúng cache hết — sổ lượt AI vẫn 317, cache vẫn 14 mục → không có lượt gọi AI mới; log 0 ERROR. Tắt AI ngay sau đó.
- F22: 1.617 giá, 104 câu mở, 110 phụ phí AI gợi ý đang giữ (HOLD) = vòng 16. F03: 34 giá, ngày áp dụng đúng, 5 câu; so từng dòng 34/34 trùng bản đã đối chiếu tay.

### Vòng 22 (fe-ux: bảng đang lưu hiện như bị đứt — D33)
- 05:10 **F215** (3c3cd70): API danh sách bảng có `saving`; Trợ lý (thẻ danh sách + màn hội thoại) và Kiểm duyệt ghi "đang lưu", khoá nút đọc lại, tự hỏi lại mỗi 2 s và tự mở bảng khi lưu xong. Test BE (isSaving trong lúc lưu / sau khi lưu) + vitest 4 (2 đỏ trên code cũ). FE tsc 0; vitest 71 file / 261 test; BE `npm test` 257/12/139/135 + golden (betest-n27-9.txt).
- Chrome (Ops TEST, dữ liệu thật): nạp F08 qua hàng đợi, mở bảng lúc đang lưu → "Đang lưu file vừa nạp…" (role=status), không nút đọc lại; lưu xong tự chuyển sang hội thoại; danh sách ngừng hỏi lại khi hết bảng đang lưu (21 lượt rồi đứng). F07: thẻ danh sách "Đang lưu…" (không đỏ), màn Kiểm duyệt banner "Đang lưu file vừa nạp…", nút đọc lại bị khoá; 35 s sau tự cập nhật, có giá + 3 tab sheet. Console sạch, 80 lượt gọi API không lỗi.
- 05:30 vòng nạp 13 (n27m, code cuối 3c3cd70): so n27l diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi; F07 trùng; 25/25/40.549; 568.905 phụ phí / 1.016.977 dòng sheet; log 0 ERROR.

## Sáng 26/12 (05:45–11:00) — chủ dự án: "tiếp tục sửa các lỗi đi, chạy tới 11h trưa"
- Cùng nhánh overnight/2026-12-26, vẫn không gộp main. Dừng mở đợt mới 10:20, chốt 10:30–11:00 (REPORT_1100.md).

### Vòng 23 (be-persist: D32 tạo bản chỉnh sửa giữ khoá 29 s)
- 05:50 đo: giao dịch tương tác Prisma trên SQLite giữ khoá ghi ngay từ lúc đọc (script m26/txmode.js) → đọc bản gốc phải ở ngoài giao dịch.
- **F216** (db9b7f8). Test 2 mới trong ingest-lock (một đỏ trên code cũ). ingest-lock 5/5; finding-reviews + upload-safety 144/144; `npm test` (BE tắt) exit 0: 257/12/139/137 + golden (betest-m26-1.txt, không commit).
- F08 thật (BE trên data/n1227, gọi qua proxy FE như giao diện): 201 sau 33 s; khoá giữ tổng 29,6 → 24,3 s, dài nhất 29,3 → 3,1 s (17 khoảng); đăng nhập mỗi giây 64/64 = 200, chậm nhất 1,1 s (trước 1/26 = 503 sau 22 s). Bản chép so bản gốc: 4.399 / 115.166 / 212.765 / 165 câu / 134 nước-vùng / 1 file gốc; từng dòng phụ phí và dòng sheet lệch 0; 30 câu trỏ phụ phí đều trỏ đúng phụ phí của bản mới; 0 phiếu nhận không có bảng; log BE 0 lỗi.
- Rà be-ops thêm: log container đã giới hạn (20 MB × 5, cả compose lẫn daemon.json); phiên hết hạn được dọn mỗi lần đăng nhập → không lỗi. D6 (lưu phiếu không có khoá idempotency): nút "Tạo phiếu" đã khoá khi đang lưu → giữ hoãn.

### Vòng 24 (fe-perf luồng Sales: So sánh giá trên đủ 25 bảng thật đang dùng)
- 08:45 bản sao DB `data/m26sales` (từ n27rates: 25 bảng đang dùng; phụ phí chờ duyệt đổi thành đang dùng — chỉ trên bản sao để đo, gần với lúc đã kích hoạt hết); mật khẩu tài khoản TEST chép hash từ DB thử n1227.
- Không ZIP: 7 tuyến × 3 mốc cân, 0,5–2,5 s, Sales = Quản trị số lựa chọn (Sales cần mức lời: bản sao chưa đặt mức mặc định → 400 đúng lời nhắn).
- Có ZIP: 8–48 s → **F217**. Đo từng truy vấn (m26/zipprof.js): 3 truy vấn vùng xa × 278 dịch vụ ≈ 32 s / 35 s.
- Test F217 đỏ trên code cũ (36 lần tra), xanh trên code mới (3); priority-fixes + quote-currency 49/49. Lúc đầu test đếm cả bảng của test khác (DB dùng chung) → chỉ đếm theo đại lý của test.
- Đối chiếu trước/sau trên bản sao: 17 ca (ZIP vùng xa thật lấy từ dữ liệu + ZIP thường, 7 tuyến), phản hồi giống hệt 17/17 (bỏ trường giờ). Chrome (Sales TEST): UK + ZIP 2,2 s, 278 dòng, không lỗi; console chỉ gợi ý F191.
- Màn so sánh 595 dòng (tuyến Đa vùng, Chrome): API 1,9 s; vẽ bảng 2 long task ~320 ms, DOM 34.556 phần tử (style 105 ms, layout 76 ms) → D34 (để chủ dự án chọn cách hiện, NOTES N26). Không ZIP thì truy vấn đã theo bảng (11 bảng), không có vòng lặp theo dịch vụ.

### Vòng 25 (nạp lại 25 file trên code sau F216/F217)
- 09:13 khôi phục `data/n1227` từ snapshot rỗng; vòng nạp 14 (n27n): 18 Excel + F22 DONE, 6 ảnh/PDF AI_UNAVAILABLE; so n27m: diff [], 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi (dòng, bảng, phiếu nhận); F07 nạp lại: trùng; 25/25/40.549; 568.905 phụ phí / 1.016.977 dòng sheet; log BE 0 ERROR.

### Vòng 26 (nợ nhỏ: R112, F195)
- **F218** (R112): app Nest thật trong scratchpad (m26/r112.js) xác nhận bộ lọc nhận BadRequestException "Unexpected end of JSON input" và NotFoundException "Cannot GET …" (không có cause) → đổi đúng hai mẫu đó sang tiếng Việt. Test http-hardening 21/21.
- **F219** (F195): vitest 2 (1 đỏ trước); FE tsc 0; build `.next-m26`. Chrome (Ops TEST, dữ liệu thật): Enter mở "Xem 9 điểm nên xem", tiêu điểm ở lại nút, console sạch. Lần bấm cuối "Xem thêm" chỉ thử bằng vitest: màn hội thoại chỉ hiện các sheet đầu, không mở được sheet có > 20 điểm trên dữ liệu thật.

### Vòng 27 (luồng Sales sau So sánh + kiểm F218 trên BE thật)
- BE build từ 165a83a trên bản sao m26sales, tài khoản Sales TEST, mức lời TEST 20%. "Tạo phiếu" (simulate) có ZIP ở 3 vùng (USA, UK, AU), 5 phiếu TEST: 201 trong 128–146 ms, giá bán trùng giá ở So sánh, phiếu lưu được (chỉ trên bản sao).
- F218 trên BE thật qua proxy FE: JSON hỏng → 400 câu tiếng Việt; đường không có → 404 câu tiếng Việt; đường đúng 200; log BE 0 lỗi.

### Vòng 28 (vòng nạp cuối trên bản build cuối + R113)
- Vòng nạp n27o, BE build từ 165a83a (có F216–F219) trên DB thử khôi phục sạch: 18 Excel + F22 đọc xong, 6 ảnh/PDF "chưa có AI"; so với n27n khác 0, 40.549 giá, lệch 0, thiếu 0, 1.660 câu còn mở, 0 dòng mồ côi; F07 nạp lại bị chặn là trùng (cả cùng đại lý và đại lý khác); 25/25/40.549; 568.905 phụ phí / 1.016.977 dòng sheet; phụ phí và phiếu nhận mồ côi 0; log BE 0 ERROR.
- Rà trang link khách (đọc code): R113 NIT → sửa F220 (bb60d42), chỉ frontend; vòng nạp n27o không đổi vì backend không đổi.
- Cổng khách cùng loại lỗi: F221 (0bec70a). Tạo tài khoản khách TEST trên DB thử (chỉ ở máy) để kiểm trên Chrome. Các màn nội bộ cùng loại ghi R114, để sau.

## Trưa 26/12 (09:50–11:10) — chủ dự án: "làm tiếp đi, hoàn thiện cho tôi"
- Cùng nhánh overnight/2026-12-26, vẫn không gộp main. Chủ dự án bảo hoàn thiện nên em chọn luôn N25 (a) sao lưu nén và N26 (b) 100 dòng rẻ nhất + "Xem thêm" (đúng đề xuất trong NOTES), ghi lại ở NOTES.

### Vòng 29 (R114: dòng đang tải ở màn nội bộ)
- **F222** (f8cea8d): 12 dòng ở 11 file thành role=status; Báo giá nhanh bỏ aria-busy ở khung xương (status nằm trong aria-busy thì trình đọc màn hình bỏ qua). Vitest loading-status 12 ca, cả 12 đỏ trên code cũ; vitest 73/277.
- Chrome (Quản trị TEST, Slow 3G): thấy status ở 7 màn, console sạch. Một lần gọi lại /assistant bị huỷ (ERR_ABORTED) → R116, không phải lỗi.

### Vòng 30 (D34 / N26: bảng So sánh giá dài)
- **F223** (5343167): vẽ 100 lựa chọn rẻ nhất trước, "Xem thêm 100", "Xem tất cả (N)" / "Thu gọn", dòng status đếm số đang hiện. Vitest compare-limit (250 lựa chọn, đỏ trên code cũ) — lúc đầu 16 s vì tìm theo role trên 500+ nút, đổi sang querySelectorAll/textContent còn 2,8 s; vitest 74/278.
- Chrome (Sales TEST, bản sao m26sales, mọi tuyến): 1.351 lựa chọn; 100 dòng, DOM 7.931, long task 100/75 ms; Xem tất cả: DOM ~78.000, 485/453 ms, tiêu điểm ở "Thu gọn"; 501 px không tràn; giả lập điện thoại 360 px: 100 thẻ, nút 36 px; console sạch. Giả lập điện thoại (emulate) tải lại trang nên mất kết quả — do công cụ, không phải lỗi app; đổi cỡ cửa sổ thật thì giữ kết quả.

### Vòng 31 (N25: sao lưu nén)
- **F224** (515bee5): sao lưu tự động, trước cập nhật (db-snapshot), tay và live đều ra .db.gz, ghi qua file tạm rồi đổi tên; khôi phục nhận .db.gz và .db; .db cũ vẫn xoay vòng. Test db-backup sửa 3 lần trước khi xanh: (1) mtime Windows thô → đóng dấu bản sao lưu bằng mtime của DB, so >=; (2) file .db cũ trong test lấy giờ hiện tại → đặt mtime 31/12/2025; (3) DB thật 670 MB bị sao lưu lần 2 dù không đổi vì mtime lẻ dưới ms → so theo ms nguyên, thêm ca test (đỏ trước khi sửa). db-backup 6/6 ×3; BE `npm test` 259/12/139/138 + golden (betest-n25-full.txt, không commit).
- Bản sao DB thật 670 MB (data/n25bak, đã xoá): snapshot 21,9 s → 74 MB, RSS 82 MB; khởi động 10,6 s, giải nén giống từng byte, lần 2 bỏ qua; live 8,4 s; khôi phục 30,9 s, RSS 114 MB, số dòng bằng nhau. Docker (image k33-backend:n25test trên volume Linux, đã xoá cả hai): .gz 78 MB, bỏ qua khi không đổi, khôi phục 21,8 s, 25/40.549/568.905/1.016.977, integrity ok.
- 4d86c1e: scripts/demo.js giả backupDatabase vẫn là hàm thường → BE demo dừng ngay khi khởi động ("reading 'catch'"); đổi thành async. Bản thật không bị (dùng hàm thật).

### Vòng 32 (chủ dự án hỏi: lúc có key thì bấm nút nào để AI đọc file đã nạp?)
- Trả lời trong chat: Cài đặt AI → lưu key; ảnh/PDF: Trợ lý → mục "Chưa đọc được" → mở từng file → "Cho AI đọc lại"; Excel: Kiểm duyệt → "Đọc lại bằng AI". Chưa có nút đọc cả loạt → làm F225.
- **F225** (7b8e7f4): thẻ "Cho AI đọc cả N file" ở màn Trợ lý (chỉ khi AI bật + có key, chỉ ảnh/PDF chưa đọc). Vitest 6 (4 đỏ khi chưa gắn; bỏ điều kiện AI thì 2 ca ẩn nút đỏ).
- Cả bộ vitest đỏ 3 lần liền ở test đầu của rates-page (quá 5 s), cả khi bỏ file test mới; chạy riêng 1,2 s; cả bộ chậm gấp đôi lúc 10:09 (54 s / 29 s), CPU rảnh, RAM trống 16 GB → máy bận đọc file. **F226** (65044c2): 20 s như test bên cạnh. Vitest 75/284, build `.next-aiw` OK.
- Chrome (Quản trị TEST, n1227, chưa có key): 6 file chờ, thẻ không hiện. Giả lập trong trình duyệt "có key" + chặn lệnh đọc lại tại trình duyệt: lần đầu trang báo lỗi vì đoạn giả lập của em bắt nhầm cả /ai-config/import-models (biến danh sách thành object) — lỗi của đoạn giả lập, sửa xong trang chạy bình thường. Bàn phím: hộp xác nhận → 1/6, 2/6, 3/6 → dừng ở file giả lập "AI vẫn chưa đọc", "AI đã đọc 2/6 file", tiêu điểm sang dòng kết quả; không tràn; console sạch; không có POST reparse tới máy chủ. Thấy R115 (hộp xác nhận chung hiện chữ "Đồng ý" lúc đang đóng).

### Vòng 33 (chủ dự án hỏi: "đọc cả file excel nữa chứ?")
- Đọc code trước: Kiểm duyệt hiện dải "Đọc bằng quy tắc, chưa có AI đọc ghi chú" khi PENDING_REVIEW + RULE_ONLY_NO_AI + MISSING_KEY; máy chủ cho đọc lại PENDING_REVIEW, giữ câu đã trả lời / giá sửa tay / phụ phí đã duyệt nếu ra đúng số cũ (trả carriedEdits, skippedEdits) và trả aiUsed; CSV có thể cũng MISSING_KEY nhưng không bao giờ qua AI → loại.
- **F227** (622d7e0): nút đọc cả loạt thêm Excel (sau ảnh/PDF). Vitest 9 (7 đỏ trên bản F225). Cả bộ vitest chạy mặc định lúc máy bận: 8 test ở màn khác quá giờ (102 s cả bộ); chạy riêng 8 file đó qua 34/34; chạy cả bộ 4 luồng 75/287 qua. Build `.next-aiw` OK.
- Chrome (Ops TEST, n1227: 25 bảng = 6 ảnh + 19 Excel chờ): giả lập "có key" + chặn đọc lại tại trình duyệt; thứ tự 6 ảnh rồi Excel; báo chỗ sửa không giữ được; dừng đúng ở file giả lập AI không chạy; không có POST reparse tới máy chủ.

### Vòng 34 (chủ dự án: "sắp hết token rồi, sửa được phần nào sửa đi")
- **F228** (R115, dd6c22a): hộp xác nhận giữ chữ lúc đang đóng. vitest 75/287 (4 luồng), build OK; Chrome: 28 khung hình lúc đóng đều giữ đúng chữ, tiêu điểm về nút mở, console sạch. Không có test đỏ (jsdom không có hiệu ứng đóng).

### Vòng 35 (chủ dự án: "ví dụ như cái này nút đọc lại với AI đâu?" → "ok bắt đầu làm đi")
- **F229** (a6dc8e9): nút "Đọc lại bằng AI" trong màn hội thoại của bảng Excel đọc bằng quy tắc. Vitest 6 mới; vitest 76/293 (4 luồng); build OK; Chrome trên DB thử (không key → dòng hướng dẫn; giả lập có key → nút chạy đúng, không gọi máy chủ).

### Vòng 36 (CI Linux đỏ sau khi gộp main 6d613f4 / 8e01ce3)
- Chủ dự án gửi ảnh log CI: ingest-lock ✖ + "database disk image is malformed", job Backend bị huỷ. CI xanh trước đây chạy backend ~1 phút; lần này 17 phút chưa xong. Deploy chờ CI xanh nên VPS vẫn bản cũ.
- Nguyên nhân: node:sqlite và SQLite của Prisma cùng một tiến trình (khoá POSIX). Tái hiện trong Docker Linux: bản cũ 3 ✖ + malformed + treo 900 s. **F230**: chuyển sang tiến trình con; Linux 5/5; cả bộ backend trên Linux đạt (flow 224, guidance 11, upload 124, priority 137, golden).

### Vòng 37 (chủ dự án: "chắc chưa cần sao lưu nhiều đâu, giảm bớt đi")
- Số bản giữ: tự động 7 → 4, trước cập nhật 5 → 2, tay 5 → 2 (db-backup.ts, docker-compose.yml, k33.sh, TRIEN_KHAI_DOCKER.md). Lần sao lưu kế tiếp tự xoá bản cũ vượt số mới (cả bản .db cũ). tsc 0, nest build OK, db-backup 6/6.
- Tên miền đã bật HTTPS (chủ dự án chạy `k33.sh domain`): chứng chỉ Let's Encrypt, http chuyển 308 sang https, HSTS + CSP + X-Frame-Options có, readiness 200. Gộp main lần này để thử CI/CD.

## Đêm 26→27/12/2026 (nhánh overnight/2026-12-27 từ main 6a69de2)
- 00:25 Bắt đầu. Đã gắn 33 ảnh vào tài liệu hướng dẫn (Claude Doc, ngoài repo). Tạo nhánh, chép REPORT_0700 cũ sang REPORT_prev_1226.md. Ghi RUNBOOK (cơ chế deploy, hoàn tác, môi trường).
- 00:28 Chủ dự án nhắn "chạy dữ liệu thật": hiểu là đi luồng bằng file NCC thật trong tn/ trên DB thử `data/r1227` (không đụng DB thật, không production). Báo cáo chỉ ghi số đếm.
- 00:30 Build BE + FE (.next-r27) xanh. BE 3014 (r1227, dữ liệu thật), FE 3015, BE 3016 (probe27, dữ liệu mẫu TEST để thử quyền).
- 00:40 Thử quyền tự động (r27/authz.js, 121 phép): Sales A/B không thấy/sửa phiếu, link, khách, yêu cầu của nhau (404); Sales không đổi được người phụ trách; khách Sales tạo luôn thuộc chính Sales đó; Sales không giá vốn bị chặn 10 đường có giá vốn (403); Sales có/không giá vốn bị chặn 25 đường Quản trị/Ops (403); khách B không xem/đóng được phiếu/yêu cầu của khách A; quét phản hồi Sales không giá vốn: không có tên đại lý/tên file/giá vốn. 1 cảnh báo "batch_id" ở thông báo = dương tính giả (giá trị null).
- 01:15 F232 cách (b) xong, commit 90a842d: Tìm nhanh trả `scheduled_tables` + khung nhắc; lỗi Tính giá nêu ngày hiệu lực bảng chờ. Test BE scheduled-activation 12/12, FE scheduled-table-note 2/2, tsc BE/FE sạch. UI (dữ liệu mẫu, admin, 05/01/2027): khung hiện "Bảng của Đại lý mẫu Alpha hiệu lực từ 01/01/2027"; lỗi đúng câu mới. Build lại FE .next-r27; BE mẫu 3014 (b2pmv7ghy), FE 3015 (bnagaz1tf).
- 01:25 F235 (chữ màn Mức lời, commit cb50c72) + N28. Rà luồng Quản trị: Người dùng (khóa/đổi vai → đăng xuất ngay, chặn hạ Quản trị cuối, tắt xem giá vốn có hiệu lực ngay ở máy chủ với câu 403 rõ), Mức lời OK.
- 01:55 F236 (Nhật ký chữ thường dùng, 891a799). F237: lỗi Tính giá lộ mã dịch vụ (chứa mã đại lý) cho Sales không xem giá vốn → che; lần đầu trả chuỗi trần (bộ lọc lỗi chung gửi nguyên getResponse) → sửa thành { statusCode, message }, thêm test. BE mẫu 3014 nay là ba0i3pcoy.
- 02:10 F238: danh sách mức lời theo phạm vi khách của Sales. FE vitest đủ bộ 78 file / 301 test pass (sau F236).
- 02:20 UI kiểm (bản build mới .next-r27, FE bpya7wcl0): Nhật ký chữ thường dùng (F236), Mức lời câu mới (F235), Khách hàng 'probe.sa (TEST) (đã khóa, nên giao lại)' sau khi khóa tạm probe.sa rồi mở lại (F234); console sạch.
- 01:25 ĐÍNH CHÍNH GIỜ: các dòng trên ghi 01:15 / 01:25 / 01:55 / 02:10 / 02:20 là giờ em ước, không đọc đồng hồ; thực tế cả loạt F232→F238 + kiểm UI nằm trong 01:02–01:24. Từ đây giờ ghi theo `date`. BE npm test đủ bộ (sau F238): 263 + 12 + 139 + 138 = 552 pass, 0 lỗi, golden benchmark đạt (overnight/betest-r27b.txt, không commit: có tên workbook thật).
- 01:28 F239: tên hãng ở mỗi dòng So sánh giá (Sales 360px). F233 phần còn lại vẫn hoãn: gần hết cột (kể cả chữ nặng rawText/footnote/violations) vào CandidateItemModel → bỏ cột là đổi kết quả.
- 01:32 F240: hạn phiếu dừng ở 31/12/2026 khi giá Gồm VAT 8% (N29). Đi giao diện Sales 360px: So sánh / Lịch sử / Yêu cầu / Khách hàng không tràn ngang (Lịch sử là bảng cuộn ngang; phiếu Tạm khóa cao vì lý do dài, ghi nhận NIT), Tạo phiếu mở đúng trên điện thoại.
- 01:35 F241: thông báo trước khi bảng VAT 8% bị khóa (Quản trị/Ops). Đã xem chuông trên dữ liệu mẫu.

- 01:51 — F242 (nút Cập nhật tỷ giá chỉ cho Quản trị/Ops; probe.sc PUT fx 403 xác nhận) commit c89adcc. Bản nháp tài liệu docs/huong-dan (scratch): README, luong-tong-quan, phan-quyen, quan-tri 01–09, sale 01–07, phu-luc (171 câu lỗi trích code). Ảnh/kiểm trình duyệt F242 gộp vào lần build lại sau đóng băng code.
- 01:58 — Sửa giờ: mục STATE ghi "02:10" là ước lượng sai, giờ thật lúc ghi là 01:5x (đã đổi thành 01:58). Cổng thử trên checkout sạch 075373d: BE tsc/test(0 fail, 26 skip cần tn/ như CI)/build, FE tsc/304 test/build đều xanh (01:53–01:56). F243 commit 8a58f13.
- 02:02 — Chụp lại ảnh 02 (chuông VAT 8%), 30, 33, 36, 42, 45 trên dữ liệu mẫu guide27 (bản sao guide-mau-snap), FE build .next-g27 có F242/F243. Kiểm F242 trên trình duyệt đạt. R123 ghi NIT Nhật ký hiện UUID. ĐÓNG BĂNG CODE từ giờ: chỉ sửa nếu lỗi nghiêm trọng; phát hiện mới ghi FINDINGS/NOTES.
- 02:15 — Tài liệu (nháp scratch): sửa đủ 14 điểm đọc độc lập. Phụ lục C tách C1 (29 câu hay gặp + cách xử lý, đối chiếu từng câu với mã nguồn) và C2 (đủ 171 câu, thu gọn theo nhóm). Chụp mới ảnh 46 (Khách hàng, vai Sale), ảnh 36 (che mã link), ảnh 51 (link mới trên phiếu 27/12, hạn 31/12/2026), đều dữ liệu mẫu. Kiểm link/ảnh trong tài liệu: 0 link gãy, 0 ảnh thừa. Độ phủ chuỗi giao diện 785/1.537.
- 02:19 — F244 (gợi ý Đa vùng ở Tính giá nhanh chỉ tới màn người dùng có) commit 69d5918. Mở lại đóng băng code cho lỗi nhỏ đã xác nhận, vì cổng chạy lại trên SHA cuối lúc 05:00. FE tsc sạch, test mới + F242 4/4. Build .next-g27b, FE 3017; kiểm admin + sale (bật tạm giá vốn, đã tắt lại, kiểm can_see_cost=false). Chụp lại ảnh 31 bằng vai Sale có giá vốn.
- 02:26 — Cổng thử trên checkout sạch 7f8d065 (02:22–02:25): BE ci/tsc/test (239/12/139/138, 0 lỗi, 26 bỏ qua cần tn/ như CI)/build, FE ci/tsc/82 file 307 test/build đều xanh. Quét bí mật + tên thật (danh sách lấy từ DB thử, script scratch scan27, có đối chứng dương 2/2): diff 6a69de2..HEAD 0 khớp; bản nháp tài liệu 0 khớp; file cũ đã có trên main có khớp (log test overnight/evidence/iter-4…6, code nhận diện đại lý) → N34, repo đang công khai. R124, N31–N33 ghi xong. BE 3014 đã dừng; đang chạy BE test đủ bộ trong worktree.
- 02:33 — BE test đủ bộ trong worktree (có tn/, code = 69d5918): 265/12/139/138 = 554 đạt, 0 lỗi, 0 bỏ qua, golden đạt (overnight/betest-r27c.txt, không commit). Đi lại luồng chính trên bản build cuối (FE 3017 .next-g27b, BE 3014 dữ liệu mẫu sạch w27 chép từ guide-mau-snap): Sale đăng nhập → So sánh giá Japan 5 kg cho Công ty Mẫu Minh An → Tạo phiếu (hạn 31/12/2026) → Tạo link → mở link không đăng nhập (đúng mã phiếu, không có tên đại lý/giá mua) → Yêu cầu báo giá → Khách hàng: thêm "Công ty TEST kiểm luồng". Quản trị: mở đủ 15 màn, không có cảnh báo lỗi; khóa rồi mở khóa khách TEST (ẩn khỏi danh sách, hiện lại khi tích "Hiện cả khách đã khóa"). Network sau khi đăng nhập: mọi request 2xx; console sạch. 500/401 chỉ trong lúc em tắt BE (02:21–02:30, proxy trả 500 khi BE tắt; 401 vì phiên cũ không có trong DB mới). Sale đọc ai-config: maskedKey null (đã che theo vai từ trước).

## 27/12 04:58–05:07 — Việc 2: cổng, push, Docker đỏ, hoàn tác
- 04:58 dừng BE 3014 + FE 3017. Code không đổi từ 7f8d065 (chỉ overnight/). origin/main vẫn 6a69de2 (fast-forward được). Quét lại diff: 0. Schema không đổi. Điền DEPLOY_CHECKLIST 7/7 Đạt (e4133db).
- 04:59:08 push `HEAD:main` 6a69de2..e4133db. 05:01: CI xanh; Docker đỏ ở bước "Chạy" (17 s, 22:00:14→22:00:31 UTC); Deploy bỏ qua (chỉ chạy khi Docker xanh). Production không đổi.
- 05:03:04 push commit hoàn tác b96e3d6 (`git commit-tree 6a69de2^{tree} -p e4133db`: cùng kết quả với `git revert 6a69de2..e4133db`, gộp một commit). 05:05 Docker xanh, 05:06 CI xanh, Deploy xanh.
- 05:06:30 curl chỉ đọc production: `/` 200, `/api/v1/health/readiness` 200 READY, `/api/v1/intake/batches` 401.
- Tìm nguyên nhân: log job cần đăng nhập (API trả 403); máy không có Docker. Chạy lại trên checkout sạch 7f8d065 (scratch clean27): `db-snapshot` + `prisma db push` trên data trống OK; `node dist/main.js` NODE_ENV=production cổng 3021 → readiness 200, chạy 45 s không lỗi; FE `next start` bản build sạch → `/` 200, chạy 30 s không lỗi (Docker hỏng ở giây 17, đúng lúc backend vừa báo khỏe lần đầu và frontend bắt đầu chạy). Các lượt Docker đỏ trước (26/12) là PR nâng node của dependabot, khác loại. Đêm nay không đổi Dockerfile/compose/next.config/package*.json/prisma. Chưa kết luận → NOTES N35.
- 04:59 chép tài liệu vào docs/huong-dan (58 file, 35 ảnh) + overnight/DOCS_COVERAGE.md; quét 0; commit cục bộ 9f4317a, không push.

## 27/12 ngày — nhánh fix/2026-12-27-day (rà soát tới 15:00, chưa push)
- Sáng (trước 10:00): F245–F263, chụp lại ảnh hướng dẫn 02 (xem FINDINGS).
- 10:01–10:07 F264 (phần trăm kiểu Việt), F265 (bỏ mã bảng ở dòng "So với bản cũ" và ô Tính thử). Trình duyệt: ma trận "0,5 kg", "So với bản 1" + tooltip mã, Tính thử hiện tên file + bản; console sạch.
- 10:10–10:33 code-review (lần 1 chạy nhầm repo chính; lần 2 đúng nhánh) → F266 (nhãn Sales cũ khi danh sách tài khoản chưa tải), F267 (lời nhắc bảng chờ hiệu lực theo dịch vụ/tuyến), F268 (bảng thay phải cùng dịch vụ), F269 (làm mới danh sách hết hạn sau áp dụng), F270 (chỉ ẩn thẻ máy đã biết), F271 (sửa được tầng mức lời có sẵn). Mỗi test mới đều đỏ trên code cũ.
- 10:36 code-review lần 3 (F268–F271): chỉ nêu lại đánh đổi N36 → sửa chú thích + N36 cho đúng, không đổi luồng tự áp dụng.
- 10:40–10:45 F272 (nút "Mở bản v2 đang sửa" thay vì tạo bản trùng). Chụp lại ảnh 20, 23 (Ops, dữ liệu mẫu, 1600×960). Hướng dẫn 02/04/10 cập nhật.
- 10:46 FE vitest 91/338. 10:47 cổng khách (tài khoản mẫu minhan): cân 0,05 / 2000 kiện báo lỗi, nút Gửi khóa; 0,5 / 1000 mở; phiếu của khách không lộ chữ nội bộ. Không gửi yêu cầu.
- 10:50–11:00 F273 (ô chọn bảng: đại lý · bản · trạng thái · tên file). Ảnh 20 chụp lại.
- 10:55–11:04 F274 (code-review F272): máy chủ từ chối (409) bản sửa thứ hai khi bảng đã có bản sửa chờ duyệt, kiểm trước khi chép + trong giao dịch cuối; nút chỉ mở bản sửa Chờ duyệt của chính bảng. ingest-lock: test thứ hai trước đó nạp trùng nội dung nên nhân bản một bảng hai lần, nay mỗi test một file. Test mới đỏ trên code cũ.
- 11:05 trình duyệt (build .next-d28l, BE mẫu w28b): gọi thẳng tạo bản trên bản 1 → 409 đúng câu, không thêm bảng; bấm "Mở bản v2 đang sửa" → chuyển bản 2 + lời báo, không có POST. (404 trong network là em gõ sai đường dẫn lúc thử.)
- 11:08 code-review F272–F274 → F275: mã đại lý có chữ REV cắt sai gốc, nhân bản chính bản sửa chờ duyệt, 409 không tải lại danh sách. Điểm còn lại (bản sửa đã duyệt/hẹn ngày) ghi N39. Phụ lục hướng dẫn thêm 2 câu báo mới.
- 11:18 FE vitest đủ bộ 91/341. BE đủ bộ đang chạy (máy chủ mẫu đã dừng).
- 11:25 BE đủ bộ `npm test` 270/12/142/138 + golden (máy chủ mẫu đã dừng trước khi chạy). Quét bí mật/tên thật diff 26a4079: 0; schema, gói, Docker, CI không đổi.
- 11:30 đi nhanh mọi tab Quản trị (15) và Sales (4) trên build .next-d28m: không lỗi console, mọi yêu cầu 200, không lộ mã máy/giá vốn.
- 11:35 code-review cả ngày (26a4079..HEAD) → F276 (bản sửa đang đọc lại); review ngắn F276 → F277 (bản kẹt INGESTING không từ chối được thì không chặn, N40).
- 11:47 trình duyệt F267: ngày gửi 05/01/2027 cho Alpha DHL → câu "Bảng mới của đại lý này đã duyệt, hiệu lực từ 01/01/2027…" đúng. Phát hiện F278 (kết quả cũ nằm cạnh lỗi) → sửa.
- 11:53 So sánh giá: F279 (đổi thông số sau khi so sánh không có gì báo giá cũ) → sửa; trình duyệt Sales mẫu đúng. Lịch sử báo giá: Sales không thấy mã dịch vụ (máy chủ lọc), bản in sạch.
- 11:55 FE vitest đủ bộ 93/343. Code-review F278–F279: không có phát hiện quan trọng.
- 11:57 trọn luồng yêu cầu báo giá (dữ liệu mẫu, ghi TEST): khách gửi → Sales mở từ yêu cầu (ô điền sẵn đúng, không báo thừa) → tạo phiếu → khách xem phiếu sạch. F280 (cổng khách không hiện số kiện), F281 (kích thước 30.5 → 30,5).
- 12:01 Mức lời: F282 (lưu đè mà để trống ghi chú thì mất ghi chú cũ) → máy chủ giữ ghi chú. Đã trả mức lời mẫu về 20%.
- 12:03 chạy bản mới (dist sau F282) trên bản sao dữ liệu thật ở máy (data/r1227, cổng 3024, chỉ máy em): 16 API đọc của Quản trị, 7 API chi tiết × 25 bảng (175 lệnh), tính thử 19 bảng có dòng giá, 8 API của Sales: không có lỗi 500, không lệnh nào quá 2 giây; Sales bị chặn đúng chỗ (403). Không in nội dung dữ liệu; đã dừng máy chủ, xoá file phiên tạm.
- 12:08 trình duyệt Ops (dữ liệu mẫu): bản 2 của Beta → Chốt duyệt → Áp dụng: bản 1 tự sang "Đã thay thế", danh sách bảng và chuông thông báo tải lại sau khi áp dụng (F269), không lỗi console, mọi yêu cầu 2xx.
- 12:10 code-review F280–F282 → F283 (sau F282 không còn cách xoá ghi chú mức lời) → nút "Xóa ghi chú" trên dòng. Trình duyệt (build .next-d28o, BE mẫu khởi động lại với code sau F282): xoá được, để trống thì giữ ghi chú, đã trả ghi chú mẫu; cổng khách "4,2 kg · 1 kiện", Sales thấy "30,5×20×10 cm" (yêu cầu TEST YC261227-65FF25 trên dữ liệu mẫu).
- 12:16 F284 (xoá ghi nhớ đại lý một lần bấm, có từ 10/12) và F285 (xoá tầng mức lời một lần bấm) → hỏi lại bằng hộp xác nhận của app. Trình duyệt (build .next-d28p): hai hộp hiện đúng câu, Hủy/Esc không gửi lệnh xoá, tiêu điểm trở về nút; console sạch, mọi yêu cầu 200.
- 12:22 cổng khách trên điện thoại 360px: không tràn ngang; F286 (nút In ép phần đầu phiếu) → sửa, 768px như cũ.
- 12:25–12:30 trọn luồng Ops với file mẫu đại lý mới "Gamma" (ghi TEST, dữ liệu giả): không nhận ra đại lý → chọn "Nhà cung cấp mới" → nạp lại → 54 giá, 3 câu (PPXD 22,5%, VAT đã gồm, làm tròn 1 kg) → duyệt → "Chờ hiệu lực" 01/01/2027; Tính thử Nhật 3 kg = 690.000 → 845.250 → 1.014.300 đ, khớp tính tay. Phát hiện F287 (khung nạp không nói phải chọn lại file), F288 ("PPXD 22.5%"), rà tiếp ra F289 ("Skill … tự điền: EXCL (22.5%)").
- 12:35 code-review F283–F289 → F290 (nút Xóa ghi chú gửi lại % cũ, có thể ghi đè/tạo lại tầng) → thêm DELETE /pricing-policies/:id/note; review ngắn F290 → một lệnh ghi có điều kiện.
- 12:45 trình duyệt (build .next-d28r, BE mẫu khởi động lại): Xóa ghi chú → DELETE …/note 200, % giữ 20, nhật ký "Xóa ghi chú mức lời", đã trả ghi chú mẫu; Tính thử Gamma ghi "PPXD 22,5%" số tiền như cũ; khung nạp CSV không rõ đại lý hiện câu "Chọn xong thì chọn lại file này…", dòng lỗi cũ của Gamma đã ẩn. Console sạch.
- 12:50–13:17 gate sạch 3ee94c1 đạt (BE ci/tsc/test 0 lỗi/build, FE ci/tsc/test 350/350/build); full BE trong worktree có tn/ + golden 566/566, 0 bỏ qua; trình duyệt 4 vai (Quản trị 15 màn, Ops 10, Sales 4 — chưa được xem giá vốn, Khách) console sạch, API 2xx. Code-review cả nhánh so với production → F291 (lịch sử sửa đọc sai giá trị trả lời PPXD/VAT) và F292 (giờ ISO thô) → sửa, test đỏ trên code cũ, trình duyệt (build .next-d28t) modal đọc đúng.
- 13:20–13:41 gate sạch a433bad đạt (FE 352/352). Trình duyệt luồng liên vai trên dữ liệu mẫu: yêu cầu YC…65FF25 → Sales So sánh giá (4,2 kg + 30,5×20×10 → tính 4,5 kg) → Tạo phiếu QT-…7512A6 → cổng khách thấy "Đã có báo giá", phiếu không lộ giá vốn/mức lời, không tràn ngang. Code-review đường tính tiền (kể cả lỗi cũ) 6 điểm → sửa F293 (tin nhắn ghi "Chưa VAT" cho giá đã gồm VAT), F294 (Basic All-in phí USD coi là VND), F295 (DIM làm tròn xuống thiếu một nấc), F296 (định tuyến ZIP dùng dòng ERROR); mỗi test đỏ trên code cũ. Hai điểm còn lại ghi N43 (mức lời bảng đa vùng — cần quyết) và N44 (batch_id bảng hết hạn qua API, giao diện không bấm ra). Full BE worktree có tn/ + golden 570/570, 0 bỏ qua.
- 13:47–14:07 review ngắn F293–F296 → cột lỗi đứng trước cột tốt bị chặn nhầm → chọn cột đích trong dòng dùng được; cổng sạch cc87688 đạt, BE đủ bộ + golden 570/570; API mẫu: DIM 2,002 kg → tính 2,5 kg, tin nhắn VAT theo vat_note, Sales không có trường giá vốn. Code-review phần khách/Sales thấy → F297 (link/cổng/phiếu in ghi "chưa gồm VAT" sai) sửa; F298 (đơn vị /lô ở Tính giá nhanh) và N45 (tên đại lý có dấu trong tên phụ phí) để sau.
- 14:20–14:43 review lịch hẹn (F299–F303) + phân quyền (N47) → ghi N46/N47; 14:43 chủ dự án: "làm tới 5h chiều" → push dời 17:00.
- 14:45–15:03 sửa F298 (260c9f8), N47(3)=F305 (a65f53b), N44=F304 (64bc015), F301 (d0e323b); mỗi bản có test fail trên code cũ. Thử F299 (fcb3f9b), F303 (8e2915b).
- 15:05 code-review b0f63da..HEAD: 5 điểm, đều ở F299/F303 (F299 có thể kéo dài hạn bảng cũ quá ngày đại lý ghi; F303 chưa tách được CSV không cột dịch vụ và làm tải lại cùng file không thay bảng cũ) → hoàn tác cả hai (16dc9b2, 252c0de). BE upload-safety 146, scheduled-activation 14, quote-requests 5, notifications 5: 0 lỗi.
- 15:12 cổng sạch 6b06314 chạy nền (clean33); FE build .next-d28v ok; dừng BE/FE mẫu cũ; BE đủ bộ có tn/ chạy nền.
- 15:12–15:25 cổng sạch 6b06314 đạt; BE đủ bộ 574/574 + golden; trình duyệt (.next-d28v): áp dụng lại bảng chờ hiệu lực gửi expected_status SCHEDULED → 201; API expected_status APPROVED với bảng đã hẹn → 409, ngày giữ nguyên; luồng yêu cầu khách → Sales → "Đã có báo giá" → khách mở phiếu sạch; 3 vai console/API sạch. Quét diff 26a4079..HEAD: 0 secret/IP, không tên thật.
- 15:30 code-review cả diff so với production → F306 → 8a991a5 (test fail trên code cũ). 15:41–15:47 cổng sạch dc26a81 đạt (FE 354/354); BE đủ bộ 574/574 + golden; chuông Ops/Sales đúng trên mẫu. DEPLOY_CHECKLIST 7/7.

## 27/12 chiều tối — sau khi đẩy main
- 16:18 đẩy main e27969f; 17:31 đẩy main 6d1463c (nút tràn khung thanh áp dụng). CI, Docker, Deploy xanh 17:34; production: trang chủ 200, sẵn sàng 200, chưa đăng nhập 401, có lớp min-w-0 mới.
- 17:35–18:10 chạy lại toàn bộ 19 file Excel trong tn/ trên DB trắng (máy em, AI tắt): 19/19 đạt, 40.549 giá = mốc, 0 lệch ô gốc. So bản cũ 26a4079 với code mới trên bản sao mọi bảng đang dùng: 73 ca, 3 ca khác đều do F295 (làm tròn DIM lên 0,01 kg). Đo so sánh giá: p50 2,5 s, p95 2,9 s → D43/N48. 0 lỗi tính giá bán, 0 giá giảm khi cân tăng.
- Đi luồng Ops/Sales trên trình duyệt (bản sao, ghi TEST): F307 (ngày câu trả lời kiểu Việt), F308 (nút khung lỗi AI tràn ở 360 px), F309 (chữ "hệ thống tự ghi"). Ghi D41, D42, N49.
- 18:15 F310: câu tỷ giá giữ danh sách loại tiền cũ sau khi một loại có tỷ giá chung → "Giữ nguyên ngoại tệ" bị từ chối, bảng kẹt duyệt. Sửa (5f80279), test fail trên code cũ; bảng kẹt trên bản sao duyệt + áp dụng được.
- 18:22 thử nạp file cũ sau file mới cùng đại lý, cùng dịch vụ, cả hai "từ hôm nay": file cũ thay file mới (có cảnh báo giá đổi phải xác nhận) → D44/N50 (cần chủ quyết).
- 18:28 code-review 6d1463c..HEAD → F311 (ô tỷ giá đã ẩn vẫn gửi số đã gõ) d97e4a6, F312 (ô đang xem không theo danh sách ô mới) 11c54c3; mỗi bản có test fail trên code cũ.
- 18:35 trình duyệt (.next-t28c → BE bản sao): câu tỷ giá chỉ hiện EUR, AUD (không còn USD); gõ EUR + AUD, "người khác" đặt EUR chung, câu tải lại → chỉ còn ô AUD, bấm lưu gửi {"rates":{"AUD":16500}}, EUR chung giữ nguyên; nút "Xem ô" chọn G10 → lưới tải G10 200; console sạch.
- 18:40–18:55 Sales trên bản sao: F313 (cột vùng ghi mã nước bị đưa cho nước khác / thiếu cho nước có tên) e8596e0, F314 (tên nước tiếng Việt không tra được bảng vùng) 2332ffd; mỗi bản có test fail trên code cũ; test báo giá liên quan (11 bộ) xanh. 73 ca trên bản sao mọi bảng đang dùng: chỉ thêm/bớt đúng các cột có mã nước, 0 giá đổi.
- 18:57–19:05 code-review F313/F314: 6 điểm → F315 (đọc nhãn cột chặt hơn) 4f1d02e, F316 (tìm nhanh với tên tiếng Việt) e5a9ebb; 1 điểm (China/Korea khớp rộng, giống tên tiếng Anh) ghi N51, không đổi. upload-safety 151/151, 8 bộ test báo giá xanh.
- 19:08–19:15 bản sao: tên Việt = tên Anh ở So sánh giá (14 cặp) và Tìm nhanh (Ops; Sales bị chặn 403 đúng quyền); "Hồng Kông" ở Tìm nhanh chưa nhận ra nước (có từ trước, ghi N51). Code-review F315/F316: 3 điểm nhãn giả định → F317; upload-safety 152/152.
- 19:14–19:18 cổng sạch c263240 đạt (BE 0 lỗi, FE 357/357); quét diff 6d1463c..HEAD: 0 bí mật/IP/tên đại lý/tên file thật. Code-review cả phần: 7 điểm → F318–F321 (mỗi bản test fail trên code trước đó); 1 điểm (máy chủ nhận mọi loại tiền) ghi N52. upload-safety 156/156.
- 19:27–19:40 cổng sạch 1789e4a đạt. Review F318–F321: 5 điểm đều do luật đoán nhãn → F322 thay bằng luật bảo thủ (không chắc thì như production); điểm F319 (bảng EU ghi cột "England" ở tìm nhanh) như trước F316, không đổi. 73 ca bản sao sau F322: chỉ thêm/bớt đúng cột, Hàn Quốc bỏ cột Zone 10 của Triều Tiên, 0 giá đổi.
- 19:43–20:05 cổng sạch d8bfcca đạt. Review F322 (tiêu chí "tệ hơn production"): 5 điểm → F323 373e96e (chỉ tin đoạn nhãn chỉ có mã viết hoa; sheet ghi tên nước quyết như production). Review F323: 3 điểm (nhãn bị cắt rồi gắn nơi gửi, tiêu đề nhiều dòng) → F324 668978e. Mỗi bản test fail trên code trước; upload-safety 157/157; 8 bộ test báo giá xanh; 73 ca bản sao sau F323 và F324 giống hệt F322.
- 20:04–20:14 cổng sạch 668978e đạt; trình duyệt 4 vai (build .next-d28y, BE mẫu w28b) sạch; bộ BE đủ có tn/ 585/585; quét diff 6d1463c..668978e 0; DEPLOY_CHECKLIST tối 27/12 đủ 7/7. Sửa lời tài liệu sale/02 (tên nước tiếng Việt, cột ghi mã nước), quan-tri/02 (câu tỷ giá, "hệ thống tự ghi", ngày kiểu Việt).
- 20:13 push 501b538 lên main (origin/main trước đó 6d1463c, fast-forward). CI xanh; Docker đỏ ở bước "Chạy" sau 16 giây → Deploy bỏ qua; production vẫn 6d1463c (20:16 kiểm chỉ đọc: 200/200/401). 20:16–20:19 chạy lại đúng các bước Docker trên máy em với 501b538: đạt hết (Healthy, 200/200/401), đã dọn và tắt Docker Desktop. Không đẩy lại, không hoàn tác → NOTES N53.
- 20:20–20:50 tài liệu: thay ảnh 30 (gõ "Nhật Bản"), 42 (Xóa ghi chú), thêm câu hỏi thường gặp về tên nước tiếng Việt và cột ghi mã nước. Bản sao tn: F325 (Tìm nhanh không AI nhận Hồng Kông, Ma Cao, Ấn Độ, Indonesia, Philippines) b5cd26a, F326 (So sánh giá nhận Nga, Thổ Nhĩ Kỳ, Mã Lai, Miến Điện, Tân Tây Lan) 1a25871; code-review → F327 a36a416. Các commit này chỉ ở nhánh, chưa đẩy (production chờ chạy lại Docker, N53).
- 20:45–20:49 cổng sạch 6b3c4fc (gồm F325–F327) đạt: BE ci/tsc/test 0 lỗi/build, FE ci/tsc/357 test/build. Quét diff 501b538..6b3c4fc: 0. Bản HTML của 2 tài liệu: không có link hỏng (Ops 56 link, 26 ảnh; Sale 41 link, 12 ảnh), không bảng nào tràn khổ.
- 22:17 chủ dự án đồng ý đẩy bản cuối nhánh. 22:20 đọc lại diff code 501b538..HEAD, DEPLOY_CHECKLIST lần 3 đủ 7/7 → push.
- 22:17 push 7c08f4b lên main (nối tiếp 501b538). CI, Docker, Deploy xanh (22:21). Kiểm chỉ đọc: home 200, readiness 200, API không đăng nhập 401; JS đang phục vụ khớp code mới (chuỗi "hệ thống tự ghi" 2 chỗ, lớp nút AI cũ không còn). N53 xong. 22:23 dựng lại 2 PDF, bỏ dòng "chỉ có sau khi triển khai" trên bìa.
- 22:27–22:40 chủ dự án: "bổ sung toàn bộ tài liệu pdf". Rà từng màn so với tài liệu, bổ sung quan-tri/02 (Nạp bảng giá mới, Tiến độ đọc file, Ghi nhớ theo đại lý viết lại), quan-tri/10, sale/02, sale/05, phụ lục B; ảnh 19 và 24 mới, 21 chụp lại (dữ liệu mẫu w28d). Phát hiện ghi nhớ đại lý luôn Nháp sau khi duyệt → N54. Dựng lại 2 PDF, 0 link hỏng.
