# Báo cáo chạy đêm 30→31/12/2026 (đến 07:00)

Nhánh `overnight/2026-12-31` (worktree `D:\work\freelance\k33\mvp-v1-overnight`), tách từ `main` 4ab8ca3 (bản đang chạy trên trang thật).
**Chỉ đẩy nhánh, chưa gộp main**, nên trang thật không đổi. Khi bạn bảo "lên đi" thì em mới đẩy main (CI → Docker → Deploy tự chạy).
Mọi lần thử đều chạy trên máy em (localhost) với dữ liệu giả (Đại lý mẫu Alpha, Beta, Gamma). Không đăng nhập trang thật, không đụng DB thật.

## 0. Cần bạn quyết (chi tiết ở NOTES_FOR_OWNER.md, mục "Đêm 30→31/12")

| # | Việc | Hiện tại | Em đề xuất |
|---|---|---|---|
| **N63 (quyết trước khi đưa B4 lên)** | Mỗi đại lý chỉ có **một** ghi nhớ Đang dùng, và ghi nhớ chỉ chứa câu trả lời của **bảng vừa duyệt**. Với B4 (ô ghi nhớ bật sẵn), đại lý gửi nhiều file khác nhau (ví dụ bảng DHL và bảng UPS riêng, hoặc ảnh từng nước) thì duyệt file này sẽ **đè** ghi nhớ của file kia: lần sau nạp file kia, máy không điền sẵn PPXD/VAT và không mang quyết định phụ phí cũ. Trước tối nay việc đè chỉ xảy ra khi có người tự bấm "Kích hoạt" | Em đã thấy trên dữ liệu thử: duyệt ảnh Thái Lan của Gamma thì ghi nhớ từ ảnh Cambodia chuyển Lưu trữ. Chưa sửa | Em khuyên: ghi nhớ mới **giữ lại** phần của các trang không có trong bảng vừa duyệt (gộp), vẫn một ghi nhớ mỗi đại lý. Cách khác: mỗi file một ghi nhớ; hoặc giữ như cũ và thêm câu cảnh báo cạnh ô |
| **N58** | Phụ phí đọc từ ảnh/PDF **chưa thử với AI thật** (máy em không có AI key) | Đã thử đủ luồng bằng bộ đọc giả lập, xem mục 3 | Trước khi lên trang thật: nạp 1–2 ảnh/PDF có phụ phí trên máy có key, xem bước "Duyệt phụ phí" |
| **N55** | Ops nhập tay "Phí Trucking" vẫn không gỡ khóa "file ghi chưa gồm Trucking" | Giữ khóa (đúng D2(b)) | Nếu muốn gỡ: khi Ops nhập phí Trucking thì gỡ đúng khóa đó (đổi quy tắc chặn) |
| **N57** | Bảng ghi "đã gồm VAT" thì phí nhập tay được coi là đã gồm VAT | Không cộng VAT cho phí nhập tay, có ghi giả định | Xác nhận với K33; muốn luôn cộng VAT thì đổi một chỗ |
| N56 | Báo giá bằng USD có phí nhập tay thì bị khóa | Khóa, nói rõ lý do | Sau này quy đổi bằng tỷ giá FX đã lưu |
| N59 | Ghi nhớ hiện "VAT mặc định: Chưa rõ VAT" khi VAT đọc thẳng từ file | Vô hại, có từ trước | Sửa phần hiển thị khi tiện |
| N62 | Ba chỗ hiển thị nhỏ có từ trước (mục 4) | Ghi nhận | Làm khi tiện |
| N61 | Việc còn lại | Xem mục 5 | |

## 1. Đã làm (11 commit code + tài liệu, đều có test)

