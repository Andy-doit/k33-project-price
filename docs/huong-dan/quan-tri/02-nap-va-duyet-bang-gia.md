# Nạp và duyệt bảng giá

Quản trị và Ops làm việc này. Sale không thấy các màn ở đây.

Một bảng giá chỉ được dùng để báo giá khi đã **trả lời hết câu hỏi** và bấm **Duyệt & áp dụng**.

## Bước 1. Nạp file

1. Vào **Trợ lý bảng giá** (hoặc bấm **Nạp bảng giá mới** ở thanh trên cùng).
2. Kéo thả file vào khung "Thả file bảng giá của đại lý vào đây", hoặc bấm **Chọn file**. Nhận Excel, CSV, PDF và ảnh. Chọn nhiều file một lúc được.
3. Khung **Tiến độ đọc file** ở góc dưới phải cho biết từng file: "Chờ đến lượt", "Đang đọc… N giây", "Xong: N giá". Trong lúc chờ có thể làm việc khác. File lớn mất khoảng một phút.
4. Nếu máy không nhận ra file của đại lý nào ("Không nhận ra đại lý từ tên file hay nội dung."), khung tiến độ hỏi **Đại lý của file …**. Chọn đại lý trong danh sách, hoặc chọn **Đại lý mới…** rồi gõ **Tên đại lý mới**, bấm đọc. Lần sau dùng đúng tên đó để máy dùng lại câu trả lời cũ (cần kích hoạt ghi nhớ của đại lý, xem [Ghi nhớ theo đại lý](#ghi-nhớ-theo-đại-lý)).

![Hình 11. Hỏi file thuộc đại lý nào](../anh/11-chon-dai-ly.jpg)

*Hình 11. Máy hỏi file thuộc đại lý nào.*

Đọc xong, file hiện ở mục **Bảng giá đang chờ duyệt**, kèm số giá đọc được và "Còn N câu hỏi".

![Hình 12. Hai file đã đọc xong](../anh/12-doc-xong.jpg)

*Hình 12. Hai file đã đọc xong, đang chờ duyệt.*

Các nhãn trong danh sách:

| Nhãn | Nghĩa |
|---|---|
| Chờ duyệt · còn N | Còn N việc (câu hỏi, chỗ cần xác nhận, phụ phí cần duyệt) |
| Đủ điều kiện duyệt | Đã xong, chờ bấm duyệt |
| Đã duyệt, chờ áp dụng | Đã duyệt với ngày áp dụng ở tương lai |
| Đang áp dụng | Đang dùng để báo giá |
| Chưa đọc được | Ảnh/PDF khi chưa có AI, hoặc file lỗi. File gốc vẫn còn, bấm **Đọc lại** |

Mục **Bảng giá sắp hết hạn** liệt kê bảng có ngày hết hạn sắp tới: "Xin đại lý file mới rồi thả vào ô ở trên." Bảng nào đã có bảng hẹn ngày của cùng đại lý áp dụng ngay hôm sau thì dòng đó ghi thêm "đã có bảng thay từ …" (bảng hẹn ngày tự thay khi tới ngày).

### Khung Tiến độ đọc file

Khung nằm ở góc dưới phải, hiện khi có file đang đọc hoặc vừa đọc xong. Mỗi file một dòng:

| Chữ | Nghĩa, cần làm gì |
|---|---|
| Chờ đến lượt | File đang xếp hàng, máy đọc lần lượt |
| Đang đọc… N giây | Đang đọc. File lớn mất khoảng một phút |
| Xong: N giá | Đã đọc xong. Bấm **Mở** để mở bảng đó |
| Chưa đọc được: ảnh/PDF cần AI | File gốc đã lưu. Bật AI hoặc nhập Key rồi bấm đọc lại (xem mục [Khi có AI](#khi-có-ai)) |
| Chưa biết file của đại lý nào | Chọn đại lý ngay trong khung (Hình 11) |
| Không đọc được file | Kèm lý do. Kiểm file (mở được bằng Excel không, có đúng loại file không) rồi nạp lại |

- Đọc xong, góc màn hình báo "Đã đọc xong …: N giá. Bấm "Mở" ở góc dưới phải để xem."
- Nút **Thu gọn** thu khung lại. Nút **Ẩn các file đã xong** (khi còn file đang đọc) hoặc **Đóng** (khi đã xong hết) bỏ các dòng đã xong.
- Đang được hỏi đại lý của file mà tải lại trang thì máy ghi "· tải lại trang nên phải chọn file lại": chọn đại lý rồi chọn lại đúng file đó.

### Nạp bằng nút "Nạp bảng giá mới"

Nút **Nạp bảng giá mới** ở thanh trên cùng mở khung nạp file bên phải, dùng được từ mọi màn.

![Hình 19. Khung Nạp bảng giá mới](../anh/19-nap-bang-gia-moi.jpg)

*Hình 19. Khung Nạp bảng giá mới khi chưa có AI Key: cảnh báo vàng, ô chọn đại lý, file đã chọn, nút Phân tích file. Khi AI đang bật, khung có thêm phần Model AI phân tích.*

1. **Nhà cung cấp (Đối tác)**:
   - Để **Tự động nhận diện (theo tên file hoặc tiêu đề sheet)** khi file Excel có tên đại lý.
   - Chọn đúng đại lý trong danh sách khi biết chắc. Ảnh và PDF thường **không tự nhận ra nhà cung cấp**: nên chọn đại lý; ảnh của đại lý khác thì nạp riêng.
   - Đại lý chưa có trong danh sách: chọn **Nhà cung cấp mới…** rồi gõ **Tên nhà cung cấp mới**. Lần sau dùng đúng tên này.
   - Mỗi lần mở khung, ô này trở về **Tự động nhận diện**, tránh lưu nhầm file sang đại lý của lần trước.
2. Kéo thả file vào khung "Kéo & thả một hoặc nhiều file vào đây", hoặc bấm vào khung để chọn từ máy (.xlsx, .csv, .pdf, .png, .jpg). Chọn nhiều file thì các file dùng chung lựa chọn đại lý ở trên. File của nhiều đại lý khác nhau thì để **Tự động nhận diện**.
3. **Model AI phân tích** (chỉ hiện khi AI đang bật): chọn model. Cạnh tên model có giá tham khảo mỗi 1 triệu token. Dòng chữ dưới cho biết dữ liệu nào ra ngoài:
   - File CSV: hệ thống tự đọc, nội dung **không gửi tới AI**.
   - File khác: nội dung được gửi tới nhà cung cấp AI của model đã chọn. AI đọc ghi chú và cấu trúc; **giá trong bảng Excel do hệ thống đọc trực tiếp**.
4. Bấm **Phân tích file** (hoặc **Phân tích N file**). Có thể đóng khung ngay: file vẫn đọc ngầm, tiến độ hiện ở góc dưới phải.

Chưa có AI Key hoặc AI đang tắt, khung hiện cảnh báo vàng: Excel/CSV vẫn đọc được bằng quy tắc nhưng chưa có AI đọc ghi chú; ảnh/PDF giữ file gốc ở trạng thái "Chờ AI đọc lại" (máy không tự đặt ra giá). Nút **Bật AI ngay tại đây** (Quản trị và Ops) hoặc **Nhập AI API Key ngay tại đây** (chỉ Quản trị), và **Mở trang Quản lý Key**.

Đọc xong, khung báo kết quả:
- "Đã đọc xong: tên file", tên **Đối tác**, số dòng cước (bao nhiêu dòng đã đủ thông tin, bao nhiêu dòng chưa rõ phụ phí nhiên liệu).
- Việc còn phải làm: "Bắt buộc trước khi chốt duyệt: N câu hỏi và N phụ phí cần kiểm." hoặc "Không còn việc bắt buộc. Bạn xem lại giá rồi chốt duyệt."
- **Mã kiểm tra (SHA-256)**: dấu vân tay của file, dùng để đối chiếu đúng file khi cần.
- Bấm **Xử lý tiếp →** để làm tiếp ở Trợ lý bảng giá.

Trường hợp đặc biệt:
- **File này đã có sẵn**: nội dung giống hệt một file đã nạp trước nên máy dùng lại bảng cũ, không tạo bảng mới. Nếu chọn đại lý khác với lần nạp trước, máy vẫn giữ đại lý cũ và báo rõ.
- **Chưa đọc được file vì thiếu/lỗi AI** (ảnh/PDF khi chưa có AI): file gốc đã lưu, không có dòng giá giả nào. Bấm **Cấp AI Key ngay**, hoặc **Tới bảng kiểm duyệt** để làm sau; khi đã có AI thì bấm **Cho AI đọc lại**.

Danh sách **File đang và vừa nạp** trong khung: file của lần nạp mới nhất có nhãn **Mới nạp**. Nút **Mở để duyệt** (bảng còn chờ duyệt), **Mở xem** (bảng đã duyệt, đã bị thay hoặc đã hủy), **Mở lại** (file của các lần nạp trước).

## Bước 2. Mở bảng, đọc tóm tắt

Bấm một bảng để mở. Phần **Tóm tắt bảng giá**: đọc được bao nhiêu giá, trong mấy sheet của đại lý nào, áp dụng từ ngày nào, khác bản cũ chỗ nào, ai đọc (hệ thống hay AI).

![Hình 13. Tóm tắt một bảng giá vừa đọc](../anh/13-hoi-dap-dau.jpg)

*Hình 13. Tóm tắt một bảng giá vừa đọc.*

Nút trên cùng:
- **Xem bảng giá**: các giá đã đọc.
- **Màn chi tiết**: mở **Kiểm duyệt (chi tiết)**.
- **Tải biên bản**: một file .md ghi máy/AI đã hỏi gì, trả lời gì, áp dụng gì và bảng All-in cuối cùng. Chỉ tải được khi đã xử lý hết mục "Trước khi duyệt còn".
- **Đọc lại bằng AI** (với Excel đọc bằng quy tắc, khi đã có AI): đọc lại toàn bộ. Câu đã trả lời, giá sửa tay và phụ phí đã duyệt được giữ nếu file vẫn đọc ra đúng số cũ. Mất 15 giây tới vài phút, đừng đóng trang.
- **Về danh sách**.

### Các khung khác trong bảng

| Khung | Khi nào hiện, làm gì |
|---|---|
| Ô vàng liệt kê sheet **đang khóa báo giá** | Sheet còn câu chưa rõ (VD PPXD, VAT chờ đại lý). Sheet đó chưa báo giá được cho tới khi trả lời |
| **Câu AI hỏi chưa trả lời (N)** | Bảng đã duyệt nhưng AI còn câu hỏi. "Bảng đã duyệt nhưng vẫn trả lời được. Câu trả lời được áp ngay vào bảng giá này." |
| **Điểm nên xem khác (N)** | Câu chung của cả file và của các sheet chỉ có phụ phí. Không bắt buộc để duyệt, nhưng nên xem trước khi báo giá |
| **Đã trả lời (N) · xem lại trước khi duyệt** | Các câu đã trả lời (người trả lời hoặc tự điền theo lần trước). Bấm để sửa, **Thôi, giữ như cũ** để bỏ sửa |
| "Việc làm ở màn chi tiết (cần bảng phụ phí để duyệt)" | Có việc chỉ làm được ở màn chi tiết. Bấm **Mở màn chi tiết** |

Sau khi duyệt, đầu bảng ghi một trong các câu:
- "Bảng giá này đang được dùng để báo giá." Bấm **Xem bảng giá đang dùng →** để xem.
- "Bảng giá này đang dùng để báo giá, trừ sheet … (đang khóa báo giá)." hoặc "Bảng đã áp dụng nhưng chưa báo giá được: sheet … đang khóa báo giá.": trả lời các câu còn mở của sheet đó.

Bảng chưa có giá:
- "Em chưa đọc được giá nào từ file này." hoặc "Lần đọc trước bị đứt giữa chừng, bảng này chưa có giá nào.": "File gốc vẫn còn. Bấm đọc lại để làm lại từ đầu." Bấm **Đọc lại** (hoặc **Cho AI đọc lại** với ảnh/PDF).
- Đọc lại bằng AI mất 15 giây tới vài phút ("AI đang đọc lại file, 15 giây tới vài phút. Đừng đóng trang."). Xong máy báo "AI đã đọc lại file, giữ N chỗ đã sửa / đã duyệt."; chỗ nào file đọc ra số khác thì máy báo để sửa lại.

### Dòng "Đọc bởi"

| Chữ | Nghĩa |
|---|---|
| Đọc bởi: hệ thống. | Đọc bằng quy tắc |
| Đọc bởi: hệ thống (lúc đọc AI đang tắt hoặc chưa có Key nên AI chưa rà ghi chú). | Nên đọc ghi chú chân bảng bằng mắt, hoặc đọc lại bằng AI |
| Đọc bởi: hệ thống. File CSV chỉ có bảng số, không có ghi chú để AI rà. | Bình thường với CSV |
| Đọc bởi: hệ thống + AI. | Giá do hệ thống đọc; AI rà thêm ghi chú. "gợi ý N phụ phí (đang giữ, chưa tính vào giá)" |
| Đọc bởi: AI (file ảnh/PDF). | Giá do AI đọc từ ảnh: **đối chiếu từng số với file gốc** trước khi duyệt. Phụ phí trên ảnh ghi một mức thu rõ (VD "Phụ thu hàng pin: 50.000đ/kg, tối thiểu 300.000đ") thành một **loại hàng & phụ thu** chờ duyệt: chưa duyệt thì chưa cộng vào giá; duyệt ở bước **Duyệt phụ phí** (màn chi tiết) thì Sale chọn được loại hàng đó khi báo giá. Dòng ghi khoảng giá, phần trăm hoặc "liên hệ" vẫn chỉ là lưu ý "chưa cộng" |
| Sheet …: AI chỉ đọc được bản rút gọn … CHƯA ĐỦ | Nên đọc lại file |
| Đã dùng ghi nhớ của đại lý (…) | Câu trả lời lần trước được điền sẵn |

### So với bản cũ

Tóm tắt ghi "N giá không đổi, N giá giảm, N giá tăng, N giá tăng từ X%, N dòng mới, N dòng không còn, N giá đổi loại tiền". Chưa có bản cũ: "Chưa có bản cũ cùng dịch vụ để so". Giá tăng mạnh nên hỏi lại đại lý trước khi duyệt.

### Bảng giá đọc từ file (bản nháp)

Bấm **Xem bảng giá**: "BẢN NHÁP · chưa dùng để báo giá". Cột **Vùng**, **Cân**, **Giá file**, **So bản cũ** ("Giá bản cũ: …"), **Ô gốc**. Ô **Tìm trong bảng**: "Tìm vùng, dịch vụ hoặc ô (vd. E20)".

### Cần xác nhận

Thẻ **Cần xác nhận** liệt kê ô giá lạ, VD cân nặng hơn mà giá thấp hơn ô trước ("Giá ô … (… kg)", "có thể là giá/kg"). Mỗi dòng: **Xem ô … trong bảng**, **Ô … đúng như file** (xác nhận). "Giá nào sai thì sửa ở màn chi tiết trước, rồi mới xác nhận." Nút chép câu hỏi để gửi đại lý ("Đã chép câu hỏi. Dán vào Zalo hoặc email gửi đại lý.").

### Cần hỏi đại lý

Câu nào chọn "Chưa rõ – hỏi đại lý" thì gom vào thẻ **Cần hỏi đại lý**, có **Đoạn chữ gửi đại lý** để chép ("Đã chép N câu, dán vào Zalo hoặc email gửi đại lý."). Khi đại lý trả lời, bấm **Sửa câu trả lời** ở sheet đó.

- Còn câu PPXD hoặc VAT chờ đại lý thì **chưa duyệt được** bảng.
- Câu tỷ giá chỉ sửa được trước khi duyệt.

### Phí vùng xa theo mã ZIP

Nếu file có danh sách mã ZIP vùng xa, thẻ **Phí vùng xa theo mã ZIP** gom các nhóm mã. Chọn nhóm rồi **Duyệt** hoặc **Giữ lại**. Nhóm "chưa đủ số tiền, chỉ giữ lại được" thì xử lý riêng ở màn chi tiết.

## Bước 3. Trả lời câu hỏi

Câu hỏi chia theo từng sheet, phần **Việc chung của file** ở đầu. Câu thường gặp:

- **Phụ phí xăng dầu (PPXD)**: đã gồm trong giá, hay cộng bao nhiêu %.
- **VAT**: đã gồm hay chưa, bao nhiêu %. File ghi rõ thì máy tự điền và để ở mục "Đã trả lời".
- **Làm tròn cân** từ 21 kg: lên 1 kg hay 0,5 kg.
- **Tỷ giá** khi giá ghi bằng USD (VD: 1 USD = 25.500 đ).
- **Ngày hiệu lực**.

![Hình 14. Câu hỏi của một sheet](../anh/14-cau-hoi.jpg)

*Hình 14. Câu hỏi của một sheet.*

Câu hỏi chia **Cần trả lời (N)**, **Chờ đại lý**, **Đã trả lời**. Với PPXD chọn **Đã gồm trong giá**, **Cộng thêm %** (gõ mức % đại lý báo, 0–100) hoặc **Chưa rõ – hỏi đại lý, giữ khóa**. Câu mức phí: nhập **Mức phí**, **Loại tiền**, **Đơn vị tính** (mỗi lô, mỗi kiện, mỗi kg). Câu tỷ giá: nhập số lớn hơn 0, VD 25.450. Câu chỉ hỏi những loại tiền chưa có tỷ giá chung: đã có tỷ giá chung cho một loại tiền (kể cả vừa nhập ở bảng khác) thì loại đó tự rời khỏi câu, ô đã gõ cho loại đó không được gửi đi.

Chọn câu trả lời rồi bấm **Xác nhận và tiếp tục**. Nhiều gợi ý cùng lúc: **Xác nhận N/N câu**. Không có lựa chọn nào đúng thì bấm **Không có lựa chọn đúng? Trả lời bằng lời**, gõ câu của đại lý vào ô "Gõ câu trả lời của đại lý" (VD "chưa gồm, cộng 8%" hoặc "50.000 đ mỗi kiện"), bấm **Xem em hiểu thế nào**. Máy ghi "Em hiểu: …" và "Chưa lưu gì. Đúng thì bấm lưu; sai thì sửa lại câu." Đúng thì bấm **Đúng, lưu**.

Câu ngày hiệu lực: bấm ngày máy gợi ý, hoặc **Chọn ngày khác**, chọn ngày rồi bấm **Lưu ngày** ("Đã ghi ngày hiệu lực …").

Câu về ô máy chưa đọc (ô tô vàng trong file gốc): nhìn kỹ hàng và cột của ô đó. Nếu đó là một mức giá (VD mức cân nhỏ nhất) thì chọn **cần dùng**, đừng bỏ qua.

- Chưa chắc thì chọn **Chưa rõ – hỏi đại lý**. Sheet đó **khóa báo giá** cho tới khi trả lời.
- Câu ghi "tự điền theo lần trước" là câu trả lời lần trước của cùng đại lý, lấy từ ghi nhớ đang dùng của đại lý đó (máy nhớ, không phải AI). Xem lại ở mục **Đã trả lời** trước khi duyệt.
- Gợi ý ghi **AI gợi ý** là AI đoán từ file. Kiểm rồi mới xác nhận.
- Số lạ so với thường lệ: máy hỏi "… Vẫn lưu số này?". Bấm **Vẫn lưu** nếu chắc.
- **Xem ô** để mở đúng ô trong file gốc. Danh sách ô của câu đổi sau khi máy đồng bộ lại thì máy tự chọn ô đầu còn trong danh sách.
- Câu đã trả lời ghi "Đang ghi: … · tên người trả lời. Chọn lại bên dưới để sửa."; câu máy tự điền theo file ghi "· hệ thống tự ghi". Ngày trong câu trả lời hiện kiểu Việt Nam, VD 01/01/2027.

![Hình 15. Đã chọn câu trả lời](../anh/15-tra-loi.jpg)

*Hình 15. Đã chọn câu trả lời: PPXD cộng 25%, làm tròn lên 1 kg.*

Trước khi duyệt, mở **Xem Basic All-in theo dịch vụ (giá vốn)**: mỗi mốc cân tính sẵn cước gốc + PPXD + phí bắt buộc + VAT = giá vốn trọn gói, chưa có lời. Cột **Tuyến / vùng**, **Cước gốc**, **Phí khác** ("Phí khác gồm: …"); "Chưa có phụ phí bắt buộc nào đã duyệt cho dịch vụ này." nếu chưa duyệt phụ phí nào.

![Hình 18. Bảng Basic All-in](../anh/18-basic-allin.jpg)

*Hình 18. Bảng Basic All-in để soát trước khi duyệt.*

## Bước 4. Duyệt

Chưa xong thì cuối trang có mục **Trước khi duyệt còn:** liệt kê từng việc, VD "Còn N câu hỏi chưa trả lời.", "Còn N chỗ chưa xác nhận…", "Còn N dòng chưa rõ PPXD và VAT…", hoặc "… đang khóa báo giá vì câu: …".

Hết việc thì bảng hiện **Đủ điều kiện duyệt**, kèm số "Dòng giá sẽ dùng để báo giá", "Phụ phí đã duyệt", "Khoản giữ lại, không dùng để báo giá".

1. **Áp dụng từ**: để trống là hôm nay. **Hết hạn**: để trống là dùng tới khi có bản mới.
2. **Bảng cũ của đại lý này**: thường chọn **Thay bảng cũ cùng dịch vụ**. Hai lựa chọn khác: **Thay mọi bảng của đại lý này**, **Giữ song song bảng cũ**.
3. Tích ô "Tôi đã kiểm tra và chịu trách nhiệm về bảng giá này."
4. Bấm **Duyệt & áp dụng**.

![Hình 16. Phần duyệt](../anh/16-duyet.jpg)

*Hình 16. Phần duyệt.*

Lưu ý khi duyệt:
- Ngày **Áp dụng từ** ở tương lai: bảng thành **Chờ hiệu lực**, tự dùng từ ngày đó. Bảng đang dùng được gắn ngày kết thúc ngay trước ngày đó. Tới ngày đó, báo giá mới lấy bảng mới (xem [Luồng 4](../luong-tong-quan.md#luồng-4-bảng-giá-mới-có-hiệu-lực-từ-một-ngày-ở-tương-lai)).
- Câu PPXD, VAT, tỷ giá **không sửa được sau khi duyệt**: muốn đổi phải tạo bản chỉnh sửa ở màn chi tiết rồi duyệt lại. Nếu đại lý sắp trả lời, nên chờ.
- Khoản giữ lại và phụ phí chưa duyệt không được cộng vào giá.
- Bảng đã duyệt vẫn trả lời được các câu còn mở. Câu trả lời được áp ngay vào bảng đó.
- Ô **Dùng câu trả lời này cho file sau của đại lý** (bật sẵn): duyệt xong, máy lưu ghi nhớ cho đại lý đó ở trạng thái **Đang dùng**, file sau của đại lý được điền sẵn câu trả lời. Bỏ chọn ô này thì ghi nhớ lưu ở dạng **Nháp, chưa dùng**; muốn dùng thì vào [Ghi nhớ theo đại lý](#ghi-nhớ-theo-đại-lý) bấm **Kích hoạt**.

![Hình 17. Bảng Chờ hiệu lực](../anh/17-cho-hieu-luc.jpg)

*Hình 17. Bảng có ngày áp dụng ở tương lai chuyển sang Chờ hiệu lực.*

## Khi có AI

Chưa có AI Key (hoặc AI đang tắt):
- Excel, CSV vẫn đọc được giá bằng quy tắc, ghi "Đọc bởi: hệ thống". Ghi chú trong file chưa được AI rà.
- Ảnh, PDF chưa có giá: "Ảnh và PDF cần AI để đọc…". File gốc đã lưu, không cần nạp lại. Máy không tự đặt ra giá.

Khi đã có AI: ở Trợ lý bảng giá có nút **Cho AI đọc cả N file** để đọc lại một lượt mọi file đang chờ (ảnh/PDF chưa có giá, Excel mới đọc bằng quy tắc). Máy đọc lần lượt, mỗi file khoảng 15 giây tới vài phút. Chỗ nào đọc ra số khác số cũ sẽ được báo để sửa lại.

## Kiểm duyệt (chi tiết)

Xem trang riêng: [Kiểm duyệt (chi tiết)](10-kiem-duyet-chi-tiet.md). Tóm tắt:

Dùng khi cần xem kỹ từng ô giá. Giá hiện dạng bảng: mỗi cột là một vùng (zone), mỗi dòng là một mốc cân.

- Bấm một ô để xem đúng chỗ đó trong file gốc hoặc sửa.
- Nền vàng: ô cần kiểm. Dấu "—": file không ghi giá.
- Ba bước trên cùng: **1. Duyệt phụ phí**, **2. Xem giá**, **3. Đưa vào dùng**.
- Bảng đang dùng muốn sửa: bấm **Tạo bản chỉnh sửa**. Máy tạo phiên bản mới, bản cũ giữ nguyên. File đã có bản sửa đang chờ duyệt thì nút ghi **Mở bản vN đang sửa** và mở bản đó, không tạo thêm bản thứ hai.

![Hình 20. Màn Kiểm duyệt](../anh/20-kiem-duyet.jpg)

*Hình 20. Màn Kiểm duyệt của một bảng giá đang dùng.*

## Ghi nhớ theo đại lý

Màn **Ghi nhớ theo đại lý** (nhóm VẬN HÀNH) có hai thẻ: **Hệ thống tự ghi nhớ** và **Hướng dẫn bạn tải lên**.

### Thẻ Hệ thống tự ghi nhớ

Mỗi lần duyệt một bảng giá (**Duyệt & áp dụng** ở Trợ lý, hoặc **Chốt duyệt bảng giá** ở màn chi tiết), máy lưu một **ghi nhớ** cho đại lý đó: các câu đã chốt (PPXD, VAT, làm tròn cân, hệ số DIM, tỷ giá…), quy tắc của từng sheet và các phụ phí đã duyệt.

> **Quan trọng:** lúc duyệt có ô **Dùng câu trả lời này cho file sau của đại lý**, bật sẵn. Để bật thì ghi nhớ mới ở trạng thái **Đang dùng** ngay. Bỏ chọn thì ghi nhớ ở trạng thái **Nháp, chưa dùng**: file sau của đại lý chỉ được điền sẵn khi có người vào màn này, xem lại rồi bấm **Kích hoạt**.

| Trạng thái | Nghĩa |
|---|---|
| Nháp, chưa dùng | Lưu lúc duyệt mà bỏ chọn ô "Dùng câu trả lời này cho file sau". Chưa điền sẵn cho file nào |
| Đang dùng | File sau của đại lý này được điền sẵn theo ghi nhớ này. Mỗi đại lý chỉ có một ghi nhớ đang dùng: kích hoạt bản mới thì bản đang dùng tự chuyển sang **Đã lưu trữ** |
| Đã lưu trữ | Tạm ngừng dùng. Bấm **Kích hoạt** để dùng lại |

**Đại lý gửi nhiều file** (VD bảng HCM và bảng HN riêng, hoặc ảnh từng nước): duyệt file sau với ô ghi nhớ bật thì ghi nhớ mới **gộp**. Sheet có trong file vừa duyệt lấy theo file đó; sheet không có thì giữ câu trả lời của ghi nhớ trước, và ở bảng **Quy tắc từng Sheet** ghi "Giữ từ bản …". Bản **Nháp** bấm **Kích hoạt** sau cũng gộp như vậy; riêng bản Nháp tạo trước bản đang dùng thì máy không cho kích hoạt, vì sẽ đè câu trả lời mới hơn. Bản **Đã lưu trữ** bấm **Kích hoạt** lại thì dùng đúng bản đó, không gộp.

Khi đại lý đã có ghi nhớ **Đang dùng**, nạp file mới của đại lý đó thì:
- Câu nào trùng khít câu đã chốt (cùng câu hỏi, cùng lựa chọn) được trả lời sẵn, ghi "· tự điền theo lần trước". Các câu này nằm ở mục **Đã trả lời**: xem lại, sửa nếu đại lý đã đổi cách tính.
- Phần tóm tắt ghi "Đã dùng ghi nhớ của đại lý (…)".
- Câu khác đi so với lần trước vẫn phải trả lời như thường.

Cách xem một ghi nhớ: bấm ghi nhớ ở cột trái. Mỗi dòng ghi mã ghi nhớ (VD SKILL_…_V2, số cuối là phiên bản), tên đại lý, trạng thái, số sheet, số phụ phí, số câu hỏi-đáp đã nhớ và số lần đã tự áp dụng. Bên phải có ba cách xem:
- **Tóm tắt trực quan**: ô **PPXD mặc định**, **VAT mặc định**, **Tiền tệ / DIM**, **Số lần tự áp dụng** (số file đã được điền sẵn theo ghi nhớ này); bảng **Quy tắc từng Sheet** (cột Sheet, Hãng, PPXD, VAT); danh sách **Quy tắc đã hỏi-đáp & nhớ**, mỗi câu ghi "✓ Đã chốt: …".
- **Markdown (.md)** và **JSON (.json)**: nội dung dạng chữ, bấm **Copy** để chép.

Các nút ở đầu phần chi tiết:
- **Tải .md**, **Tải .json**: tải ghi nhớ về máy (tài liệu nội bộ, không gửi khách).
- **Kích hoạt** / **Lưu trữ**: bật hoặc tạm ngừng dùng ghi nhớ.
- Biểu tượng thùng rác (**Xóa ghi nhớ này**): máy hỏi lại "Xóa hẳn ghi nhớ …? Xóa rồi không khôi phục được." Chỉ muốn tạm ngừng thì bấm **Lưu trữ**.

Khi nào nên **Lưu trữ**: đại lý đổi cách tính (VD trước cộng PPXD riêng, nay đã gồm trong giá). Nếu để ghi nhớ cũ đang dùng, file sau sẽ được điền sẵn theo cách cũ.

![Hình 21. Ghi nhớ theo đại lý](../anh/21-ghi-nho.jpg)

*Hình 21. Ghi nhớ bản 2 của Đại lý mẫu Alpha đã được kích hoạt (Đang dùng); các ghi nhớ khác còn Nháp, chưa dùng.*

### Thẻ Hướng dẫn bạn tải lên

Dùng khi muốn dặn AI cách đọc bảng giá của một đại lý (thuật ngữ riêng, cách trình bày, chỗ cần hỏi lại). Tài liệu **không tự điền giá, PPXD hay VAT**, và chỉ có tác dụng khi đã có AI Key.

1. Ở ô **Dùng cho**, chọn **Dùng chung cho mọi nhà cung cấp** hoặc **Một nhà cung cấp** (chọn đại lý trong danh sách, hoặc **Nhà cung cấp mới…** rồi gõ tên).
2. Bấm **Tải tài liệu (.md, .txt)** và chọn file. Chỉ nhận file .md hoặc .txt, dài tối đa 200.000 ký tự.
3. Xem ô **Tóm tắt gửi cho AI** (tối đa 4.000 ký tự). Đây là phần thật sự được gửi cho AI:
   - Tài liệu ngắn: máy chép nguyên văn vào ô tóm tắt. Đọc lại rồi bấm **Bật dùng**.
   - Tài liệu dài: tự viết tóm tắt, hoặc bấm **Nhờ AI tóm tắt**. Máy hỏi lại trước khi gửi nội dung tài liệu ra nhà cung cấp AI: "Đừng gửi nếu tài liệu có thông tin không được đưa ra ngoài." AI gợi ý xong thì đọc, sửa nếu cần, rồi bấm **Bật dùng**.
4. Muốn sửa tóm tắt đang dùng: sửa trong ô rồi bấm **Lưu thay đổi**.

Lưu ý:
- Tài liệu chỉ lưu trong hệ thống. Nội dung chỉ ra ngoài khi bấm **Nhờ AI tóm tắt**, hoặc khi AI đọc file Excel (lúc đó chỉ gửi **bản tóm tắt đã bật**).
- Tổng các tóm tắt đang dùng (dùng chung + của một đại lý) tối đa 8.000 ký tự. Vượt thì máy báo "Vượt sức chứa gửi AI…": rút ngắn tóm tắt hoặc tắt bớt tài liệu.
- Tải lại tài liệu cùng tên thì thành bản mới (bản 2, bản 3…). Bật bản mới thì bản cũ cùng tên tự tắt.
- Trạng thái: **Nháp** (chưa bật), **Đang dùng**, **Đã tắt**. Bấm **Tắt** để ngừng dùng. Chỉ tài liệu nháp hoặc đã tắt mới **Xóa** được (xóa hẳn).

![Hình 24. Tài liệu hướng dẫn AI](../anh/24-tai-lieu-huong-dan.jpg)

*Hình 24. Một tài liệu hướng dẫn dùng chung cho mọi đại lý, đang dùng (tài liệu ngắn nên tóm tắt là nguyên văn).*

## Phiên bản & vùng giá

- Phần trên: mọi phiên bản (v1, v2…) của từng đại lý, trạng thái (**Đang áp dụng**, **Chờ hiệu lực**…), ngày hiệu lực, số dòng cước.
- Phần dưới: **Tra nước → zone**: nước nào thuộc vùng nào của hãng nào, lấy từ sheet Zone trong file.

![Hình 22. Phiên bản và bảng tra zone](../anh/22-phien-ban-vung.jpg)

*Hình 22. Các phiên bản và bảng tra nước thuộc vùng nào.*
