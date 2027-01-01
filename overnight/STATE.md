# STATE

## MỚI NHẤT — 02/01/2027 00:00–01:10: nút "Đổi VAT cả sheet", ĐÃ LÊN TRANG THẬT 0c27972 (= 331650f + ghi chép) (chủ dự án: "cải thiện đi", "còn gì cần fix thì fix nốt đi", "oke đẩy lên đi", "bạn tự làm luôn đi nhé")
- 8e4caaa: đổi % VAT hàng loạt mà vẫn "Chưa gồm VAT" (VD 8% → 10%) không ghi lịch sử, nên không thấy ai sửa và "Đọc lại file" trả cả sheet về mức trong file. Giờ ghi lịch sử % VAT như khi sửa từng dòng; đọc lại giữ mức mới. Test hỏng trên code cũ.
- e86a526: ô % và nút "Đổi VAT cả sheet" trong "Tìm & công cụ" của bước "2. Xem giá", cạnh nút đánh dấu cả sheet đã gồm PPXD. Hỏi lại kèm số dòng, đổi mọi dòng của sheet sang "Chưa gồm VAT" với mức đã gõ; ô trống hay gõ sai thì báo, không đổi; ẩn khi bảng đã khóa. 3 test vitest (2 hỏng trên code cũ).
- 331650f: thông báo chuông "VAT 8% đã hết hạn" và docs/huong-dan/luong-tong-quan.md chỉ tới nút mới.
- Kiểm: BE `npm test` 287+12+165+176 + golden đạt; FE typecheck, build, vitest 399/399. Trình duyệt (DB giả data/n1231, vai Ops): tạo bản sửa bảng Beta v2 (76 dòng, 2 trang, VAT 8%) → đổi cả sheet 10% → 76 dòng "Chưa gồm VAT 10%", 76 dòng lịch sử 8 → 10; "Đọc lại file" giữ 76 chỗ sửa, không bỏ chỗ nào; ô trống báo lỗi; bảng đang áp dụng không có nút; màn 1024px không tràn; console sạch, request không lỗi. Cổng sạch 331650f: BE ci/tsc/build đạt; BE test lần 1 hỏng 1 test đo thời gian (cpu-worker: luồng chính chặn 107 ms > 100 ms lúc máy tải), chạy lại test đó 3 lần và cả bộ đều đạt; FE ci/tsc/test 399/399/build đạt. Quét diff main..nhánh 0; không đổi prisma/CI/package/Docker.
- Đưa lên: 00:39 push thường main e48f9f6 → 331650f (fast-forward). CI xanh; Docker hỏng ở bước "Chạy" (docker compose up --wait, 15 s) nên Deploy bỏ qua, trang thật vẫn e48f9f6 (readiness 200). Không xem được log (cần đăng nhập GitHub). Cùng bước từng hỏng một lần ngày 27/12 (501b538) rồi lượt sau xanh mà không đổi gì ở Docker, nên coi là chập chờn. Đẩy thêm commit tài liệu này lên main để CI, Docker, Deploy chạy lại; VPS so commit đang chạy (e48f9f6) với commit mới nên vẫn build lại app.
- 01:00 push main 331650f → 0c27972: CI, Docker, Deploy xanh (Deploy xong 01:05). Trang thật: readiness 200, trang chủ 200, API chưa đăng nhập 401, JS công khai có chữ mới ("Đổi VAT cả sheet", "Mức VAT (%) cho cả sheet", "Gõ mức VAT (%) cho cả sheet"). Không đăng nhập trang thật nên phần backend (lịch sử % VAT, chữ thông báo) chưa kiểm trên đó; cùng lượt deploy đã build lại cả backend lẫn frontend.
- Hoàn tác nếu cần: `git revert --no-edit e48f9f6..331650f` rồi push main.
- Tin nhắn gửi K33 (gộp tin trả lời, tin cập nhật và nút mới) ở feedback-private (ngoài repo); gửi sau khi trang thật lên bản mới.

## Trước đó — 01/01/2027 tối 22:12–22:58: rà bản đang chạy trên trang thật, ĐÃ LÊN TRANG THẬT e48f9f6 (chủ dự án: "ok bắt đầu làm đi", rồi "làm tới 1h sáng thôi"; nhánh overnight/2027-01-02 tách từ 44c42f7 = main a36778a + 2 commit tài liệu, CHỈ đẩy nhánh)
- Trước đó production chạy a36778a. Rà toàn bộ 4ab8ca3..a36778a (code-review high): 6 phát hiện. Đúng và đã sửa 5, mỗi cái một commit, có test hỏng trên code cũ:
  - dc9c320: danh sách loại hàng của Sales tính lại khóa từ nhãn "MÃ (chưa duyệt)" → loại hàng chưa duyệt không tên bị báo "không có phụ thu" thay vì "chưa được duyệt". Giờ dùng khóa máy chủ đã tính từ tên lưu trong DB.
  - 79d5784: ô chọn loại hàng bỏ trùng loại chưa duyệt theo đại lý + mã → hai loại cùng mã theo số dòng mà khác tên chỉ hiện một. Giờ bỏ trùng theo đại lý + khóa loại hàng.
  - 13d387f: phí ảnh đã đổi sang "cộng mọi lô" không được ghi nhớ cho file sau (khóa nhớ theo loại đã lưu, lần đọc mới ra loại hàng) → quay về loại hàng tùy chọn, bảng duyệt được mà thiếu phí. Giờ nhớ theo loại lúc đọc và áp lại "cộng mọi lô".
  - 7b0bb4c: So sánh giá: danh sách loại hàng tải lại mà loại đang chọn không còn → gửi khóa thay cho mã, mọi đại lý bị khóa giá. Giờ về "Hàng thường" và báo chọn lại.
  - 4d09c87: "Giữ lại" nhiều khoản một lần không chặn phí ảnh đang cộng mọi lô (chỉ gọi thẳng API mới tới được; màn giữ nhiều khoản chỉ liệt kê khoản chờ duyệt). Giờ bỏ qua kèm lý do như khi giữ từng khoản.
  - Không sửa (báo nhầm): ô "Cộng cho mọi lô" ở bảng việc trên bảng đã chốt. Bảng đã chốt thì bước "việc cần làm" chuyển sang "xem lại giá", và phí ảnh (loại hàng) không bao giờ nằm trong danh sách bắt buộc của bảng việc.
- Kiểm: BE `npm test` 286+12+165+169 + golden đạt; FE typecheck, build đạt, vitest 396/396 (một lần chạy song song với test BE có 1 test lỗi, chạy lại 2 lần đều 396/396). Trình duyệt (DB giả data/n1231, vai Ops): So sánh giá chọn "Phụ thu hàng thực phẩm · Ảnh · THAILAND", nước THAILAND → body gửi mã + khóa, chỉ Delta có giá 624.000, đại lý khác báo "không có phụ thu cho loại hàng"; console sạch. Nhánh "danh sách tải lại" chỉ kiểm bằng vitest: trang không tự tải lại danh sách khi quay lại cửa sổ (cache 5 phút), chỉ tải lại sau thao tác duyệt.
- Cổng sạch 4d09c87 (22:40–22:46): BE ci/tsc/test/build đạt, FE ci/tsc/test 396/396/build đạt; bỏ qua test cần tn/ như mọi lần.
- Chưa làm (dời, theo "làm tới 1h"): N46 (4) chuỗi bảng hẹn lịch (làm được, không đổi DB); cập nhật tài liệu hướng dẫn docs/huong-dan theo tính năng mới; N66 (c). Không đổi cấu trúc DB.
- ĐÃ LÊN TRANG THẬT 22:54 01/01 theo lệnh chủ dự án "lên trang thật đi": push thường main a36778a → e48f9f6 (fast-forward, không force), quét diff 0, không đổi prisma/CI/package/Docker. CI, Docker, Deploy xanh (Deploy xong 22:58). Trang thật: readiness 200, JS công khai có câu mới "Hãy chọn lại ở". Không đăng nhập trang thật nên phần backend chưa kiểm trên đó. Hoàn tác nếu cần: `git revert --no-edit a36778a..e48f9f6` rồi push main.