| Commit | Việc | Người dùng thấy gì |
|---|---|---|
| 396cc90 | **B4 Ghi nhớ đại lý** (D3a) | Lúc chốt duyệt có ô "Dùng câu trả lời này cho file sau của đại lý", mặc định bật. Duyệt xong, ghi nhớ của đại lý thành **Đang dùng** (bản Đang dùng cũ chuyển Lưu trữ). Bỏ chọn thì ghi nhớ ở Nháp như trước. Có ở cả Trợ lý và màn chi tiết |
| ce6abc5, 47ec466, 002f1e3 | **B3 Phí nhập tay** (D2b, D2.1, D2.2) | Khối "Phụ phí khác (nhập tay)" ở Tính giá nhanh và So sánh giá, tối đa 10 dòng. Mỗi dòng: tên, số tiền (đồng, chưa VAT), theo lô hoặc theo kg, "Giữ nguyên số (chi hộ)" (mặc định) hoặc "Cộng lời như cước". Mỗi phí là một dòng riêng trên phiếu, có ghi người nhập. Chỉ Quản trị và Ops thấy và nhập được (Sales bị máy chủ từ chối). Không gỡ khóa nào do file đặt ra |
| 9afd707 | Tài liệu | `docs/huong-dan/quan-tri/09-bao-gia.md` có mục "Phụ phí khác (nhập tay)"; `phan-quyen.md` thêm dòng quyền |
| da5fe89, c683a14 | **Phụ phí đọc từ ảnh/PDF** | Trước: mọi phụ phí AI đọc từ ảnh chỉ là lưu ý, không bao giờ cộng vào giá. Nay: dòng có **một mức thu rõ** (có thể kèm "tối thiểu"), ví dụ "Phụ thu hàng pin: 50.000đ/kg, tối thiểu 300.000đ", thành loại hàng **chờ duyệt**. Chưa duyệt thì chọn loại hàng đó bị khóa giá. Duyệt rồi thì cộng, có áp mức tối thiểu. Dòng có khoảng giá, %, "liên hệ", hoặc nhiều mức vẫn là lưu ý như cũ |
| 61c82b0 | Sửa lỗi nhỏ của B4 (em tự tìm ra khi rà lại) | Màn chi tiết: bỏ chọn ô ghi nhớ ở bảng này rồi mở bảng khác thì ô vẫn tắt. Nay mỗi bảng đều bắt đầu với ô bật (Trợ lý vốn đã đúng) |
| a2fa861 | Sửa lỗi của phần phụ phí ảnh làm tối nay (em tự tìm ra khi rà lại) | Ở So sánh giá, một mã loại hàng được áp cho mọi đại lý có mã đó. Phụ phí ảnh của đại lý nào cũng đánh mã IMG_FEE_1, 2…, nên chọn "Phụ thu hàng pin" của đại lý A thì đại lý B bị cộng phụ phí ảnh số 1 **của B** (có thể là phí khác hẳn). Nay mã gắn với đại lý + ảnh: B không bị cộng nhầm (B bị khóa giá vì không có loại hàng đó, như với file Excel). Có test So sánh giá trên SQLite |
| 97f6a6d | Sửa lỗi nhỏ của B3 (em tự tìm ra khi rà lại) | Máy chủ nhận tên phí chỉ gồm dấu cách, thành dòng phí không tên trên phiếu. Màn hình vốn đã chặn ("gõ tên phí"); nay máy chủ cũng trả lỗi "Tên phí không được để trống." nếu ai gọi thẳng API |
| 72fd4f4 | Sửa lỗi **đang có trên trang thật** | Ô "Lưu ý & Các khoản còn tính trong file" ở Tính giá nhanh ghi mọi phụ phí đã duyệt là "… (chưa rõ loại tiền)", vì API không gửi loại tiền. Nay ghi đúng "50.000 đ/kg", "25 USD" |

Đổi API, chỉ thêm trường mới, không bỏ trường nào:
- `manual_fees` (không bắt buộc) trong yêu cầu tính giá;
- `activate` (không bắt buộc) khi tạo ghi nhớ;
- `currency` trong `/catalog/excel-notes`.

Không đổi schema DB, gói phụ thuộc, Docker, CI.

## 2. Đã kiểm

**Test tự động.**
- Backend: tsc 0 lỗi. Chạy đủ bộ `npm test` + golden sau commit code cuối 97f6a6d: **280 + 12 + 159 + 149 = 600 qua, 0 lỗi, 0 bỏ qua; golden đạt hết**.
- Frontend: tsc 0 lỗi; vitest 99 file, 379/379; `next build` đạt. Chạy sau commit giao diện cuối 61c82b0.
- Cổng sạch trên bản sao mới của nhánh ở 4d3cf33 (cài lại từ đầu bằng `npm ci`): backend tsc, test, build đạt; frontend tsc, vitest 379/379, build đạt. Các test cần file bảng giá thật trong `tn/` được bỏ qua, như trên CI.

