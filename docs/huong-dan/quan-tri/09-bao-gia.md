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
| **Phụ phí khác** (nhập tay) ở Tính giá nhanh, So sánh giá | Có (cả Ops) | Không thấy khối này |

![Hình 30. So sánh giá](../anh/30-so-sanh-gia.jpg)

*Hình 30. So sánh giá (hình chụp bằng tài khoản Sale thường; Quản trị tích ô Hiện thông tin nội bộ thì thấy thêm cột Đại lý, Cước gốc, Giá mua).*

## Phụ phí khác (nhập tay)

Dùng khi lô hàng có khoản phí **không có trong file đại lý**: phí Trucking, phí Fumi, phí hải quan hàng đặc biệt, phí đại lý báo riêng cho lô này.

Ở **Tính giá nhanh** hoặc **So sánh giá**, khối **Phụ phí khác (nhập tay)** nằm dưới phần kích thước kiện:

1. Bấm **Thêm phí khác**. Mỗi dòng là một khoản phí, tối đa 10 dòng.
2. Gõ **Tên phí** (VD: Phí Trucking) và **Số tiền** bằng đồng, **chưa VAT** (VD: 500.000). Riêng bảng giá ghi cước **đã gồm VAT** thì gõ số đã gồm VAT (xem mục VAT bên dưới).
3. Chọn cách tính:
   - **Theo lô**: thu một lần cho cả lô.
   - **Theo kg tính cước**: số tiền nhân với cân tính cước. VD: 10.000 đ/kg, lô 2 kg thì thành 20.000 đ.
4. Chọn có cộng lời hay không:
   - **Giữ nguyên số (chi hộ)**, mặc định: thu đúng số này, không cộng biên lãi. Dùng cho khoản K33 chi hộ khách.
   - **Cộng lời như cước**: khoản này được cộng biên lãi giống cước.
5. Nên gõ **Nguồn / ghi chú** (không bắt buộc): ai báo, báo qua đâu, ngày nào. VD: "Đại lý báo qua Zalo 31/12". Tối đa 120 ký tự.
6. Bấm **Tính giá & lưu phiếu** (Tính giá nhanh) hoặc **So sánh giá** rồi **Tạo phiếu**.

Cần biết:

- **VAT theo phiếu.** Phiếu có cộng VAT 8% thì phí nhập tay cũng cộng 8%. Phiếu ghi giá đã gồm VAT thì máy không cộng VAT cho phí nhập tay, nên số bạn gõ phải là số đã gồm VAT (VD: đại lý báo 500.000 chưa VAT 8% thì gõ 540.000). Phiếu không cộng VAT thì phí cũng không có VAT.
- **Phiếu gửi khách** chỉ có một tổng. Tên phí hiện ở phần chi tiết với chữ **Đã gồm trong cước**, không hiện số tiền riêng, không hiện nguồn / ghi chú.
- **Bên trong** (Tính giá nhanh, Lịch sử báo giá): mỗi phí là một dòng riêng, ghi ai nhập, theo lô hay theo kg, có cộng lời hay không, nguồn / ghi chú nếu có, và một dòng **Thuế GTGT trên phí nhập tay**.
- **Không mở khóa giá.** Giá đang bị khóa (VD: file ghi "chưa gồm phí Trucking", PPXD hay VAT chưa rõ) vẫn bị khóa khi thêm phí nhập tay. Muốn mở khóa thì trả lời câu hỏi hoặc sửa bảng giá.
- **Chỉ tính bằng đồng.** Bảng giá tính bằng USD thì phiếu có phí nhập tay bị khóa, máy báo "Phí nhập tay tính bằng đồng nhưng báo giá này tính bằng USD…". Dòng phí vẫn hiện tên, số tiền đồng nằm ở ghi chú "chưa cộng vì báo giá tính bằng USD".
- Đổi phí sau khi đã so sánh thì máy nhắc giá đang hiện là của lần trước, bấm **So sánh giá** lại.
- Tên phí bỏ trống hoặc số tiền không phải số lớn hơn 0 thì máy báo đúng dòng bị thiếu, VD: "Phí nhập tay dòng 2: gõ tên phí (VD: Phí Trucking)."

## Cập nhật tỷ giá

Ở **Tính giá nhanh**, dòng **Tỷ giá quy đổi FX**: bấm **Cập nhật tỷ giá**, chọn tiền tệ, nhập số đ cho 1 đơn vị, bấm **Lưu tỷ giá**: "Đã lưu tỷ giá 1 USD = … đ." Số lệch nhiều so với thường lệ thì máy hỏi "… Vẫn lưu số này?". Nhập số không hợp lệ: "Nhập tỷ giá hợp lệ (> 0 đ)."

## Kiểm phiếu của Sale

- **Lịch sử báo giá** → **Lọc theo khách hàng** để xem mọi phiếu của một khách.
- [Nhật ký](08-nhat-ky.md) để biết ai lập phiếu, ai tạo link gửi khách.