## Trước đó — 01/01/2027 21:34: ĐÃ LÊN TRANG THẬT (chủ dự án: "ok push lên đi")
- Push thường main 4ab8ca3 → a36778a (fast-forward, không force, có 962c1d5). CI, Docker, Deploy xanh (Deploy xong 21:38). Trang thật: readiness 200, JS công khai có chữ mới của đợt này ("Cộng cho mọi lô của bảng này", "Phụ phí khác (nhập tay)"). Không đăng nhập trang thật.
- Trước khi đẩy: thử nhanh vai Sales (So sánh giá, Lịch sử, Yêu cầu, Khách hàng; không thấy thông tin nội bộ) và Quản trị (16 màn) trên local, console sạch, không request lỗi; quét diff 0; không đổi prisma, CI, package, Docker; cổng sạch 2871c90 đạt (sau đó chỉ đổi overnight/).
- Hoàn tác nếu cần: `git revert --no-edit 4ab8ca3..a36778a` rồi push main.
- Việc K33 cần làm ngay: bảng "chưa gồm VAT 8%" đang khóa (N67); đọc lại bảng của NCC-A (lỗi dòng "1 KG TIẾP THEO", sửa 30/12). Tin nhắn trả lời K33 ở feedback-private (ngoài repo). Chưa thử AI thật trên trang thật cho phụ phí ảnh (N58).

## Trước đó — 01/01/2027 chiều 15:06–17:00 (chủ dự án: "làm tới 5h chiều cho tôi"; cùng nhánh overnight/2026-12-31, CHỈ đẩy nhánh)
- Production vẫn 4ab8ca3. Rà lại phần sửa từ sáng (59376da..1dbe80d): 6 chỗ sót, đã sửa (3670691 N52, 5a75642 + b0015bf N68, 82ffeef N64). Rà lần hai trên riêng phần vừa sửa: 2 chỗ, đã sửa (8a510d6 N52, 39972cd N64). Rà lần ba, bốn (phần tỷ giá): 3 chỗ, đã sửa (1625485, d377884, 8769de1: nhận "tỷ giá câu này đặt" bằng dấu lúc lưu + người lưu, không so tên). Chi tiết: NOTES_FOR_OWNER.md dòng "Rà lại phần sửa sáng 01/01"; PLAN_31-12.md mục E.
- Kiểm: mỗi chỗ có test mới, test hỏng trên code cũ; BE `npm test` 286+12+164+167 + golden đạt (trên 39972cd và lại trên 8769de1); FE typecheck đạt, vitest 395/395, build đạt; trình duyệt (DB giả data/n1231, vai Ops) đi lại ô "Cộng cho mọi lô" (Giữ lại khi còn tích, bỏ tích rồi Giữ lại, đơn vị theo món), console không lỗi; dòng phí thử đã trả về như cũ. Quét diff 0. Đã dừng server của em, xoá frontend/.next-n31o.
- Cổng sạch 2871c90 (16:17–16:22): BE ci/tsc/test/build đạt, FE ci/tsc/test 395/395/build đạt; bỏ qua test cần tn/ như mọi lần. Cổng sạch 03197bb (15:43–15:48) cũng đạt.
- 16:26 thử thêm trên trình duyệt (DB giả, vai Ops) phần "Tạo phiếu" từ So sánh giá (b0015bf): chọn "Phụ thu hàng pin · Ảnh · THAILAND", chỉ Gamma THAILAND có giá (744.000 đ), các bảng khác báo không có phụ thu loại hàng này; bấm Tạo phiếu thì request gửi commodity_key và phiếu lưu đúng giá (620.000 đ giá vốn + 20%). Console chỉ còn cảnh báo cũ "form field id". DB giả thêm 1 phiếu thử QT-20270101162610-….  Rà lần năm chỉ còn trường hợp cùng người (hoặc hai tài khoản trùng tên hiển thị) lưu cùng tỷ giá trong cùng giây: cùng người thì vô hại, chặn hẳn cần thêm cột DB nên để đợt riêng.
- N46 (4) chưa sửa: có test cố ý giữ cách hiện tại (bảng hẹn ngày hết hạn trước lượt chạy thì không lên dùng, Ops nhận cảnh báo đỏ); để chung đợt với (1)(2)(5).
- Vẫn chờ: B3 + K1–K5 (K33), B5 "lên đi", B6 repo Private, N67 VAT 8% (gấp, lần đẩy main phải có 962c1d5).

## Trước đó — 01/01/2027 ~11:00 (chủ dự án: "sửa mấy cái còn tồn đọng đi"; cùng nhánh overnight/2026-12-31, CHỈ đẩy nhánh)
- Production vẫn 4ab8ca3. Làm 6 commit trên b602669/59376da: B8 N65 (b2d101e, 45e79a3), B7 N64 (1eb78fb, 82e7a5f), N68 So sánh giá trùng mã loại hàng giữa hai đại lý (636fd9e, 865a6d4). Chi tiết: NOTES_FOR_OWNER.md dòng "N64, N65" và "N68"; PLAN_31-12.md mục E.
- Kiểm: mỗi việc có test hỏng trên code cũ; BE `npm test` 284+12+163+165 + golden đạt; FE typecheck 0, vitest 392/392, build đạt; trình duyệt (DB giả data/n1231, vai Ops): tích/bỏ tích/Giữ lại ở phí ảnh; So sánh giá với một dòng thử trùng mã (đã xoá sau khi thử) ra đúng đại lý, request gửi commodity_key, console chỉ còn cảnh báo cũ "form field id". Quét diff 0.
- Cổng sạch (clone clean43 đưa về 2f934c8, 10:57–11:01): BE ci/tsc/test/build đạt, FE ci/tsc/test 392/392/build đạt; bỏ qua các test và golden cần file mẫu trong tn/ như mọi lần (bản chạy ở worktree có tn/ thì đạt hết). Đã dừng server của em, xoá frontend/.next-n31n; DB thật không đổi (21/12 22:21:11).
- DB giả còn lại sau khi thử: bản chỉnh sửa v2 của bảng Delta THAILAND đang chờ duyệt, phí thực phẩm của v2 đã đổi thành phí bắt buộc (chưa kích hoạt).
- 12:30 thêm N45 (72e1c1b): phiếu khách ẩn tên phụ phí có tên đại lý viết có dấu. BE `npm test` 285+12+163+165 + golden đạt; test mới hỏng trên code cũ; thử API trên DB giả (đổi tạm tên một phí rồi trả lại; còn 2 phiếu thử QT-20270101… trong DB giả).
- ~13:30 thêm N52 (d2737f4: câu tỷ giá không đè tỷ giá chung người khác vừa nhập) và N32 (31f62db: Nhật ký có tên cho ghi nhớ, câu hỏi, hướng dẫn). N33 đã sửa từ 27/12 (F245), chỉ cập nhật ghi chú. BE `npm test` 286+12+164+165 + golden đạt; mỗi test mới hỏng trên code cũ; API Nhật ký trên DB giả 43/43 mã có tên. N52 chỉ kiểm bằng test (chưa dựng cảnh hai người trên trình duyệt).
- Cổng sạch 68609f0 (14:12–14:17): BE ci/tsc/test/build đạt (có test N45, N52, N32), FE ci/tsc/test 392/392/build đạt; bỏ qua test cần tn/ như mọi lần.
- Vẫn chờ: B3 + K1–K5 (K33), B5 "lên đi", B6 repo Private, N67 VAT 8% (gấp, lần đẩy main phải có 962c1d5).

