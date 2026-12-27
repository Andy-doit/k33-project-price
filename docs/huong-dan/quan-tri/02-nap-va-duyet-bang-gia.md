# Nạp và duyệt bảng giá

Quản trị và Ops làm việc này. Sale không thấy các màn ở đây.

Một bảng giá chỉ được dùng để báo giá khi đã **trả lời hết câu hỏi** và bấm **Duyệt & áp dụng**.

## Bước 1. Nạp file

1. Vào **Trợ lý bảng giá** (hoặc bấm **Nạp bảng giá mới** ở thanh trên cùng).
2. Kéo thả file vào khung "Thả file bảng giá của đại lý vào đây", hoặc bấm **Chọn file**. Nhận Excel, CSV, PDF và ảnh. Chọn nhiều file một lúc được.
3. Khung **Tiến độ đọc file** ở góc dưới phải cho biết từng file: "Chờ đến lượt", "Đang đọc… N giây", "Xong: N giá". Trong lúc chờ có thể làm việc khác. File lớn mất khoảng một phút.
4. Nếu máy không nhận ra file của đại lý nào ("Không nhận ra đại lý từ tên file hay nội dung."), khung tiến độ hỏi **Đại lý của file …**. Chọn đại lý trong danh sách, hoặc chọn **Đại lý mới…** rồi gõ **Tên đại lý mới**, bấm đọc. Lần sau dùng đúng tên đó để máy nhớ câu trả lời cũ.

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

### Dòng "Đọc bởi"

| Chữ | Nghĩa |
|---|---|
| Đọc bởi: hệ thống. | Đọc bằng quy tắc |
| Đọc bởi: hệ thống (lúc đọc AI đang tắt hoặc chưa có Key nên AI chưa rà ghi chú). | Nên đọc ghi chú chân bảng bằng mắt, hoặc đọc lại bằng AI |
| Đọc bởi: hệ thống. File CSV chỉ có bảng số, không có ghi chú để AI rà. | Bình thường với CSV |
| Đọc bởi: hệ thống + AI. | Giá do hệ thống đọc; AI rà thêm ghi chú. "gợi ý N phụ phí (đang giữ, chưa tính vào giá)" |
| Đọc bởi: AI (file ảnh/PDF). | Giá do AI đọc từ ảnh: **đối chiếu từng số với file gốc** trước khi duyệt |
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

Chọn câu trả lời rồi bấm **Xác nhận và tiếp tục**. Nhiều gợi ý cùng lúc: **Xác nhận N/N câu**. Cũng gõ được câu trả lời bằng lời ("Gõ câu trả lời của đại lý"): máy đọc lại và ghi "Chưa lưu gì. Đúng thì bấm lưu; sai thì sửa lại câu."

- Chưa chắc thì chọn **Chưa rõ – hỏi đại lý**. Sheet đó **khóa báo giá** cho tới khi trả lời.
- Gợi ý ghi "tự điền theo lần trước" là câu trả lời lần trước của cùng đại lý (máy nhớ, không phải AI). Vẫn cần bấm xác nhận.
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

- Thẻ **Hệ thống tự ghi nhớ**: câu đã chốt của từng đại lý (PPXD, VAT, cách làm tròn…). File sau của cùng đại lý được điền sẵn theo đó.
- Thẻ **Hướng dẫn bạn tải lên**: tài liệu .md hoặc .txt hướng dẫn AI cách đọc bảng giá. Chỉ có tác dụng khi có AI Key; không tự điền giá, PPXD hay VAT.

![Hình 21. Ghi nhớ theo đại lý](../anh/21-ghi-nho.jpg)

*Hình 21. Những câu đã chốt của Đại lý mẫu Alpha.*

## Phiên bản & vùng giá

- Phần trên: mọi phiên bản (v1, v2…) của từng đại lý, trạng thái (**Đang áp dụng**, **Chờ hiệu lực**…), ngày hiệu lực, số dòng cước.
- Phần dưới: **Tra nước → zone**: nước nào thuộc vùng nào của hãng nào, lấy từ sheet Zone trong file.

![Hình 22. Phiên bản và bảng tra zone](../anh/22-phien-ban-vung.jpg)

*Hình 22. Các phiên bản và bảng tra nước thuộc vùng nào.*
