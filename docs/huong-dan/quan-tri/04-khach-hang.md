# Khách hàng

Màn **Khách hàng** (nhóm KINH DOANH): "Mỗi khách có một Sales phụ trách; Sales chỉ thấy và báo giá cho khách của mình. Khách chưa giao ai thì chỉ Quản trị và Ops thấy."

![Hình 34. Danh sách khách hàng](../anh/34-khach-hang.jpg)

*Hình 34. Danh sách khách hàng.*

## Các cột

| Cột | Có gì |
|---|---|
| Khách hàng | Tên, mã (KH…). Khách bị khóa ghi **Đã khóa** |
| Liên hệ | Người liên hệ · số điện thoại · email |
| Sales phụ trách | Ô chọn Sale. **Chưa giao** nếu chưa có ai. Sale đã bị khóa tài khoản: "<tên> (đã khóa, nên giao lại)". Tài khoản đã đổi sang vai trò khác: "<tên> (không còn là Sales, nên giao lại)" |
| (cuối dòng) | **Phiếu** (mở Lịch sử báo giá lọc theo khách), **Sửa**, **Khóa** / **Mở khóa** |

Ô **Tìm khách hàng**: "Tìm theo mã, tên, số điện thoại…" (cả người liên hệ, email).

## Thêm, sửa khách

Bấm **Thêm khách**, điền:
- **Tên khách** (bắt buộc).
- **Mã khách (không bắt buộc)**: "Để trống thì máy tự đặt (KH0001, KH0002…)."
- **Người liên hệ**, **Số điện thoại**, **Email**, **Ghi chú**.
- **Sales phụ trách**.

Bấm **Lưu**: "Đã thêm khách … (mã KH…)." Sửa khách cũng ở form này ("Sửa khách: …").

![Hình 35. Thêm khách](../anh/35-them-khach.jpg)

*Hình 35. Thêm khách và giao Sale phụ trách.*

## Giao khách cho Sale

Chọn Sale ở cột **Sales phụ trách**: "Đã giao … cho …". Chỉ Quản trị giao lại được; Ops và Sale không đổi được người phụ trách.

- Chỉ chọn được tài khoản Sales **đang hoạt động**.
- Giao lại thì Sale mới thấy khách, các phiếu cũ của khách và yêu cầu báo giá của khách. Sale cũ không còn thấy khách đó (trừ phiếu chính người đó lập).
- Để **Chưa giao**: "… chưa giao cho ai." Chỉ Quản trị và Ops thấy khách đó.

## Khóa khách

**Khóa** khi không còn làm với khách. Chỉ Quản trị khóa được (Ops cũng không). "Đã khóa khách …". Khách đã khóa ẩn khỏi danh sách; tích **Hiện cả khách đã khóa** để thấy lại, rồi bấm **Mở khóa** nếu cần.

## Mức lời riêng của khách

Đặt ở màn [Mức lời](05-muc-loi.md), chọn **Áp cho khách**.

## Cổng khách (vai Khách hàng)

Khách có tài khoản thì tự gửi yêu cầu báo giá và xem phiếu của mình.

1. Thêm khách ở màn này, giao Sale phụ trách.
2. Ở [Người dùng](03-nguoi-dung.md), tạo tài khoản vai **Khách hàng**, chọn **Thuộc khách**.
3. Khách đăng nhập cùng địa chỉ, thấy ngay cổng khách: "Báo giá vận chuyển K33", tên công ty, "Nhân viên phụ trách: …".
4. Khách điền **Nước nhận \*** và **Cân nặng (kg) \***, thêm **Số kiện**, **Kích thước một kiện (cm)**, **Mã bưu chính nơi nhận**, **Loại hàng**, **Ghi chú**, bấm **Gửi yêu cầu**: "Đã gửi yêu cầu YC… K33 sẽ báo giá sớm."
5. Mục **Yêu cầu của bạn**: **Đang chờ báo giá** → **Đã có báo giá** (bấm xem phiếu) hoặc **Đã đóng**.

![Hình 50. Cổng khách](../anh/50-cong-khach.jpg)

*Hình 50. Cổng khách: điền yêu cầu báo giá.*

![Hình 52. Yêu cầu đã có báo giá](../anh/52-khach-co-bao-gia.jpg)

*Hình 52. Yêu cầu đã có báo giá.*

Khách không có tài khoản thì nhận **link báo giá** Sale gửi. Xem [Phiếu và link gửi khách](../sale/03-phieu-va-link-gui-khach.md).