## Trước đó — 01/01/2027 ~02:30 (vòng rà → sửa → test từ 19:22 31/12, sang 01/01 chủ bảo "làm tiếp đi"; cùng nhánh overnight/2026-12-31, CHỈ đẩy nhánh)
- Chủ dự án 19:22: "rà soát thật kỹ … tới 1h sáng … test kiểm tra fix, cứ 1 vòng lặp như vậy … cái gì cần tôi trả lời cứ note lại". Production vẫn 4ab8ca3; origin/overnight/2026-12-31 = HEAD nhánh (xem `git log`).
- Đã làm (25 commit từ cc5cec1): B2 (a) ô Nguồn / ghi chú; B1 (a) gộp ghi nhớ N63, chặn kích hoạt bản Nháp cũ hơn, đánh số bản trong khóa ghi; So sánh giá có ô số lượng món/chai/cái (cả Sales không xem giá vốn); phí nhập tay trên báo giá USD hiện "chưa cộng"; phụ phí ảnh: đơn vị per kg / mỗi kg / kiện (theo số kiện), đơn vị không đọc trọn hay ghi trong tên phí thì giữ là lưu ý, tối thiểu khác loại tiền thì giữ là lưu ý, ảnh nhiều bảng mỗi bảng một bộ phí chung mã, chỉ phí của đúng file mới "có thể phát sinh", AI trả chuỗi hay khóa lạ vẫn đọc; câu khóa loại hàng không lộ tên sheet; 4 test VAT 8% hỏng theo ngày đã đổi 10%.
- Kiểm: 8 vòng code-review (high) cả nhánh, mỗi lỗi có test fail trên code cũ; BE `npm test` 283+12+163+162 + golden đạt (02:05 01/01); FE typecheck 0, vitest 102 tệp 388/388; trình duyệt (DB giả data/n1231, vai Ops và Sales) đi lại các luồng đã sửa, console chỉ còn cảnh báo cũ "form field id", network 200/201. Quét diff mỗi vòng 0. Chưa thử trình duyệt: phí nhập tay báo giá USD (DB giả không có bảng ngoại tệ), khóa ghi khi duyệt cùng lúc (chỉ backend).
- Cổng sạch (clone mới clean43 của nhánh đã đẩy, b602669, 02:28–02:32): BE ci/tsc/test/build đạt, FE ci/tsc/test 388/388/build đạt (bỏ qua 17 test cần tn/ như mọi lần). Đã dừng server của em, xoá frontend/.next-n31k; DB giả để nguyên (đổi tạm theo món đã trả lại).
- GẤP: N67 — từ 01/01/2027 bảng "chưa gồm VAT, cộng 8%" khóa báo giá (đúng thiết kế), K33 cần đổi VAT theo thông báo trong app; lần đẩy main tới phải có 962c1d5 nếu không CI đỏ.
- Cần chủ quyết (PLAN_31-12.md mục B): B1/B2 đã làm theo (a) có đổi được không; B3 (N55), B4 (N56), B5 lúc lên + thử AI thật (N58), B6 (N34 repo Private), B7 (N64), B8 (N65), B9 (N66). Cần K33: K1 (N57), K2, K3, K4, K5 (N67). Bản trả lời 5 câu cho K33: D:\work\freelance\k33\feedback-private\tra-loi-5-cau-phu-thu-31-12-2026.md (đã cập nhật theo các sửa đổi đêm nay).
- Lên main: chỉ khi chủ bảo "lên đi". `git fetch` → kiểm origin/main còn 4ab8ca3 → `git push origin HEAD:main` (không force) → theo dõi CI/Docker/Deploy.

## Trước đó — 31/12/2026 tối (sau câu hỏi phụ thu của K33, cùng nhánh overnight/2026-12-31, CHỈ đẩy nhánh)
- Chủ dự án: "plan tất cả các việc đi, cái nào có thể làm thì đưa lên trước, cái nào cần chốt lại thì viết ra". Kế hoạch: PLAN_31-12.md. Production vẫn 4ab8ca3.
- Đã làm (mục A, không cần ai chốt): A1 b032f97 + 3c839c0 (So sánh giá: đại lý không có loại hàng đã chọn thì báo "không có phụ thu cho loại hàng…", không còn "chưa được duyệt"; N62.3), A2 3c84da8 (màn duyệt ghi mức tối thiểu; N62.1), A3 0552bf8 (ô chọn loại hàng không lặp tên trang tính; N62.2), A4 5be9880 (ghi nhớ đại lý: "Không ghi nhớ, đọc theo file" thay "Chưa rõ"; N59), A5 11a72a3 (ô lưu ý ở Tính giá nhanh ghi mức tối thiểu).
- Kiểm: BE `npm test` 603/603 + golden; FE typecheck 0, vitest 101 tệp 384/384; trình duyệt (dữ liệu giả data/n1231, vai Ops) đi lại A1–A5, console sạch, network 200/201.
- Cần chủ quyết: B1–B6 trong PLAN_31-12.md (B1 = N63, chặn đưa B4 lên); cần K33 trả lời: K1–K4.
- Lên main: chỉ khi chủ bảo "lên đi". `git fetch` → kiểm origin/main còn 4ab8ca3 → `git push origin HEAD:main` (không force) → theo dõi CI/Docker/Deploy.

## Trước đó — 31/12/2026 (chạy đêm 30→31/12, nhánh overnight/2026-12-31 từ main 4ab8ca3, CHỈ đẩy nhánh)
- Chủ dự án chọn: B4 → B3 → phụ phí ảnh/PDF; "Chỉ đẩy nhánh", lên main khi chủ bảo "lên đi". Production vẫn 4ab8ca3.
- Commit: 396cc90 (B4), ce6abc5 + 47ec466 + 002f1e3 (B3), 9afd707 (tài liệu), da5fe89 + c683a14 (phụ phí ảnh), 72fd4f4 (loại tiền ở ô lưu ý Tính giá nhanh, lỗi có trên production), f5f70cc (tài liệu overnight), a2fa861 (mã phụ phí ảnh riêng theo đại lý + ảnh, tránh So sánh giá cộng nhầm phí đại lý khác), 61c82b0 (ô ghi nhớ bật lại theo từng bảng ở màn chi tiết), 97f6a6d (máy chủ từ chối tên phí nhập tay chỉ có dấu cách).
- Kiểm: xem REPORT_0700.md mục 2. Dữ liệu thử: data/n1231 (mẫu Alpha/Beta/Gamma; mật khẩu thử chỉ ở máy em). Không còn server nào của em đang chạy.
- Cần chủ quyết: **N63 (trước khi đưa B4 lên)**, N55, N57, N58 (thử AI thật), N56, N59, N62; việc còn lại N61.
- Tiếp tục: đọc REPORT_0700.md + NOTES_FOR_OWNER mục "Đêm 30→31/12". Lên main: `git fetch` → kiểm origin/main còn 4ab8ca3 → `git push origin HEAD:main` (không force) → theo dõi CI/Docker/Deploy.

