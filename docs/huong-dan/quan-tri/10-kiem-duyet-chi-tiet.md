# Kiểm duyệt (chi tiết)

Màn **Kiểm duyệt (chi tiết)** (nhóm VẬN HÀNH): "Kiểm tra giá đọc từ file của nhà cung cấp trước khi dùng để báo giá." Quản trị và Ops dùng khi Trợ lý bảng giá không đủ: xem từng ô giá, sửa giá, duyệt phụ phí, sửa bảng đang dùng.

Mở từ Trợ lý bảng giá (nút **Màn chi tiết**) hoặc từ menu, rồi **Chọn bảng giá** ở đầu màn.

![Hình 20. Màn Kiểm duyệt](../anh/20-kiem-duyet.jpg)

*Hình 20. Màn Kiểm duyệt của một bảng giá đang dùng.*

## Đầu màn

- **Các bước xử lý bảng giá**: **1. Duyệt phụ phí** → **2. Xem giá** → **3. Đưa vào dùng**.
- Dòng việc còn lại: "N câu hỏi và N phụ phí cần duyệt", nút **Trả lời ở Trợ lý →** và **Duyệt phụ phí →**.
- Ai đọc file: "Đọc bằng quy tắc, chưa có AI đọc ghi chú" thì đối chiếu ghi chú chân bảng bằng mắt. Có AI thì bấm **Đọc lại bằng AI** (hoặc **Bật AI**, **Cấp AI Key**).
- **Đọc lại file**: đọc lại từ file gốc. Câu đã trả lời, giá sửa tay và phụ phí đã duyệt được giữ nếu file vẫn đọc ra đúng số cũ.
- Bảng đang dùng hoặc đã duyệt thì khóa sửa: bấm **Tạo bản chỉnh sửa (vN)**. Máy tạo phiên bản mới để sửa; bản đang dùng giữ nguyên tới khi bản mới được áp dụng.
- "Bản này được đọc bằng bộ đọc cũ.": bấm **Tạo bản chỉnh sửa** rồi **Đọc lại file**.

## Bước 1. Duyệt phụ phí

Mỗi sheet có các nhóm: **Phụ phí bắt buộc**, **Phụ thu mặt hàng**, **Vùng xa**, **Chính sách / Điều khoản**, **Đặc thù CBM / Pallet**, **Phụ phí nhập khẩu**, **Miễn trừ**, **Giới hạn**, **Quy tắc chưa tự tính**.

- Xem từng khoản, đối chiếu số tiền với file rồi bấm **Duyệt**, hoặc **Giữ lại** nếu không nhận (VD: loại hàng công ty không gửi).
- Khoản "Chưa duyệt · chưa tính vào giá" **không được cộng vào giá**.
- Nhiều khoản cùng lúc: **Duyệt / giữ nhiều khoản (N)**. Máy hỏi lại: "… Hãy chắc bạn đã đọc hết các dòng đang hiện."
- Ô tìm: "Tìm mặt hàng, điều khoản (VD: Thuốc Tây, Sơn Gel, đền bù)…".
- Xong: "Phụ phí bắt buộc: đã xong." / "Bước 1 đã xong".
- Bảng đang dùng vẫn duyệt được các khoản này ngay, không cần tạo bản mới.

## Bước 2. Xem giá

### Thẻ sheet

**Trang tính trong file**: mỗi sheet một thẻ. Thẻ có chữ "cần kiểm" là sheet có ô cần kiểm hoặc việc phải xử lý. Loại sheet: **Bảng cước**, **Bảng phụ phí**, **Mã vùng xa (ZIP)**, **Mã vùng / Quốc gia**, **Chính sách / Quy định**.

### Bảng giá dạng lưới

Mỗi cột là một vùng (zone), mỗi dòng là một mốc cân.

