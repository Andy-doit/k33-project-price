# Lịch sử báo giá

Màn **Lịch sử báo giá**: "Tra cứu lại các phiếu báo giá đã phát hành và in/xuất PDF gửi khách."

Sale thấy phiếu **mình lập** và phiếu của **khách mình phụ trách**.

![Hình 37. Lịch sử báo giá](../anh/37-lich-su-bao-gia.jpg)

*Hình 37. Lịch sử báo giá.*

## Tìm phiếu

- **Lọc theo khách hàng**: **Mọi khách** hoặc một khách. **Khách lẻ** là phiếu không chọn khách.
- **Tìm phiếu báo giá**: "Tìm mã QT-..., tên khách, tuyến..."

## Các cột

| Cột | Có gì |
|---|---|
| Mã Báo Giá | QT-…, tên khách |
| Tuyến & Dịch Vụ | Nước nhận, dịch vụ |
| Cân Tính Cước | kg |
| Tổng Báo Giá | Giá bán, hoặc **Tạm khóa** |
| Trạng Thái | Xem dưới |
| Thời Gian Lưu | Ngày giờ tạo |
| Thao Tác | **Xem & In PDF** |

| Trạng thái | Nghĩa |
|---|---|
| Hợp lệ | Gửi khách được |
| Chưa gửi khách được | Lưu được nhưng còn điều cần xác nhận, lý do ghi bên dưới |
| Tạm khóa | Lúc tạo phiếu giá chưa dùng được, lý do ghi bên dưới ("Bản lưu cũ không ghi lý do" với phiếu rất cũ) |
| Không gửi khách | **BẢN TÍNH THỬ NỘI BỘ** trên bảng chưa duyệt (chỉ người được xem giá vốn tạo được). Giá cũng bị khóa thì có thêm dòng **Tạm khóa: …** ghi lý do |

Phiếu bị khóa: bấm **Xem & In PDF**, đầu phiếu có khung **Giá đang bị khóa** ghi lý do (VD cân nằm ngoài các mốc giá, câu chưa chốt). Bảng chưa duyệt chỉ là lý do không gửi khách; duyệt bảng không tự mở khóa giá, phải xử lý đúng lý do ghi trong khung. Khung này không in ra. Cột **Tuyến & Dịch Vụ** và dòng **Nước nhận** ghi nước đã nhập lúc tính.

Màn hiện **50 phiếu mới nhất** khớp bộ lọc. Khi đủ 50 phiếu, màn ghi: "Phiếu cũ hơn vẫn được lưu: gõ mã QT-…, tên khách hoặc tuyến vào ô tìm, hoặc chọn khách ở ô lọc để thấy."

Chưa có phiếu nào: "Chưa có phiếu báo giá nào. Bấm "Tạo phiếu" ở màn So sánh giá để lưu phiếu đầu tiên."