## Trước đó — 27/12/2026 22:25: production = 7c08f4b (F307–F327 + tài liệu), deploy 22:21 xanh
- 22:17 chủ đồng ý → push 7c08f4b (DEPLOY_CHECKLIST lần 3 7/7) → CI, Docker, Deploy xanh; kiểm chỉ đọc 200/200/401, JS khớp code mới. 2 PDF cuối ở D:\work\freelance\k33\tai-lieu-pdf\2026-12-27\ (22:23).

## Trước đó — 27/12/2026 20:15 (nhánh fix/2026-12-27-day; production 6d1463c từ 17:31)
- Chủ dự án (sau 17:34): "chạy be fe skill giống bản prompt tối qua, tới 22h00 thì ngừng làm docs và xuất pdf … tự quyết (test dữ liệu trong tn)".
- Đã sửa sau 6d1463c: F307–F324 (xem FINDINGS): trợ lý (ngày tiếng Việt, "hệ thống tự ghi", nút AI không tràn, câu tỷ giá/ô sửa sau đồng bộ), So sánh giá/Tìm nhanh (cột ghi mã nước chỉ cho nước đó; tên nước tiếng Việt; Hàn Quốc không lấy vùng Triều Tiên). Code cuối 668978e.
- Kiểm: cổng sạch clean40 đạt; bản sao tn 73 ca: chỉ thêm/bớt cột đúng nhãn, 0 giá đổi; trình duyệt 4 vai sạch; quét diff 0. DEPLOY_CHECKLIST tối 27/12 đủ 7/7.
- 20:13 đã push 501b538 lên main: CI xanh, **Docker đỏ ở bước "Chạy"** (giống N35) → Deploy bỏ qua, **production vẫn 6d1463c**. Chạy lại bước Docker trên máy em: đạt. Chờ chủ dự án bấm "Re-run failed jobs" (NOTES N53). Không đẩy lại, không hoàn tác.
- Sau push: F325–F327 + ảnh 30, 42 + câu hỏi thường gặp chỉ ở nhánh (HEAD 6b3c4fc, cổng sạch clean41 đạt 20:49), chưa đẩy. 2 PDF xuất ra D:\work\freelance\k33\tai-lieu-pdf\2026-12-27\ (ngoài repo).

## Trước đó — 27/12/2026 15:15 (phiên ngày, nhánh fix/2026-12-27-day từ main 26a4079, CHƯA push; push main 17:00)
- 14:43 chủ dự án: "làm tới 5h chiều cho tôi nhé" → sửa tiếp tới ~16:25, kiểm, push main một lần lúc 17:00.
- Sau 14:43 đã sửa: F298 (260c9f8, đơn vị "Chi phí có thể phát sinh"), F301 (d0e323b, áp dụng gửi kèm expected_status → 409 nếu người khác vừa hẹn ngày; API thêm trường không bắt buộc), F304 = N44 (64bc015, bảng đang dùng ngoài hạn chọn đích danh chỉ tính thử), F305 = N47(3) (a65f53b, yêu cầu đã đóng không bị mở lại). Đã thử F299 (fcb3f9b) và F303 (8e2915b) nhưng code-review chỉ ra cách sửa gây lỗi khác → đã hoàn tác (16dc9b2, 252c0de); F299/F300/F302/F303 để đợt sau (cần lưu thêm thông tin lúc hẹn/thay bảng).
- 15:30 code-review cả diff so với production → F306 (bảng hẹn chỉ thay một phần vẫn bị coi là bảng thay, mất nhắc hết hạn) → sửa 8a991a5.
- Kiểm trên code cuối dc26a81 (15:41–15:50): cổng checkout sạch đạt (scratch clean34); BE đủ bộ có tn/ + golden 574/574, 0 bỏ qua; trình duyệt build .next-d28v + BE mẫu w28b sạch. DEPLOY_CHECKLIST ngày 27/12 đủ 7/7.
- 17:00: `git fetch` → origin/main còn 26a4079 → kiểm chỉ overnight/ đổi sau dc26a81 → `git push origin HEAD:main` → theo dõi CI/Docker/Deploy (scratch watch-runs28.sh) → prod-check29.sh (chỉ đọc).
- Đang chạy (máy em): BE mẫu 3014 (w28b, mật khẩu TEST), FE 3017 `.next-d28v`.

## Trước đó — 27/12/2026 14:20 (push dự kiến 15:00, đã dời 17:00)
- Chủ dự án: "kiểm tra lại các lỗi, sửa nó, rà soát kỹ… rồi đẩy lên production", sau đó "làm tới 15h chiều luôn nhé, rà soát kỹ cho tôi".
- Đã sửa: F245–F297 (xem FINDINGS). Sau 12:48: F291–F292 (lịch sử sửa), F293–F297 (đường tính tiền và phần khách thấy, lỗi có từ trước: tin nhắn/link/phiếu in ghi VAT theo dòng VAT đã tính, Basic All-in phí USD, DIM làm tròn lên, định tuyến ZIP bỏ dòng ERROR). Để sau: F298, N44, N45; cần quyết: N43. Không đổi schema, gói, Docker, CI; API chỉ thêm DELETE /api/v1/pricing-policies/:id/note (F290) và trường vat_included trong customer_view (F297).
- Kiểm gần nhất (cây cổng b0f63da = code cuối): cổng checkout sạch đạt (BE ci/tsc/test 0 lỗi/build, FE ci/tsc/test 353/353/build); BE đủ bộ có tn/ + golden trong worktree 571/571, 0 bỏ qua; quét diff 0; trình duyệt (build .next-d28u): 15 màn Quản trị, Ops, Sales, Khách sạch; phiếu in/cổng khách ghi VAT đúng. Production 14:18 (chỉ đọc): home 200, readiness 200, API không đăng nhập 401; chuỗi mới chưa có (đúng, chưa push).
- Còn chờ chủ quyết: N27–N30, N34 (repo Private), N36–N41, N43.
- Đang chạy (máy em): BE mẫu 3014 (w28b, mật khẩu TEST), FE 3017 `.next-d28u`. Chrome: trang 1 admin, 2 sale27, 3 ops28, 5 cust28.

## Trước đó — 27/12/2026 05:07
- 04:59 push e4133db lên main → Docker đỏ (bước "Chạy") → Deploy bỏ qua → 05:03 push hoàn tác b96e3d6 (cây = 6a69de2), xanh hết, production bình thường. Code đêm nay chưa lên production: xem NOTES N35 (đọc log Docker, rồi `git revert b96e3d6` + push nếu là lỗi chập chờn). Nhánh overnight/2026-12-27 có thêm tài liệu docs/huong-dan (9f4317a), chưa push. Còn: REPORT_0700.md.

## Trước đó — 27/12/2026 02:35 (chạy đêm 26→27/12, nhánh overnight/2026-12-27 từ main 6a69de2, CHƯA push)
- Cập nhật 02:35: code cuối 69d5918 (F244). Đã có bằng chứng cổng: checkout sạch 7f8d065 xanh như CI; BE test đủ bộ có tn/ 554/554 + golden; quét bí mật/tên thật diff 0; đi luồng 2 vai trên build cuối (FE 3017 .next-g27b, BE 3014 dữ liệu mẫu w27) sạch. N31–N34 mới (N34: repo công khai có tên thật từ trước). Bản nháp REPORT ở scratch docs27/REPORT_0700.draft.md. Hẹn giờ 04:58.
- 05:00: dừng BE 3014 + FE 3017 → xác nhận code không đổi từ 7f8d065 (chỉ overnight/) → điền DEPLOY_CHECKLIST → push trước 05:40 nếu đủ 7 → theo dõi CI/Docker/Deploy → curl chỉ đọc production. Sau push: chép tài liệu (scratch docs27/draft/huong-dan) vào docs/huong-dan + DOCS_COVERAGE vào overnight/ (commit cục bộ, không push), REPORT_0700.

