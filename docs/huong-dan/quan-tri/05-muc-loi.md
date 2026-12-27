# Mức lời

Màn **Mức lời** (nhóm QUẢN TRỊ): "Mức lời mặc định, theo tuyến và theo khách; Sales không xem giá vốn thì không báo được thấp hơn mức áp cho khách đó."

Mức lời là % cộng vào giá vốn để ra giá bán: **Giá bán khách = giá vốn × (1 + mức lời)**.

![Hình 42. Màn Mức lời](../anh/42-muc-loi.jpg)

*Hình 42. Đã đặt mức lời mặc định 20% kèm ghi chú; nút **Xóa ghi chú** ngay cạnh ghi chú.*

## Đặt mức lời

1. **Áp cho khách**: **Mọi khách** hoặc một khách.
2. **Áp cho tuyến**: **Mọi tuyến** hoặc một tuyến.
3. **Mức lời (%)**: "Nhập số từ 0 đến 300."
4. **Ghi chú (không bắt buộc)**.
5. Bấm **Lưu mức lời**: "Đã đặt mức lời 20% cho Mọi khách, mọi tuyến (mặc định)."

Đặt lại cùng phạm vi thì số mới thay số cũ; để trống ô ghi chú thì giữ ghi chú cũ, gõ ghi chú mới thì thay. Muốn bỏ ghi chú của một dòng thì bấm **Xóa ghi chú** ngay cạnh ghi chú đó (mức lời giữ nguyên). Bấm biểu tượng xóa ở cột **Thao tác** để xóa ("Xóa mức lời …"); máy hỏi lại trước khi xóa.

**Nên đặt mức mặc định (Mọi khách, mọi tuyến) trước tiên.** Chưa có mức nào khớp thì Sale không xem giá vốn phải tự nhập % lớn hơn 0 mỗi lần báo giá.

## Máy chọn mức nào

Có nhiều mức thì máy lấy mức khớp nhất, theo thứ tự:

1. mức của **khách + tuyến**,
2. mức của **khách** (mọi tuyến),
3. mức của **tuyến** (mọi khách),
4. **mặc định**.

Mức riêng của khách được dùng cả khi thấp hơn mức mặc định.

## Sale báo giá với mức lời thế nào

| Sale | Ô Biên lãi khi so sánh giá |
|---|---|
| Không xem giá vốn | Hiện "Mức lời tối thiểu theo chính sách …". Chọn thấp hơn thì "— giá sẽ tính theo mức này": máy tự nâng lên đúng mức |
| Được xem giá vốn | Hiện "Mức lời theo chính sách …". Chọn thấp hơn thì chỉ cảnh báo "— bạn đang chọn thấp hơn mức này." và vẫn tính theo số đã chọn |

Sale chỉ thấy mức chung và mức của khách mình phụ trách.

Muốn cho một khách giá thấp hơn: đặt mức riêng cho khách đó ở đây.