| Thấy | Nghĩa |
|---|---|
| Nền vàng | Ô cần kiểm. Bấm ô để xem lý do |
| "—" | File không ghi giá |
| **Giá cả kiện** | Trả một lần cho cả lô, tính theo mốc cân |
| **Giá theo kg** | Đơn giá một kg × số kg |
| **Cộng thêm theo nấc cân** | Cộng vào giá nấc đầu cho mỗi nấc tiếp theo |
| **Giá theo khối (CBM)** | Đơn giá một mét khối |
| ⚠ cạnh mốc cân | File không nói giá áp đến cân nào; cân sau mốc đó chưa báo được |
| ▲ / ▼ | Giá tăng / giảm so với bản trước |

Phía trên lưới máy liệt kê các điểm lạ: khoảng hở mốc cân (cân giữa hai mốc bị chặn báo giá), chỗ cân nặng hơn mà rẻ hơn, giá nhảy bậc bất thường, mốc cân chồng nhau, giá chưa ghi là tiền gì, hệ số DIM chưa rõ (tạm chia 5000), chưa biết PPXD/VAT đã gồm hay chưa.

**So với bản trước**: "So với bản 1: N giá tăng, N giá giảm, N dòng mới, N không đổi." Rê chuột vào dòng này để xem mã bảng.

### Danh sách dòng

| Cột | Có gì |
|---|---|
| Tuyến & Dịch Vụ (Theo Excel) | Tên trong file |
| Mức Cân, Cước Gốc, Đơn Vị | "Theo mốc" hoặc "/kg" |
| All-In (Lần 1) | Giá trọn gói máy tính thử. "Chờ % PPXD" nếu chưa biết PPXD |
| So Bản Cũ | **Mới**, **Không đổi**, tăng, giảm |
| Vị Trí File | Bấm để soi lưới Excel gốc quanh ô |
| Kiểm Tra, Thao Tác | Sửa, **Xem lịch sử chỉnh sửa** |

- **Lọc dòng giá**: **Mọi dòng**, **Chỉ dòng cần kiểm**, **Chỉ dòng đạt**, **Chỉ dòng lỗi**. **Tìm trong bảng giá**: "Tìm dịch vụ, tuyến…".
- **Đổi nhanh PPXD**: chọn dòng (hoặc **Chọn tất cả dòng trên trang này**), đặt tỷ lệ % PPXD / % VAT hàng loạt ("Đã cập nhật hàng loạt N dòng…"). Nhập % dạng 18 hoặc 8,5.
- Sửa một ô: cửa sổ **Đối Chiếu Lưới Excel Gốc ↔ Dữ Liệu Bóc Tách** (với ảnh: **Đối chiếu ảnh gốc ↔ giá đọc được**), chọn trạng thái PPXD và VAT (**Đã gồm / Chưa gồm / Chưa rõ**; còn dòng "Chưa rõ" thì bảng chưa duyệt được), sửa cước gốc, bấm **Lưu Thay Đổi** ("Đã lưu chỉnh sửa và ghi nhận lịch sử."). Số lệch xa giá cũ thì máy hỏi "Vẫn lưu số này?".

### Mục "Cần kiểm tra"

Danh sách điểm máy thấy lạ, chia **Phải xử lý trước khi chốt duyệt**, **Nên kiểm tra**, **Chỉ để biết**. Mỗi điểm ghi **Làm gì:** và nút **Xem trong file gốc**. Ví dụ:

| Điểm | Làm gì (theo app) |
|---|---|
| Giá không ghi loại tiền | Hỏi nhà cung cấp là USD hay VND, trả lời ở Trợ lý bảng giá |
| Thiếu giá cho một khoảng cân | Khoảng hở từ 20 kg trở lên: trả lời câu "làm tròn thế nào" ở Trợ lý, chọn làm tròn lên 1 kg. Khoảng hở dưới 20 kg không có câu đó: hỏi hãng cân lẻ tính theo mốc nào rồi sửa giá, hoặc trả lời câu AI hỏi về cách làm tròn nếu Trợ lý có. Không nhận cân đó thì bấm **Đúng rồi** |
| Một mức cân có hai giá | Máy lấy dòng nhẹ hơn; sửa nếu hãng muốn dòng nặng hơn |
| Cân nặng hơn mà giá rẻ hơn | So với file gốc; file sai thì hỏi hãng rồi sửa ô giá |
| Không rõ hệ số DIM | Chọn hệ số của hãng ở Trợ lý. Đang tạm chia 5000 |
| Tuyến đang tạm ngưng (OFF) | Không cần sửa; báo giá tuyến này bị chặn |
| Ô công thức chưa có kết quả | Mở file bằng Excel, lưu lại rồi nạp lại |
| Ô giá đứng một mình | Mở file gốc xem đây là giá cước hay khoản phí, rồi trả lời ở Trợ lý. Là phí thì chọn "bỏ khỏi bảng giá" |
| Bảng ghi ngày áp dụng đã cũ | Hỏi hãng bảng này còn dùng không |
| Câu về VAT trong file bị cụt | Hỏi hãng nội dung đầy đủ. Máy đang tạm tính là chưa gồm VAT |
| Tỷ giá không ghi loại ngoại tệ | Chọn đúng loại tiền (VD CAD hay USD) ở Trợ lý |
| Phụ phí hở đúng mốc ranh giới | Hỏi hãng đúng mốc đó tính theo mức nào |
| Một số nước chưa có giá | Không cần sửa nếu không gửi tới các nước đó |
| Giá nhảy bậc khi qua mốc cân | Chỉ để biết. Máy báo đúng như bảng |
| Giá viết bằng chữ "/kg" | Chỉ để biết. Máy đã đọc thành giá theo kg |
| Ảnh hoặc khung chữ hệ thống không đọc | Tải file gốc, mở sheet đó xem có phụ phí hay mã vùng cần nhớ không |
| Ô trong file CSV không đọc thành giá | Xem các dòng được nêu. Là giá thật (VD "Liên hệ") thì hỏi hãng, sửa file rồi nạp lại; không phải giá thì bấm **Đúng rồi** |
| Ô gộp để trống | Chỉ để biết. Máy không tự điền giá |

Cách xử lý từng điểm:
- Đầu mục ghi "Còn N chỗ cần xem, đã xong N. Bấm một dòng để biết phải làm gì." Bấm một dòng để mở ra lời khuyên và các nút.
- **Đúng rồi ✓**: đánh dấu đã kiểm, số trong file là đúng. Điểm đó chuyển sang nhóm đã xong; bấm **Xem N chỗ đã xong** rồi **Hoàn tác** nếu bấm nhầm.
- **Mở trong bảng giá →**: nhảy tới đúng ô trong lưới giá để sửa. **Trả lời câu hỏi ở Trợ lý →**: điểm cần trả lời bằng câu hỏi ở Trợ lý bảng giá; trả lời xong điểm ghi "đã trả lời ở Trợ lý".
- Bảng đã duyệt và đang dùng: "Bảng này đã duyệt và đang dùng, còn N lưu ý chưa ai đánh dấu đã kiểm." Cần sửa thì bấm **Tạo bản chỉnh sửa để xử lý**, sửa trên bản đó rồi duyệt lại.

### Tra file gốc

Nút **Tra file gốc** ở đầu màn mở khung tìm chữ trong file đại lý gửi, dùng khi cần xem ghi chú, điều khoản hay một mã vùng nằm ở đâu.

1. Gõ chữ cần tìm (VD: container, phí phát, tên một vùng). Chọn sheet hoặc để **Mọi sheet**.
2. Kết quả liệt kê **Sheet · dòng** chứa đủ các từ đã gõ. Bấm một kết quả để mở sheet tại dòng đó và xem các dòng xung quanh. **← Trước** / **Sau →** để chuyển trang.
3. "Không dòng nào chứa đủ các từ này.": bớt từ, hoặc chọn **Mọi sheet**. **Bỏ từ khóa** để xóa ô tìm.

File lớn có thể mất vài giây để đọc ("Đang đọc file gốc…").

### Cửa sổ sửa một ô cước

Bấm **Sửa** ở một dòng (hoặc bấm một ô trong lưới) để mở cửa sổ **Chỉnh Sửa Ô Cước**:

- Bên trái là file gốc quanh ô đó: thẻ **Ô Excel** (**Lưới Excel thật quanh ô**, "Chữ gốc ô …") hoặc **Ảnh / AI OCR** với file ảnh/PDF (**Ảnh bảng giá gốc**, **Chữ AI đọc trên ảnh**; nút **Phóng to ảnh gốc** / **Thu nhỏ ảnh gốc**). Không mở được ảnh thì bấm **Tải file gốc**.
- **Vì sao ô này cần kiểm**: lý do máy đánh dấu ô.
- **Hệ thống đọc (Cước gốc)** và **Giá All-In dự kiến (Lần 1)**: số máy đọc và giá trọn gói tính thử.
- **Phụ phí xăng dầu (PPXD)**: **Đã gồm PPXD**, **Chưa gồm PPXD (cộng thêm %)** (gõ **Tỷ lệ % PPXD áp dụng**, VD 8 hoặc 10), hoặc **Chưa rõ PPXD — bảng chưa duyệt được**. **Thuế GTGT (VAT)** chọn tương tự (**Đã gồm VAT**, **Chưa gồm VAT (cộng thêm %)**, **Chưa rõ VAT — bảng chưa duyệt được**).
- **Ghi Chú Kiểm Duyệt**: ghi lý do sửa (VD "đại lý xác nhận qua Zalo ngày …").
- Bấm **Lưu Thay Đổi**. Lịch sử sửa của ô xem ở **Xem lịch sử chỉnh sửa**; ô chưa sửa lần nào ghi "Ô cước này chưa có chỉnh sửa thủ công nào (giữ nguyên 100% giá trị bóc tách từ file)."

## Bước 3. Đưa vào dùng

Ở màn chi tiết, duyệt có **hai nút**:

1. **Chốt duyệt bảng giá**: kiểm **Áp dụng từ**, **Hết hạn** ("Để trống nếu áp dụng đến khi có bản mới"), **Chế độ cập nhật khi duyệt** (**Thay bảng cũ cùng dịch vụ** / **Thay mọi bảng của đại lý này** / **Giữ song song bảng giá cũ**), gõ tên người duyệt, tích cam kết, bấm. "Chốt xong, bán hàng vẫn chưa thấy. Còn một nút "Áp dụng" ở bước sau."
2. **Áp dụng bảng giá**: gõ tên người áp dụng, **Xác nhận Kích hoạt**. Lúc này Sale mới thấy giá.

Trước khi áp dụng, máy cho xem bảng nào **Sẽ ngừng dùng** và bảng nào **Vẫn áp dụng (khác dịch vụ)**.

Ở Trợ lý bảng giá, nút **Duyệt & áp dụng** làm cả hai bước một lần.

Không dùng bảng này: **Hủy bảng giá này?** → **Xác nhận**.

## Phụ phí xăng dầu theo đại lý (màn Phiên bản & vùng giá)

Cuối màn **Phiên bản & vùng giá** có bảng quy tắc PPXD theo đại lý, dùng khi đại lý báo % PPXD riêng (qua Zalo, email, công văn), không ghi trong file.

1. Điền **Đối tác**, **Tuyến phạm vi**, **Mã dịch vụ (nếu riêng)**, **Account (nếu có)**, **Tỷ lệ % PPXD**, **Hiệu lực từ**, **Hết hạn (tùy chọn)**, **Kênh xác nhận** (Zalo đối tác, Email thông báo, File bảng giá gốc, Công văn / Thông báo), căn cứ, **Quan hệ khi trùng** (Thay mức cũ / Cộng thêm vào mức cũ / Dùng riêng, không gộp / Chưa rõ, tạm giữ nếu trùng).
2. Bấm **Tạo (chờ duyệt)**. Quy tắc đi qua các trạng thái **Chờ duyệt** → **Đã duyệt, chờ kích hoạt** → **Đang kích hoạt**; có thể **Tạm giữ**; bị thay thì **Đã thay thế**.

Bảng **Tra nước → zone** ở cùng màn: tìm tên nước (VD: Australia, France), lọc theo hãng; cột **Đại lý**, **Hãng**, **Dịch vụ**, **Nước / vùng lãnh thổ**, **Mã nước**, **Sheet nguồn**; "Không phục vụ" là tuyến hãng không đi.
