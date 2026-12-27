# Người dùng

Màn **Người dùng** (nhóm QUẢN TRỊ): "Tài khoản, vai trò và ai được xem giá vốn." Chỉ Quản trị mở được.

![Hình 40. Danh sách người dùng](../anh/40-nguoi-dung.jpg)

*Hình 40. Danh sách người dùng.*

## Các cột

| Cột | Có gì |
|---|---|
| Tài khoản | Tên hiển thị, tên đăng nhập. Dòng của mình ghi "(bạn)". Tài khoản bị khóa ghi **Đã khóa** |
| Vai trò | Ô chọn: Quản trị, Vận hành (Ops), Kinh doanh (Sales), Khách hàng. Đổi ngay trong bảng: "Đã đổi vai trò của …" |
| Xem giá vốn | Quản trị, Ops: **Luôn thấy**. Sales: ô tích, **Được xem** hoặc **Ẩn**. Khách hàng: **Không** |
| Lần dùng gần nhất | Giờ dùng gần nhất, hoặc "Đã đăng xuất hoặc chưa đăng nhập" |
| (cuối dòng) | **Đặt lại mật khẩu**, **Khóa** / **Mở khóa**. Dòng của mình không có nút Khóa |

Tài khoản vai Khách hàng chưa gắn khách thì ghi "chưa gắn khách".

## Thêm tài khoản

Bấm **Thêm tài khoản**, điền:

| Ô | Quy tắc |
|---|---|
| Tên đăng nhập | 3–40 ký tự: chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang. VD: `sale.lan` |
| Tên hiển thị | Tên người thật, hiện trên màn hình và trên phiếu báo giá |
| Mật khẩu | Ít nhất 10 ký tự. Ô báo "Còn thiếu N ký tự." khi chưa đủ |
| Vai trò | Quản trị, Vận hành (Ops), Kinh doanh (Sales), Khách hàng |
| Thuộc khách | Chỉ hiện khi chọn vai Khách hàng. "Người này chỉ thấy yêu cầu và báo giá của khách này." Chưa có khách thì tạo ở màn Khách hàng trước |

Bấm **Tạo tài khoản**: "Đã tạo tài khoản … Gửi mật khẩu cho người đó qua kênh riêng." Dặn họ đổi mật khẩu khi vào lần đầu.

![Hình 41. Thêm tài khoản](../anh/41-them-tai-khoan.jpg)

*Hình 41. Thêm tài khoản cho một Sale.*

## Bật, tắt xem giá vốn cho Sale

Tích ô ở cột **Xem giá vốn** ("Cho … xem giá vốn"):
- Bật: "… đã xem được giá vốn." Sale đó thấy giá mua, giá vốn, tên đại lý, thêm màn **Bảng giá đang dùng** và **Tính giá nhanh**, và được báo giá thấp hơn mức lời của khách.
- Tắt: "… không còn xem giá vốn." Có hiệu lực ngay trên máy chủ. Sale tải lại trang thì menu bớt màn.

Xem bảng đầy đủ ở [Phân quyền](../phan-quyen.md).

## Đặt lại mật khẩu

Bấm **Đặt lại mật khẩu** → nhập **Mật khẩu mới** (ít nhất 10 ký tự) → **Đặt lại**. Kết quả: "Đã đặt lại mật khẩu cho … Người đó đã bị đăng xuất khỏi mọi máy." Nếu người đó đang bị tạm khóa vì nhập sai, khóa cũng được gỡ.

Gửi mật khẩu mới qua kênh riêng (gặp trực tiếp, gọi điện), không gửi trong nhóm chat chung.

## Khóa, mở khóa

- **Khóa**: người đó bị đăng xuất ngay và không đăng nhập được nữa. Dữ liệu (phiếu, khách) vẫn giữ.
- Khóa một Sale: khách của người đó hiện "(đã khóa, nên giao lại)" ở màn Khách hàng. Giao lại cho Sale khác. Xem [Khách hàng](04-khach-hang.md).
- **Mở khóa**: người đó đăng nhập lại được bằng mật khẩu cũ.

## Những điều máy chặn

- Đổi vai, khóa, hoặc đổi khách của một tài khoản: người đó bị đăng xuất ngay.
- Không hạ vai hay khóa được Quản trị cuối cùng đang hoạt động: "Đây là Quản trị cuối cùng đang hoạt động. Tạo hoặc bật một Quản trị khác trước."
- Nên có ít nhất **hai** tài khoản Quản trị, để một người quên mật khẩu thì người kia đặt lại được.
