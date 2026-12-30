# Phân quyền: Quản trị và Sale được làm gì

Bảng này lấy từ mã nguồn của app (danh sách màn theo vai và quyền của từng đường API trên máy chủ), không phải từ mô tả. Máy chủ tự chặn theo vai, nên ẩn hay hiện nút trên màn hình không làm đổi quyền.

Có hai kiểu tài khoản Sale:

- **Sale thường** (mặc định): không thấy giá mua, giá vốn, tên đại lý, tên file, tên sheet.
- **Sale được xem giá vốn**: Quản trị tích ô "Xem giá vốn" cho người đó ở màn Người dùng.

Kí hiệu: ✅ được làm · 👁 chỉ xem · — không có.

## 1. Màn hình trong menu

| Nhóm | Màn | Quản trị | Sale được xem giá vốn | Sale thường |
|---|---|:---:|:---:|:---:|
| VẬN HÀNH | Trợ lý bảng giá | ✅ | — | — |
| VẬN HÀNH | Kiểm duyệt (chi tiết) | ✅ | — | — |
| VẬN HÀNH | Ghi nhớ theo đại lý | ✅ | — | — |
| VẬN HÀNH | Phiên bản & vùng giá | ✅ | — | — |
| KINH DOANH | So sánh giá | ✅ | ✅ | ✅ |
| KINH DOANH | Bảng giá đang dùng | ✅ | ✅ | — |
| KINH DOANH | Tính giá nhanh | ✅ | ✅ | — |
| KINH DOANH | Lịch sử báo giá | ✅ | ✅ | ✅ |
| KINH DOANH | Yêu cầu báo giá | ✅ | ✅ | ✅ |
| KINH DOANH | Khách hàng | ✅ | ✅ | ✅ |
| QUẢN TRỊ | Cài đặt AI | ✅ | — | — |
| QUẢN TRỊ | Người dùng | ✅ | — | — |
| QUẢN TRỊ | Mức lời | ✅ | — | — |
| QUẢN TRỊ | Mẫu phiếu báo giá | ✅ | — | — |
| QUẢN TRỊ | Nhật ký | ✅ | — | — |

Nút **Nạp bảng giá mới** và nút trạng thái AI ở thanh trên cùng chỉ có ở Quản trị (và Vận hành). Sale không thấy hai nút này.

## 2. Việc được làm

| Việc | Quản trị | Sale được xem giá vốn | Sale thường |
|---|---|---|---|
| Đăng nhập, tự đổi mật khẩu | ✅ | ✅ | ✅ |
| Tạo tài khoản, đổi vai, bật "Xem giá vốn", khóa, đặt lại mật khẩu | ✅ | — | — |
| Xem mức lời | ✅ mọi mức, ở màn Mức lời | 👁 không có màn Mức lời; thấy mức áp cho khách mình ở dòng "Mức lời … theo chính sách" dưới ô Biên lãi | 👁 như bên trái |
| Đặt, xóa mức lời | ✅ | — | — |
| Báo giá thấp hơn mức lời của khách/tuyến | ✅ | ✅ | — (máy tự nâng lên đúng mức) |
| Xem mẫu phiếu (tên công ty, logo, điều khoản) | ✅ | 👁 | 👁 |
| Sửa mẫu phiếu | ✅ | — | — |
| Xem trạng thái AI | ✅ (Key che một phần) | Không có trên màn hình | Không có trên màn hình |
| Lưu, xóa AI Key | ✅ | — | — |
| Xem nhật ký thao tác | ✅ | — | — |
| Thêm khách | ✅ | ✅ (khách thuộc về mình) | ✅ (khách thuộc về mình) |
| Sửa thông tin khách | ✅ mọi khách | ✅ khách mình | ✅ khách mình |
| Giao khách cho Sale khác, khóa khách | ✅ (chỉ Quản trị, Ops cũng không) | — | — |
| So sánh giá | ✅ thấy giá mua, đại lý, ô gốc khi tích "Hiện thông tin nội bộ" | ✅ như Quản trị | ✅ chỉ giá bán và tên hãng |
| Tạo phiếu báo giá | ✅ | ✅ | ✅ (chỉ từ dòng So sánh giá, trên bảng đã duyệt) |
| Tính giá nhanh một dịch vụ, Tìm nhanh | ✅ | ✅ | — |
| Nhập **Phụ phí khác** (phí không có trong file đại lý) ở Tính giá nhanh, So sánh giá | ✅ (cả Ops) | — | — |
| Tính thử trên bảng chưa duyệt | ✅ | ✅ | — |
| Xem Bảng giá đang dùng, xuất Excel | ✅ | ✅ | — |
| Xem phiếu báo giá | ✅ mọi phiếu | ✅ phiếu mình lập + phiếu của khách mình | ✅ phiếu mình lập + phiếu của khách mình |
| Tạo link gửi khách, thu hồi link | ✅ | ✅ (phiếu mình thấy) | ✅ (phiếu mình thấy) |
| Xem, đóng yêu cầu báo giá của khách | ✅ mọi yêu cầu | ✅ khách mình | ✅ khách mình |
| Nạp file bảng giá, trả lời câu hỏi, duyệt, sửa giá | ✅ | — | — |
| Thông báo (chuông) | ✅ đủ: bảng hết hạn có tên, file chờ duyệt, VAT 8% sắp khóa, yêu cầu của khách | ✅ yêu cầu của khách, bảng hết hạn có tên | ✅ yêu cầu của khách, **số** bảng hết hạn (không tên) |

## 3. Những điều máy tự làm theo quyền

- Quản trị đổi vai, khóa tài khoản hoặc đổi khách của tài khoản Khách hàng: người đó bị đăng xuất ngay.
- Quản trị tắt "Xem giá vốn" của một Sale: có hiệu lực ngay ở máy chủ. Màn có giá vốn đang mở sẽ báo "Màn này có giá vốn và tên nhà cung cấp. Nhờ Quản trị bật quyền xem giá vốn cho tài khoản của bạn."; tải lại trang thì menu tự bớt màn.
- Không được hạ hay khóa Quản trị cuối cùng đang hoạt động ("Đây là Quản trị cuối cùng đang hoạt động. Tạo hoặc bật một Quản trị khác trước.").
- Sale khóa tài khoản: khách của người đó vẫn còn, ở màn Khách hàng ô Sales phụ trách ghi "<tên> (đã khóa, nên giao lại)". Chỉ Quản trị (và Vận hành) thấy các khách này cho tới khi giao lại.
- Đăng nhập sai mật khẩu 5 lần trong 15 phút thì tài khoản đó bị tạm khóa đăng nhập 15 phút trên mạng đang dùng (cả văn phòng chung mạng cũng bị theo). Quản trị đặt lại mật khẩu thì gỡ khóa này ngay.
- Phiên đăng nhập kéo dài 7 ngày kể từ lần dùng gần nhất.
- Mật khẩu ít nhất 10 ký tự. Mức lời tối đa 300%.

## 4. Sale thường không bao giờ nhận được

Máy chủ lọc trước khi gửi, kể cả khi gọi thẳng API: giá mua (cước gốc), giá vốn (All-in), tên và mã đại lý, tên file, tên sheet, ô gốc trong Excel, mức lời riêng của khách thuộc Sale khác. Câu báo lỗi khi tính giá cũng không ghi mã dịch vụ (mã này có chứa mã đại lý).