## Trước đó — 27/12/2026 01:58
- Cập nhật 01:58: thêm F238–F243 (xem FINDINGS; commit tới 8a58f13). Bản nháp tài liệu ở scratch docs27/draft/huong-dan (README, luong-tong-quan, phan-quyen, quan-tri 01–10, sale 01–07, phu-luc); độ phủ chuỗi UI 48% (docs27/cover.py). Đã dừng BE 3014/FE 3015 cũ; đang chạy cổng thử trên checkout sạch (scratch/clean27, gate.sh). Sau 05:00: chạy lại cổng trên SHA cuối, điền DEPLOY_CHECKLIST, push nếu đủ 7; rồi chụp lại ảnh 02 (chuông VAT), 30, 33, 36, 42, 45 bằng dữ liệu mẫu guide-mau-snap, chép tài liệu vào docs/huong-dan, DOCS_COVERAGE, đọc độc lập bằng subagent, REPORT_0700.
- Việc: rà soát (bảo mật, hiệu năng, luồng; trọng tâm Quản trị ↔ Sale) tới 05:00 → 05:00–05:40 cổng DEPLOY_CHECKLIST (7 điều kiện), đạt hết mới push main một lần → 06:00–07:00 tài liệu docs/huong-dan/ (2 vai, ảnh dữ liệu giả) → REPORT_0700.md trước 06:55.
- Commit đã có: ac85125 F231, 878d5b1 F233, df9938b F234, 90a842d F232(b), cb50c72 F235, 891a799 F236, 7770ec3 F237. Chi tiết: FINDINGS.md (R117–R121, F231–F237), NOTES_FOR_OWNER N27, N28.
- Đang chạy (máy em): BE mẫu 3014 `node scripts/demo.js --dir=probe27` (K33_DEMO_PASSWORD là giá trị TEST), FE 3015 `.next-r27` (BACKEND_URL 3014 đã nướng vào bản build). Dữ liệu: data/probe27 (mẫu, có user probe.* TEST, mức lời đã bị đổi 12.35% + NOPE_REGION) — khôi phục từ data/guide-mau-snap trước khi chụp ảnh tài liệu. data/r1227 = DB thử dữ liệu thật (không đưa gì vào repo).
- Tiếp tục: gõ "tiếp tục" → đọc mục này + đuôi LOG.md. Push chỉ khi DEPLOY_CHECKLIST đủ 7 dòng "Đạt" trước 05:40; rollback = `git revert --no-edit 6a69de2..<sha mới>` + push.

## Trước đó — 26/12/2026 11:10 (thêm phần trưa 09:50–11:10, cùng nhánh overnight/2026-12-26)
- Cuối cùng: F229 (a6dc8e9) nút "Đọc lại bằng AI" ngay trong màn hội thoại của bảng Excel đọc bằng quy tắc; gộp main cùng lúc.
- Trước đó: F228 (dd6c22a) sửa R115 (hộp xác nhận nháy chữ "Đồng ý" lúc đóng).
- Sau đó (chủ dự án hỏi "đọc cả file excel nữa chứ?"): F227 (622d7e0) nút đọc cả loạt nhận cả Excel nạp lúc chưa có key (không nhận CSV). Vitest 75/287 (4 luồng), build OK, Chrome với giả lập trong trình duyệt. Chưa thử với AI thật.
- Chủ dự án: "làm tiếp đi, hoàn thiện cho tôi" → thêm 6 commit: F222 (R114 dòng đang tải ở màn nội bộ), F223 (N26 chọn (b): So sánh giá hiện 100 dòng rẻ nhất + Xem thêm), F224 (N25 chọn (a): sao lưu nén .db.gz, kèm 4d86c1e sửa giả lập sao lưu trong scripts/demo.js), F225 (nút "Cho AI đọc cả N file" cho ảnh/PDF nạp lúc chưa có key), F226 (test rates-page chập chờn). Code đã push nhánh (không force) tới 7b8e7f4; main trên GitHub vẫn 5a4bad0. **Chưa gộp main, chưa deploy.**
- Kiểm: BE tsc 0, `npm test` 259/12/139/138 + golden (sau F224; F225/F226 chỉ đổi frontend); FE tsc 0, vitest 75/284, build `.next-aiw` OK. N25 đo trên bản sao DB thật 670 MB và diễn tập Docker Linux (xem LOG vòng 31). F225 chưa thử với AI thật (chỉ giả lập trong trình duyệt + vitest).
- Chờ chủ dự án: N21–N24, N20/D29, D16, tên miền để bật HTTPS, gộp nhánh vào main (lúc không ai dùng, VPS tự deploy). N25, N26 đã xong.
- Hoãn có lý do: D35, D1, D24 phần cân dạng khoảng, D6, D31.
- Báo cáo: `overnight/REPORT_1110.md` (phần trưa), `overnight/REPORT_1100.md` (ca sáng), `overnight/REPORT_0700.md` (đêm).

## Trước đó — 26/12/2026 trưa (thêm ca sáng 05:45–11:00, cùng nhánh overnight/2026-12-26)
- Ca sáng thêm 6 commit sửa lỗi (F216–F221), đã push nhánh (không force). **Vẫn chưa gộp main, chưa deploy.** Nhánh hơn main 5a4bad0 tổng cộng 36 commit (gồm commit tài liệu).
- Đáng chú ý: F216 (D32: "Tạo bản chỉnh sửa" chép theo đợt, khoá ghi dài nhất 29,3 → 3,1 s, 64/64 đăng nhập trong lúc chép đều 200), F217 (So sánh giá có ZIP khi đủ 25 bảng đang dùng: chậm nhất 47,9 → 3,1 s, kết quả 17 ca giống hệt trước khi sửa). Nhỏ: F218 (câu lỗi framework sang tiếng Việt), F219 (tiêu điểm "Xem thêm"), F220/F221 (trang khách báo "đang mở/đang tải" cho trình đọc màn hình).
- Kiểm trên code cuối: BE tsc 0, `npm test` 258/12/139/138 + golden (F220/F221 không đổi backend); FE tsc 0, vitest 72/265, build OK. Vòng nạp cuối n27o (BE có F216–F219) trên DB thử sạch: 40.549 giá, khác 0, lệch 0, thiếu 0, open_q 1.660, 0 mồ côi, nạp trùng bị chặn, log 0 ERROR.
- Chờ chủ dự án: mới N26 (D34 bảng So sánh giá tới 595 dòng); N25 (gấp, sao lưu đầy ổ); N21–N24, N20/D29, D16, tên miền để bật HTTPS.
- Hoãn có lý do: D34 (chờ N26), D35 (rác khi tắt máy giữa lúc tạo bản chỉnh sửa — chỉ tốn chỗ), R114 (màn nội bộ thiếu role=status), D1, D24 phần cân dạng khoảng, D6, D31.
- Báo cáo: `overnight/REPORT_1100.md` (ca sáng), `overnight/REPORT_0700.md` (đêm).

