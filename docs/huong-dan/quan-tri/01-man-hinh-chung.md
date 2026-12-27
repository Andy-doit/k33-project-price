# Màn hình chung

## Đăng nhập

1. Mở https://banggia.k33.com.vn. Màn hiện "Hệ thống bảng giá K33".
2. Nhập **Tên đăng nhập** và **Mật khẩu**, bấm **Đăng nhập**.
3. Nhập sai mật khẩu 5 lần trong 15 phút thì tài khoản đó bị tạm khóa đăng nhập 15 phút trên mạng đang dùng (cả văn phòng chung mạng cũng bị theo). Quản trị đặt lại mật khẩu cho người đó thì khóa này được gỡ ngay.

![Hình 1. Màn đăng nhập](../anh/01-dang-nhap.jpg)

*Hình 1. Màn đăng nhập.*

Quên mật khẩu: màn đăng nhập ghi "Quên mật khẩu? Nhờ Quản trị đặt lại." Nếu chỉ có một Quản trị mà quên mật khẩu, cần người quản lý hệ thống hỗ trợ.

Phiên đăng nhập kéo dài 7 ngày kể từ lần dùng gần nhất. Hết phiên, app đưa về màn đăng nhập.

## Ba vùng của màn hình

| Vùng | Có gì | Dùng để |
|---|---|---|
| Menu trái | Nhóm **VẬN HÀNH**, **KINH DOANH**, **QUẢN TRỊ**. Biểu tượng ô vuông có mũi tên ở trên cùng để **Thu gọn menu** / **Mở rộng menu**. Mục có chấm đỏ là "có mục cần chú ý". Cạnh **Cài đặt AI** có nhãn **Thiếu Key** khi chưa lưu Key | Chuyển màn |
| Góc dưới menu | Tên, vai, biểu tượng chìa khóa (**Đổi mật khẩu**), biểu tượng mũi tên ra (**Đăng xuất**), dòng trạng thái máy chủ | Chấm xanh "Máy chủ hoạt động (… đợt)": máy chủ chạy bình thường, số trong ngoặc là số đợt file đã nạp. "Mất kết nối máy chủ" hoặc "Đang kết nối máy chủ…": chờ vài giây |
| Thanh trên cùng | Tên màn và một dòng giải thích, chuông **Thông báo**, nút trạng thái AI, nút **Nạp bảng giá mới** | Xem việc mới, trạng thái AI, nạp file |

![Hình 10. Màn hình sau khi đăng nhập](../anh/10-tro-ly-trong.jpg)

*Hình 10. Màn hình sau khi đăng nhập, đang ở Trợ lý bảng giá.*

Trên điện thoại, menu ẩn sau biểu tượng ba gạch ☰ (**Mở menu điều hướng**, góc trên trái).

Kết quả mỗi thao tác hiện ở khung nhỏ góc dưới, ví dụ "Đã đặt mức lời 20% cho …". Bấm **Đóng thông báo** để tắt.

Khi máy chủ đang cập nhật, trang báo "Chưa kết nối được máy chủ. Có thể máy chủ đang khởi động lại sau khi cập nhật; trang tự thử lại vài giây một lần." Không cần làm gì, chờ một lát.

### Nút trạng thái AI

| Chữ trên nút | Nghĩa |
|---|---|
| AI Sẵn sàng | Đã có Key, AI đang bật |
| AI đang tắt (hệ thống tự đọc bằng quy tắc) | Quản trị đã tắt AI |
| Chưa có AI Key (hệ thống tự đọc bằng quy tắc) | Chưa lưu Key |
| AI hết hạn mức / AI Key không hợp lệ / AI đang lỗi tạm thời | Key hết tiền, sai, hoặc nhà cung cấp AI đang lỗi |
| Đang kiểm tra AI… / Chưa kiểm tra được AI (máy chủ chưa trả lời) | Đang hỏi máy chủ |

Bấm nút để mở cài đặt AI. Xem [Cài đặt AI](07-cai-dat-ai.md).

## Chuông thông báo

Số đỏ trên chuông là số việc mới ("Thông báo, N việc mới"). Bấm để mở danh sách **Việc cần để ý**; bấm một dòng để đi tới màn liên quan. Không có gì thì ghi "Không có việc gì cần để ý lúc này."

Quản trị (và Ops) nhận:

| Thông báo | Khi nào |
|---|---|
| "Bảng giá … hết hạn sau N ngày", "Bảng giá … đã hết hạn ngày …" | Bảng có ngày **Hết hạn** sắp tới hoặc đã qua |
| "Bảng giá … hết hạn sau N ngày (…), đã có bảng thay từ …" | Đã có bảng hẹn ngày của cùng đại lý áp dụng ngay hôm sau; không cần xin bảng mới, trừ khi bảng đó thiếu dịch vụ |
| "File … còn N câu phải trả lời", "File … đã trả lời đủ, chờ duyệt", "File … chưa đọc được" | Có bảng vừa đọc mà chưa duyệt |
| "Bảng giá … tới ngày áp dụng (…) nhưng chưa được dùng" | Bảng Chờ hiệu lực đã tới ngày mà chưa chuyển sang dùng |
| "N yêu cầu báo giá của khách đang chờ" | Khách gửi từ cổng khách |
| "N bảng giá cộng VAT 8% sẽ tạm khóa báo giá từ 01/01/2027" | Từ 14 ngày trước 31/12/2026. Xem [Luồng 6](../luong-tong-quan.md#luồng-6-vat-8-hết-hạn-31122026) |
| "N bảng giá đang tạm khóa vì VAT 8% đã hết hạn" | Từ 01/01/2027, nếu bảng chưa được sửa |

![Hình 2. Chuông báo bảng giá VAT 8%](../anh/02-thong-bao-vat.jpg)

*Hình 2. Chuông: một bảng sắp hết hạn đã có bảng hẹn ngày thay (dòng xanh, chỉ để biết) và các bảng giá cộng VAT 8% sắp tạm khóa.*

## Đổi mật khẩu

Bấm biểu tượng chìa khóa (**Đổi mật khẩu**) ở góc dưới menu. Nhập **Mật khẩu hiện tại**, **Mật khẩu mới** (ít nhất 10 ký tự), **Nhập lại mật khẩu mới**. Đổi xong: "Đã đổi mật khẩu. Các máy khác đang đăng nhập đã bị đăng xuất."
