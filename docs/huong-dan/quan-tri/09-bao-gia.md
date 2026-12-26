# Báo giá bằng mắt Quản trị

Quản trị dùng **So sánh giá**, **Tính giá nhanh**, **Bảng giá đang dùng**, **Lịch sử báo giá**, **Yêu cầu báo giá** giống Sale được xem giá vốn. Cách dùng từng màn: xem phần Sale:

- [So sánh giá](../sale/02-so-sanh-gia.md)
- [Phiếu và link gửi khách](../sale/03-phieu-va-link-gui-khach.md)
- [Lịch sử báo giá](../sale/04-lich-su-bao-gia.md)
- [Yêu cầu báo giá](../sale/05-yeu-cau-bao-gia.md)
- [Bảng giá đang dùng, Tính giá nhanh](../sale/07-khi-duoc-xem-gia-von.md)

Khác với Sale:

| Điểm | Quản trị | Sale thường |
|---|---|---|
| So sánh giá: cột Đại lý, Cước gốc, Giá mua | Thấy khi tích ô **Hiện thông tin nội bộ (đại lý, giá mua, ô trong file) — không đưa cho khách xem** | Không thấy |
| Ô Biên lãi thấp hơn mức của khách | Chỉ cảnh báo, tính theo số đã chọn | Máy tự nâng lên đúng mức |
| Khách, phiếu, yêu cầu | Tất cả | Chỉ của khách mình |
| Tính thử trên bảng chưa duyệt (**Nguồn giá**) | Có. Phiếu ghi **BẢN TÍNH THỬ NỘI BỘ**, "Không gửi khách" | Không |
| **Cập nhật tỷ giá** ở Tính giá nhanh | Có (cả Ops) | Không (Sale được xem giá vốn chỉ xem) |
| Xuất Excel bảng giá đang dùng | Có | Không |

![Hình 30. So sánh giá](../anh/30-so-sanh-gia.jpg)

*Hình 30. So sánh giá (hình chụp bằng tài khoản Sale thường; Quản trị tích ô Hiện thông tin nội bộ thì thấy thêm cột Đại lý, Cước gốc, Giá mua).*

## Cập nhật tỷ giá

Ở **Tính giá nhanh**, dòng **Tỷ giá quy đổi FX**: bấm **Cập nhật tỷ giá**, chọn tiền tệ, nhập số đ cho 1 đơn vị, bấm **Lưu tỷ giá**: "Đã lưu tỷ giá 1 USD = … đ." Số lệch nhiều so với thường lệ thì máy hỏi "… Vẫn lưu số này?". Nhập số không hợp lệ: "Nhập tỷ giá hợp lệ (> 0 đ)."

## Kiểm phiếu của Sale

- **Lịch sử báo giá** → **Lọc theo khách hàng** để xem mọi phiếu của một khách.
- [Nhật ký](08-nhat-ky.md) để biết ai lập phiếu, ai tạo link gửi khách.