## Trước đó — 26/12/2026 sáng (chạy đêm 25→26/12, nhánh overnight/2026-12-26)
- Nhánh `overnight/2026-12-26` (worktree `D:/work/freelance/k33/mvp-v1-overnight`), tách từ main 5a4bad0, đã push (không force) tới commit cuối của đêm. **Chưa gộp main, chưa deploy** (gộp main = VPS tự deploy).
- 28 commit, phát hiện F186–F215 (gồm D2 CSP, D3/D10, D12 phân trang bảng đang dùng, uptime, ssh-key-only). Đáng chú ý: F212 (lưu danh sách mã ZIP dài theo từng đợt: khoá ghi dài nhất 21,5 → 2,6 s), F214 (chặn đọc lại khi file vừa nạp đang lưu), F215 (hiện "đang lưu" thay vì "bị đứt"), F211 (chặn file > 25 MB ngay trên trình duyệt), F204 (DB bận trả 503 thay vì 500).
- Kiểm trên code cuối: BE tsc 0, `npm test` 257/12/139/135 + golden; FE tsc 0, vitest 71/261, build OK. 25 file thật không AI, 13 vòng nạp: lần nào cũng 40.549 giá, lệch 0, thiếu 0, open_q 1.660, không mồ côi, nạp trùng bị chặn. AI: chỉ F22 + F03 (vòng 16 gọi thật, vòng 21 dùng cache), kết quả giống bản đã đối chiếu tay.
- Chờ chủ dự án: N21–N25 (mới: N25 dung lượng ổ cho sao lưu — có thể mất sao lưu trong 1–2 tháng), N20/D29, D16, tên miền để bật HTTPS.
- Hoãn có lý do: D32 (tạo bản chỉnh sửa giữ khoá 29 s), D1 (component lớn), D24 phần cân dạng khoảng, D6, D31.
- Báo cáo: `overnight/REPORT_0700.md`.

## Trước đó — 25/12/2026 23:10 (đã deploy VPS, thêm deploy tự động)
- 22:44 đã deploy lên VPS thật (AZDIGI 4 vCPU / 4 GB / 35 GB, cài lại sang Ubuntu vì máy giao đang là AlmaLinux 8), chạy http theo IP, chưa có tên miền. Đăng nhập được, trang và API 200 từ ngoài.
- Deploy tự động (chủ dự án yêu cầu, code chỉ cập nhật buổi đêm): workflow Deploy viết lại cho Docker. Sau khi CI và Docker của commit mới nhất trên main xanh, GitHub SSH vào VPS bằng khoá chỉ chạy được `k33.sh deploy <sha>`; commit chỉ sửa tài liệu thì không build lại; bản mới không lên thì tự quay về bản trước; mất SSH giữa chừng VPS vẫn chạy tới cuối. Bật: trên VPS `k33.sh update` rồi `k33.sh cicd-key`, dán giá trị vào GitHub → Environments → production, đặt DEPLOY_ENABLED=true (docs/TRIEN_KHAI_DOCKER.md mục 5).
- Số bản sao lưu giữ lại đổi thành 7 tự động / 5 trước cập nhật / 5 tay (tối đa ~12 GB với DB 700 MB).
- Đã thử trong máy Ubuntu 24.04 (Docker giả, SSH thật): 35/35 trường hợp đạt (khoá chỉ chạy deploy, chặn chèn lệnh, commit cũ bỏ qua, commit tài liệu không build, code đủ bước theo thứ tự, tự quay về khi bản mới không lên, build lỗi không thay app, ngắt SSH vẫn xong, hai lượt cùng lúc thì chờ, update/rollback tay như cũ). BE tsc 0, build, db-backup.test.js 5/5. 23:40 đã bật trên GitHub (secrets DEPLOY_HOST/DEPLOY_KNOWN_HOSTS/DEPLOY_SSH_KEY + DEPLOY_ENABLED=true ở môi trường production); Deploy #10 bấm tay chạy thật: SSH vào VPS đạt, trang 200. Lỗi tìm ra khi bật: cicd-key tự dừng trước khi in (awk thoát sớm + pipefail), đã sửa ở 3e8a3be.

## Trước đó — 25/12/2026 21:45
- **21:55: đã gộp `release/2026-12-26` vào main** (fast-forward e5ba3bb..0a65971, chủ dự án đồng ý). Trước khi gộp chạy lại đủ bước CI trên code cuối: BE tsc 0, test 252/12/136/132 + golden; FE typecheck 0, vitest 62/228, build đạt. Trên GitHub: CI, Docker (build + chạy thử) xanh; Deploy (pm2) tự bỏ qua vì chưa bật DEPLOY_ENABLED — **không bật** khi deploy bằng Docker.
- Trên VPS: clone vào /opt/k33 (nhánh main) → `sudo bash deploy/docker/k33.sh setup` → `sudo bash deploy/docker/k33.sh admin <tên>` → mở `http://<IP>`.
- Thêm sau 21:00: F183 (log k33.sh theo giờ VN), F184 (update/restart chỉ chạy migrate một lần → một bản sao lưu mỗi lần), F185 (ổ đĩa không đủ chỗ thì không sao lưu; migrate/update dừng trước khi thay app, kèm câu báo; `status` hiện số file và dung lượng sao lưu).
- Diễn tập trên Ubuntu 24.04 sạch, clone từ GitHub: setup 214 s; nạp 25 file mẫu (không AI) đạt, backend cao nhất 1,56 GB / giới hạn 2,5 GB; với 25 bảng đang dùng: so giá < 1,1 s, "Bảng giá đang dùng" chia trang 100 dòng, lần đầu hiện ~9,5 s, không treo tab, console sạch; giả lập khởi động lại máy: tự lên; update/restart/backup/status đạt; thử thiếu ổ đĩa: dừng có câu báo, app vẫn chạy.
- Máy phát triển: dữ liệu Docker Desktop đã chuyển sang D:\DockerDesktop\wsl (C: còn 18,8 GB). Máy thử và DB thử đã xoá.
- Cần chủ dự án quyết thêm: dung lượng ổ VPS và số bản sao lưu giữ lại (mỗi bản bằng cả DB; DB 700 MB thì tối đa ≈ 35 GB). Vẫn chờ: N20/D29, D16, quy tắc mật khẩu, tên miền, RAM VPS.
- Hoãn có lý do: D12 (bảng đang dùng tải một lần 39–41 MB, 5–6 s), D3/D10.
- Chưa kiểm được: HTTPS thật (chưa có tên miền), VPS thật, CI trên GitHub.

## Trước đó — 25/12/2026 21:00
- Nhánh `release/2026-12-26`: thêm commit gia cố Docker (020acbe), F180, F181, F182, ghi chú SITE_PASSWORD. **Chưa gộp main** (chờ chủ dự án đồng ý). Trên VPS chưa gộp thì `git checkout release/2026-12-26` sau khi clone.
- Gia cố: container bỏ hết quyền Linux, no-new-privileges, giới hạn RAM; Caddy (thay nginx) HSTS, bỏ header Server, giới hạn 30 MB; k33.sh setup thêm ufw 22/80/443, fail2ban SSH, cập nhật bảo mật tự động, Docker live-restore, swap khi RAM thấp, quyền thư mục 750. Tuỳ chọn SITE_PASSWORD khoá cả trang khi còn http (link khách /q/ vẫn mở).
- F181: chứng cứ VAT theo khoảng cân trỏ đúng ô (giá/VAT không đổi). F182: giờ trong biên bản .md theo giờ VN.
- Đi lại luồng chính trên bản Docker đã gia cố (F07, DB trống, tài khoản TEST): trả lời câu hỏi → xác nhận ô → duyệt → so giá → tạo phiếu → link khách (không lộ đại lý/giá vốn) → biên bản: đạt, console sạch.
- Hoãn có lý do: D12 (bảng đang dùng 25 file = 41 MB JSON, 4–5 s, +~500 MB RAM; cần phân trang), D3/D10 (N+1 khi đồng bộ, ~10 s cho 25 file sau F179). Chờ chủ dự án: N20/D29, D16, quy tắc mật khẩu, tên miền, RAM VPS.
- Chưa kiểm được: HTTPS thật (chưa có tên miền), VPS thật, CI trên GitHub.