**Trên trình duyệt** (Chrome, localhost, dữ liệu giả), console và network sạch:
- **B3 Tính giá nhanh:** Alpha, 2 kg, VAT 8%, lời 20%; thêm Trucking 500.000 (chi hộ) và Fumi 10.000/kg (cộng lời). Vốn 1.190.700, giá bán 1.320.840, em đã tính tay khớp. Phiếu lưu đủ dòng. Trang khách ghi "Phí Trucking / Phí Fumi — Đã gồm trong cước", không lộ dòng nội bộ.
- **B3 So sánh giá:** Nhật, 5 kg, thêm Trucking 300.000. Có cảnh báo "giá cũ"; sau khi tính lại, mỗi lựa chọn tăng 324.000 (300.000 + VAT 8%). "Tạo phiếu" giữ đúng phí.
- **B3 Sales:** không thấy khối "Phụ phí khác", không có màn Tính giá nhanh.
- **B4 Trợ lý:** để ô ghi nhớ bật rồi chốt duyệt. Ghi nhớ Beta V2 thành Đang dùng.
- **B4 màn chi tiết:** bỏ chọn rồi chốt duyệt. Ghi nhớ Alpha V3 ở Nháp.
- **Phụ phí ảnh:** chạy đường nạp thật với bộ đọc AI giả lập (không gọi mạng), ảnh "Đại lý mẫu Gamma – Cambodia":
  - bước "Duyệt phụ phí" hiện "Phụ thu hàng pin" kèm câu gốc và nhãn ⚠ Cần kiểm số;
  - duyệt, chốt, áp dụng xong, ghi nhớ Gamma V1 thành Đang dùng;
  - Tính giá nhanh 2 kg: cước 250.000 + phụ thu pin **300.000** (áp mức tối thiểu, vì 50.000×2 thấp hơn), vốn 550.000, giá bán 660.000;
  - "Phụ phí vùng xa: 300 – 700.000đ" chưa duyệt vẫn nằm trong nhắc "CHƯA cộng vào giá".
- **Sau hai lần sửa a2fa861 và 61c82b0** (thêm 2 ảnh giả Thái Lan: Gamma có phụ thu pin 40.000đ/kg, Delta có phụ thu thực phẩm 20.000đ/kg):
  - màn chi tiết: bỏ chọn ô ghi nhớ ở bảng Delta, chuyển sang bảng Gamma thì ô đã bật lại;
  - duyệt và áp dụng cả hai bảng; So sánh giá Thái Lan 2 kg, chọn "Phụ thu hàng pin" của Gamma: Gamma 396.000 đ = (250.000 + 40.000 × 2) × 1,2; Delta bị khóa, **không** bị cộng phụ thu thực phẩm (trước khi sửa thì bị cộng).

**Quét thay đổi** 4ab8ca3..HEAD: không có khoá, mật khẩu hay token; không có tên đại lý thật, email, số điện thoại.

**Chưa kiểm:**
- AI thật đọc ảnh/PDF có phụ phí (N58).
- Đơn nhiều loại hàng (chưa làm).
- Trang thật (không lên).

## 3. Sự cố suýt xảy ra (N60), không gây hại

23:54 30/12, một script em viết để đặt mật khẩu thử cho DB mẫu đã tạo một file rỗng 0 byte trong worktree. Nguyên nhân: Prisma bỏ qua biến DATABASE_URL vì đường dẫn DB ghi cứng trong schema. Script lỗi trước khi ghi gì.

DB thật `mvp-v1/data/k33_pricing.db` vẫn giữ dấu giờ 21/12 22:21. Em đã kiểm nhiều lần trong đêm, lần cuối sau khi chạy luồng ảnh.

Em đã xoá file rỗng. Mọi script từ đó truyền đường dẫn DB mẫu tường minh và tự dừng nếu đường dẫn không phải DB mẫu.

## 4. Thấy trong lúc thử, có từ trước, chưa sửa (N62)

- **Màn duyệt phụ phí:** dòng tóm tắt "Số máy đọc được: 50.000 đ/kg" không ghi mức tối thiểu, với cả file Excel. Mức tối thiểu vẫn có trong câu gốc, và trong ô "Mức tối thiểu" khi mở sửa khoản đó.
- **Ô chọn "Loại hàng & phụ thu":** tên trang tính bị lặp hai lần, ví dụ "… — Ảnh · CAMBODIA (+50.000đ/kg) · Ảnh · CAMBODIA". Gặp với mọi file.
- **So sánh giá có chọn loại hàng:** đại lý không có loại hàng đó bị khóa giá (đúng), nhưng lý do ghi "Phụ thu cho loại hàng … chưa được duyệt", trong khi thật ra đại lý đó không có phụ thu này.

## 5. Còn lại (N61)

- **Đơn nhiều loại hàng:** phụ thu tính theo cân của phần hàng đó, trừ khi file ghi theo tổng cân lô (bạn đã chọn hướng, chưa làm).
- **B2 / B5:** chờ D1 / D4.
- **answer.docx:** thêm câu trả lời về phụ thu (em đã đề nghị, chưa làm).
- **N34:** chuyển repo GitHub sang Private.
- **Lên trang thật:** bạn bảo "lên đi" thì em gộp nhánh vào main. Nên làm lúc không ai dùng, và sau khi thử N58 với AI thật.
