# Khi được xem giá vốn

Quản trị tích **Xem giá vốn** cho tài khoản của bạn thì có thêm:

- Ở **So sánh giá**: tích ô **Hiện thông tin nội bộ (đại lý, giá mua, ô trong file) — không đưa cho khách xem** để thấy cột **Đại lý**, **Cước gốc**, **Giá mua** và ô gốc trong file. Bỏ tích trước khi cho khách xem màn hình.
- Màn **Bảng giá đang dùng** và **Tính giá nhanh**.
- Báo giá thấp hơn mức lời của khách được: ô Biên lãi chỉ cảnh báo "— bạn đang chọn thấp hơn mức này." và tính theo số bạn chọn.
- Chuông báo bảng giá hết hạn ghi rõ tên đại lý.
- Tính thử trên bảng **chưa duyệt** ở Tính giá nhanh (phiếu ghi **BẢN TÍNH THỬ NỘI BỘ**, "Không gửi khách").

Quyền bị tắt khi đang mở màn có giá vốn: màn báo "Màn này có giá vốn và tên nhà cung cấp. Nhờ Quản trị bật quyền xem giá vốn cho tài khoản của bạn." Tải lại trang để menu cập nhật.

**Giữ kín giá vốn và tên đại lý.** Không chép những cột này vào tin gửi khách. Nút **Copy** và link gửi khách không chứa giá mua hay tên đại lý.

## Bảng giá đang dùng

"Đơn giá trọn gói (gồm PPXD + VAT) của các bảng giá đang áp dụng, theo tuyến và mức cân."

![Hình 23. Bảng giá đang dùng](../anh/23-bang-gia-dang-dung.jpg)

*Hình 23. Bảng giá đang dùng.*

| Cột | Có gì |
|---|---|
| Đối Tác | Đại lý |
| Tuyến | Nơi hàng đi tới |
| Dịch Vụ / Vùng | Dịch vụ, vùng (zone) |
| Mức Cân | Mốc cân, "Theo mốc" hay theo kg |
| Cước Gốc | Giá trong file |
| PPXD | Đã gồm, hay cộng bao nhiêu % |
| Đơn giá trọn gói | "Giá gốc + PPXD + VAT. Chưa gồm phí cố định theo lô (phí giao, chứng từ…)". Ô **Tạm khóa** khi chưa đủ thông tin (VD: "Chưa rõ VAT", "Thiếu % VAT") |
| Đơn Vị | đ hoặc ngoại tệ |
| Vị Trí File | Sheet, ô gốc |
| Thao Tác | **Tính giá**: mở Tính giá nhanh với dòng đó |

- **Tìm trong bảng giá**: "Tìm đối tác, dịch vụ, vùng..."
- Mỗi trang 100 dòng; bấm **Trang trước** / **Trang sau** để xem tiếp.
- **Xem phí giao nội địa**: phí giao trong nước được tách khỏi bảng cước. **Quay lại bảng cước** để về.
- **Xuất Excel (.csv)**: chọn **Biên lãi khi xuất bảng giá**: **Giá vốn (0%)**, **Xuất B2B (+8%)**, **Xuất Khách lẻ (+15%)**. File có cả cột Giá bán theo % đã chọn. File có giá vốn: chỉ dùng nội bộ.

## Tính giá nhanh

"Tính chi tiết một dịch vụ: giá mua, giá vốn trọn gói và giá bán, rồi lưu phiếu báo giá."

![Hình 31. Tính giá nhanh](../anh/31-tinh-gia-nhanh.jpg)

*Hình 31. Kết quả Tính giá nhanh (Sale được xem giá vốn, tuyến Đa vùng).*

1. **Nguồn giá**: **Bảng giá đang áp dụng** (mặc định), hoặc một bảng chưa duyệt để tính thử. Phiếu tính thử là **bản tính thử nội bộ**: "Đây là bản tính thử từ bảng giá chưa duyệt, không gửi khách được."
2. **Tìm nhanh dịch vụ**: gõ lọc (VD: DHL, Tài liệu), hoặc hỏi "3 đại lý giá tốt nhất đi Mỹ 5kg" rồi bấm **Quy tắc** hoặc **AI lọc** (khi có AI).
3. Chọn **Tuyến** rồi chọn dịch vụ. Mỗi dịch vụ ghi "Gốc: …", và **Đủ ALL-IN** hoặc **Tạm khóa ALL-IN**. Tuyến **Đa vùng (Zone)** thì phải chọn đúng vùng của nước nhận; chưa biết vùng nào thì làm theo gợi ý dưới ô: "Chưa biết nước thuộc vùng nào: gõ nước ở So sánh giá, máy tự chọn vùng."
   Đại lý của dịch vụ đang chọn còn bảng chưa áp dụng (chờ duyệt, đã duyệt chờ kích hoạt, chờ hiệu lực) thì dưới ô có khung vàng: "Đại lý này còn bảng giá chưa áp dụng: bản N (…). Giá ở đây đang tính theo bảng đang áp dụng." Bấm **Tính thử bản N** để chuyển **Nguồn giá** sang bảng đó; phiếu lúc đó là bản tính thử nội bộ.
4. Điền **Thông Số Lô Hàng Báo Giá**: khách, ngày gửi, cân, kích thước (Chiều dài, Chiều rộng, Chiều cao), số kiện (1 đến 1000), mã bưu chính (VD: 01002), loại hàng, biên lãi.
5. Bấm **Tính giá & lưu phiếu**.

Kết quả đi theo ba bước:
- **Cấp 1: Cước Gốc**: giá trong file của đại lý.
- **Cấp 2: ALL-IN Chuẩn**: cước gốc cộng PPXD.
- **Giá Bán (+N%)**: giá vốn (ALL-IN chuẩn cộng VAT) cộng mức lời.

Ô giá ghi **Tạm khóa** thì bấm **Xem lý do khóa** ngay dưới ô: màn chuyển tới khung đỏ ghi lý do (VD "Mức cân … nằm ngoài phạm vi bảng cước …"). Khi giá bị khóa, dòng "Vốn" không hiện.

Phần **Giả định & Cảnh báo** nói giá có thể đổi vì sao. Phần **Chi Tiết Cấu Thành** ghi từng khoản lấy từ ô nào trong file.

**Tỷ giá quy đổi FX**: dòng này cho biết tỷ giá đang dùng khi cước và phụ phí khác tiền tệ (VD: 1 USD = … đ). "Chưa cấu hình (sẽ khóa nếu cước & phụ phí lệch tiền tệ)" thì nhờ Ops hoặc Quản trị cập nhật; Sale chỉ xem, không sửa được tỷ giá.

**Ngày gửi ở tương lai**: nếu có bảng mới đã duyệt mà chưa tới ngày hiệu lực, khung vàng ghi "Có bảng giá mới đã duyệt cho ngày gửi này, nhưng tới ngày hiệu lực mới được dùng để báo giá: Bảng của … hiệu lực từ … Giá dưới đây chỉ lấy từ bảng đang dùng hôm nay."