## Trước đó — 25/12/2026 tối 20:15 (deploy bằng Docker lúc 23:00)
- Kế hoạch đổi: không chạy đêm tới 06:30 nữa. Chủ dự án tự deploy lên VPS lúc 23:00 25/12 bằng Docker, chưa có tên miền (chạy http theo IP trước).
- Nhánh `release/2026-12-26` đã push tới 39cc66d (chưa gộp main). Thêm F179 (đồng bộ câu hỏi gộp dòng ZIP bằng SQL, 25 file 26,3 s → 10,1 s, bộ câu hỏi giống hệt) và bộ Docker.
- Bộ Docker: `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `deploy/docker/` (Caddyfile, compose.env.example, k33.sh), `backend/scripts/db-snapshot.js`, `.github/workflows/docker.yml`. Hướng dẫn: `docs/TRIEN_KHAI_DOCKER.md`. Các bước trên VPS: clone vào /opt/k33 → `sudo bash deploy/docker/k33.sh setup` → `k33.sh admin` → có tên miền thì `k33.sh domain <tên>`.
- Đã kiểm: BE npm test 251/12/136/130 + golden; FE vitest 61/225; build trong Docker (có kiểm kiểu). Chạy cụm trên Docker Desktop + đi tay trên trình duyệt; k33.sh chạy trên Ubuntu 24.04 sạch (container lồng Docker) từ đầu không cache 3,5 phút, đủ các lệnh. Chi tiết: LOG.md mục "Tối 25/12".
- Chưa kiểm được: HTTPS thật với tên miền (chưa có tên miền), máy VPS thật (RAM, firewall panel của nhà cung cấp), CI trên GitHub (workflow Docker chỉ chạy khi push main hoặc PR).
- Workflow Deploy cũ (pm2, deploy.yml) để nguyên, chưa cấu hình thì tự bỏ qua; không bật cho VPS chạy Docker.
- Vẫn chờ chủ dự án: N20/D29, D16, quy tắc mật khẩu, RAM VPS.

## Trước đó — 25/12/2026 chiều (ca chiều trước deploy 26/12)
- Nhánh `release/2026-12-26` (worktree `D:/work/freelance/k33/mvp-v1-overnight`), tách từ `main` e5ba3bb, đã push (không force). Chưa gộp main, chưa deploy. Nhật ký: LOG.md mục "Ca chiều 25/12"; kịch bản: NGHIEM_THU.md.
- Đã sửa F163 (N8 mã RCP/BAT giờ VN), F164 (N19 hỏi lại giá lệch ×10), F165 (D19 ô CSV không đọc được → câu chặn duyệt), F166 (D30 tên file dài), **F167 (BLOCKER: script deploy/rollback kiểm sai URL health)**, F168 (nhãn màn Người dùng), **F169 (backend/.env không được nạp → COOKIE_SECURE/K33_REF_SECRET vô hiệu)**, F170 (lịch sử sửa giá: giờ VN, lý do bằng chữ), F171 (tra nước → zone chỉ lấy bảng đang dùng, có cột Đại lý), F172 (câu trả lời nhập ô % lưu bằng chữ thay JSON), **F173 (Chặn: worker đọc file giữ bộ nhớ, dồn lên ~1,5 GB > ngưỡng pm2 1G → trên VPS backend sẽ bị khởi động lại giữa lúc đọc; đã bỏ worker khi hết việc + ngưỡng 2G + tài liệu RAM 4 GB)**, F174 (backend.env có BOM thì biến dòng đầu bị bỏ qua). Mỗi lỗi có test.
- Đã kiểm trên code cuối: BE tsc 0, npm test 249/12/134/130 + golden; FE tsc 0, vitest 61/225, build OK. 25 file không AI (chạy lại 17:05 sau F170–F173, DB sạch n1226c): 40.549 giá, lệch 0, giống hệt vòng 13:31; F22+F03 có AI thật: = vòng it34, F03 đối chiếu tay đủ. Đóng gói như deploy.yml chạy từ thư mục trống, sao lưu/khôi phục, tắt máy chủ giữa lúc đọc rồi đọc tiếp: đạt.
- NGHIEM_THU đã đi trên bản build production: A2–A5, B2–B7, B9, B11–B12, C1–C3, C5–C9, D1–D3, E1, E3–E5, F1–F3, F5 đạt (B1/B2/B5 qua vòng nạp 25 file bằng API); B8, B10, B13, B14 đi tay lúc 16:18–16:33 đạt (ra F170–F172, đã sửa). Còn: C4 (cần AI), F4 chỉ kiểm tĩnh (schema không đổi so với main e5ba3bb → quay về bản trước không hỏng DB; lưu ý quay về bản trước F169 thì COOKIE_SECURE trong file lại bị bỏ qua).
- Chưa thử: `deploy/remote-deploy.sh` trên Linux (symlink, pm2, flock, tự quay về) — WSL thiếu node/pm2, Docker tắt; chờ chủ dự án cho phép SSH VPS hoặc cài công cụ.
- Chờ chủ dự án: N20/D29 (giá VND nhỏ trong CSV), D16 (xoá tài liệu hướng dẫn → lưu trữ?), tên miền, quyền SSH/Docker/WSL, **RAM của VPS đã mua (cần ≥ 4 GB, xem F173)**.

## Trước đó — 25/12/2026 sáng (chạy đêm 24–25/12)
- Nhánh `overnight/2026-12-25` (worktree `D:/work/freelance/k33/mvp-v1-overnight`), tách từ `main` d48927e, đã push (không force). Chưa merge vào main. Báo cáo: `overnight/REPORT_0700.md`.
- Đã sửa F108–F162 (mỗi lỗi một commit, có test). Kiểm thêm R11–R111 (đạt). Hoãn D16–D31 (D28 đã sửa thành F151); cần chủ dự án quyết N1–N20 (NOTES_FOR_OWNER.md).
- Vòng cuối 34 chạy trên code sau F161: 18 Excel + F22 (AI#1) + F03 (AI#2, ảnh) + 6 ảnh không AI, 25 phiếu, 40.583 giá, khớp vòng 32 từng dòng; idempotency đạt.
- Kiểm cuối 06:20–06:30 đạt (BE/FE tsc, test, build). Dữ liệu `data/n1225` đã khôi phục về snapshot rỗng (0 phiếu, 3 tài khoản); ai-cache vòng 34 giữ ở `data/n1225-aicache-it34`.
- Dữ liệu thử `data/n1225` (snapshot rỗng `data/n1225-snap`). Lệnh chạy/khôi phục: RUNBOOK.md mục 24→25/12.
- Việc làm tiếp đề xuất: (1) chủ dự án duyệt nhánh rồi gộp main; (2) quyết N19 (chặn sửa giá lệch ×10 phía server) và N20 (giá VND nhỏ trong CSV, D29); (3) các mục N còn mở trong REPORT_0700 §0.

## Trước đó — 24/12/2026 sáng (chạy đêm 23–24/12)
- Nhánh `overnight/2026-12-24` (worktree `D:/work/freelance/k33/mvp-v1-overnight`), tách từ `main` 66f93cf. Chưa merge vào main. Báo cáo: `overnight/REPORT_0730.md`.
- Đã sửa F72–F107 (mỗi lỗi một commit, test đỏ trước). Nặng nhất: đọc số kiểu Việt (F90–F97), "$" phụ phí (F99), tên người duyệt PPXD bịa / thay nhầm quy tắc / PPXD > 100% (F100–F102), nhãn PPXD cạnh giá đã cộng (F104), created_at lưu chữ "CURRENT_TIMESTAMP" (F107).
- Còn hoãn D1–D15 (FINDINGS.md); cần chủ dự án quyết N1–N7 (NOTES_FOR_OWNER.md) và D5/D6/D8/D9/D12–D15.
- Kiểm cuối: xem REPORT_0730 §1. Dữ liệu thử `data/n1224` (snapshot `data/n1224-snap`); 3 tài khoản admin/ops/sale (mật khẩu trong `data/n1224/demo-logins.txt`, chỉ máy này).
- Việc làm tiếp đề xuất: (1) chủ dự án duyệt nhánh rồi gộp vào main; (2) D15 + D13 trong đợt chuẩn bị DB chạy thật (migration giờ tạo, mã giờ VN); (3) N1 (2 lớp gốc/all-in) khi đã chốt người sửa.

## Trước đó — 23/12/2026 22:30
- 23/12 tối: đã gộp `fix/evening-1223` và `ci/setup` (CI + deploy) vào `main`, push `main`. Làm tiếp từ `main`.
- CI chạy trên GitHub không có `tn/`: test cần file thật tự bỏ qua (test/support/real-files.js, `needsRealFiles`). Test mới dùng file thật phải gắn `needsRealFiles`.
- Deploy chỉ chạy khi môi trường production trên GitHub có `DEPLOY_ENABLED=true` + secrets (docs/CICD.md); chưa cấu hình thì tự bỏ qua.
- Đã sửa tối 23/12: F57, F59–F71 (xem FINDINGS.md). Nặng nhất:
  - F59/F61/F67: không tự chốt mức VAT khi file không ghi rõ (câu hai nhánh, câu không có %, AI tự điền 8%).
  - F68: câu PPXD/VAT chỉ cho một khoảng cân không áp cho cả sheet (cả có và không có AI).
  - F63: ô phí "C$"/"$" đứng riêng được báo là ô chưa đọc.
  - F70: API so giá chặn cân/kích thước/tên vùng quá lớn. F71: chuẩn hoá mã tiền AI đọc từ ảnh.
- Kiểm cuối (trên main sau khi gộp): BE 208/12/109/112 + golden pass; giả lập CI không có tn/: 0 fail (bỏ qua test cần file thật); reader-check 19 file 40.549 giá khớp; FE tsc sạch, vitest 39/151, build OK; UI (localhost) console/network sạch.
- F6 (proxy ECONNRESET) vẫn không tái hiện (thêm 60 lần canh mốc 5 s + 3 lần ngay sau khởi động lại).

### Chủ dự án đã chốt (23/12 tối)
1. Nạp lại đúng một file = cùng đại lý → gộp vào phiếu cũ như hiện nay là đúng. Việc nhỏ đề xuất: báo một dòng khi người nạp lỡ chọn đại lý khác.
2. Sales không cần biết key AI → `GET /api/v1/system/ai-config` chỉ trả maskedKey/keyHint cho ADMIN; vai khác chỉ biết AI bật/tắt.
3. Cho sửa thẳng VAT/PPXD trên bảng đang dùng, theo hướng 2 lớp (đang chờ chốt chi tiết: ai được sửa — đề xuất OPS + ADMIN):
   - Lớp dữ liệu gốc: giá/VAT/PPXD đúng như file, không ai sửa.
   - Lớp bảng all-in: quyết định theo sheet (VAT %, PPXD, người, giờ, lý do) áp lên lớp gốc khi tính giá.
   - Trước khi lưu hiện giá all-in trước/sau vài mức cân; phiếu đã gửi khách giữ ảnh chụp cũ.
   - Hiện trạng code: trả lời SET_VAT/SET_FUEL ghi đè thẳng candidateItem.vatStatus/vatRatePercent (clarification-answer.ts ~dòng 546), giá trị cũ chỉ còn trong candidateEditLog.
   - Ước lượng: nửa ngày–1 ngày (lưu quyết định theo sheet, pricing engine đọc lớp quyết định, màn bảng đang dùng).

### Việc làm tiếp (theo thứ tự)
1. Mục 2: ẩn key AI với vai không phải ADMIN (+ test).
2. Mục 1: dòng cảnh báo khi chọn đại lý khác cho file trùng.
3. Mục 3: thiết kế + làm 2 lớp gốc/all-in sau khi chủ dự án chốt người được sửa.
4. Nhỏ: thông báo lỗi giới hạn ở API so giá đang là tiếng Anh ("weight_kg must not be greater than 100000") → đổi tiếng Việt.
5. Lô Excel đã đọc bằng AI trước F59/F61/F67 chưa đọc lại (đọc lại cần gửi file lên AI lần nữa → hỏi trước).
6. Còn để lại: CSV lớn chậm; lịch sử chạy AI nằm ngoài thư mục dữ liệu.

### Cách chạy lại kiểm tra
- Worktree: D:/work/freelance/k33/mvp-v1-overnight. BE: `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`, `npm test`, `npm run reader:check -- "D:/work/freelance/k33/mvp-v1/tn"`. FE: tsc + `npx vitest run`.
- Dữ liệu thử: data/eve-ai (không AI, `PORT=3014 node scripts/demo.js --dir=eve-ai`); FE build cần `BACKEND_URL=http://127.0.0.1:3014` lúc build (đường proxy đóng cứng khi build).

## Trước đó (lịch sử)
- Vòng: 7 xong (A PASS qua đường đọc lại, B PASS) → rà nốt + viết báo cáo
- Giờ: 04:24
- Findings: 31 (sửa 29, không cần sửa 1, hoãn 1)
- Upload: pass 14 / fail 0 (A×7, B×7) + 9 file biên + 1 thử tắt server + 1 luồng cổng khách + 1 ảnh khi AI tắt
- Nhánh: overnight/2026-12-23, commit mới nhất ec75a12; không push
- Server đang chạy: BE 3014 có AI (data/overnight, reset 04:14), FE 3015 (build có F31)

## 04:35 — Chốt
- REPORT_0700.md đã viết (5 mục). Quét bí mật: 0.
- Dừng mở việc mới lúc 04:35 (sớm hơn 06:15): các mục còn lại đều chạm API, auth hoặc kiến trúc nên đã ghi vào NOTES_FOR_OWNER. Sửa tiếp dễ ra thay đổi rủi ro không kiểm kịp.
- Nhánh overnight/2026-12-23 HEAD ec75a12, cây sạch (trừ overnight/ chưa commit). Không push.
- Server vẫn chạy: BE 3014 (có AI), FE 3015.

## 23/12 sáng (vòng 8–9, nhánh audit/2026-12-23-day)
- Giờ: 10:05 — dừng mở việc mới.
- Findings mới: F32–F49 (sửa 18, không cần sửa 1, hoãn 0).
- File thật: 19/19 Excel khớp baseline; đi trọn 2 file thật trên giao diện (AI tắt, chặn mạng ra ngoài).
- Nhánh audit/2026-12-23-day, commit chỉ trên máy; không push.
- Server đang chạy: BE 3014 (không AI, data/overnight), FE 3015 (.next-f48).
