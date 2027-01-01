# Luồng tổng quan

App làm bốn việc nối nhau: **nạp** bảng giá của đại lý, **duyệt** bảng giá, **so sánh** giá giữa các hãng, **gửi** phiếu báo giá cho khách. Chỉ bảng giá đã duyệt mới dùng để báo giá.

```
Đại lý gửi file ──► Quản trị/Ops nạp file ──► trả lời câu hỏi ──► Duyệt & áp dụng
                                                                     │
                     ┌───────────────────────────────────────────────┘
                     ▼
Khách hỏi giá ──► Sale: So sánh giá ──► Tạo phiếu (QT-…) ──► Tạo link / cổng khách ──► Khách xem
```

## Luồng 1. Có bảng giá mới của đại lý

| Bước | Ai | Làm ở đâu | Kết quả |
|---|---|---|---|
| 1 | Quản trị hoặc Ops | Nút **Nạp bảng giá mới** hoặc màn **Trợ lý bảng giá** | File được đọc, hiện ở mục chờ duyệt kèm số câu hỏi |
| 2 | Quản trị hoặc Ops | Bấm vào bảng chờ duyệt, trả lời câu hỏi từng sheet | Sheet nào trả lời hết thì mở khóa |
| 3 | Quản trị hoặc Ops | Xem **Basic All-in theo dịch vụ** để soát giá vốn | — |
| 4 | Quản trị hoặc Ops | Chọn ngày **Áp dụng từ**, tích ô cam kết, bấm **Duyệt & áp dụng** | Bảng **Đang áp dụng** (hoặc **Chờ hiệu lực** nếu ngày ở tương lai) |
| 5 | Sale | **So sánh giá** | Giá mới có trong kết quả |

Chi tiết: [Nạp và duyệt bảng giá](quan-tri/02-nap-va-duyet-bang-gia.md).

## Luồng 2. Khách hỏi giá qua Zalo, điện thoại

| Bước | Ai | Làm ở đâu | Kết quả |
|---|---|---|---|
| 1 | Sale | **So sánh giá**: chọn khách, nước nhận, cân, số kiện, kích thước | Danh sách giá xếp từ rẻ nhất |
| 2 | Sale | Nút **Copy** ở dòng chọn được | Nội dung báo giá để dán vào Zalo, email |
| 3 | Sale | Hoặc nút **Tạo phiếu** | Phiếu QT-… lưu ở **Lịch sử báo giá** |
| 4 | Sale | Cuối phiếu: **Tạo link** → **Chép link** | Link gửi khách, khách mở không cần đăng nhập |

Chi tiết: [So sánh giá](sale/02-so-sanh-gia.md), [Phiếu và link gửi khách](sale/03-phieu-va-link-gui-khach.md).

## Luồng 3. Khách gửi yêu cầu ở cổng khách

| Bước | Ai | Làm ở đâu | Kết quả |
|---|---|---|---|
| 1 | Quản trị | **Khách hàng**: thêm khách, giao Sale. **Người dùng**: tạo tài khoản vai Khách hàng, chọn **Thuộc khách** | Khách đăng nhập được |
| 2 | Khách | Cổng khách: điền nước nhận, cân, bấm **Gửi yêu cầu** | Yêu cầu YC… trạng thái **Đang chờ báo giá** |
| 3 | Sale phụ trách | Chuông báo, màn **Yêu cầu báo giá**: bấm **Báo giá** | So sánh giá đã điền sẵn |
| 4 | Sale | Bấm **So sánh giá**, chọn dòng, **Tạo phiếu** | Phiếu tự hiện ở cổng khách, yêu cầu thành **Đã báo giá** |
| 5 | Sale | Không báo giá được thì **Đóng** yêu cầu, ghi lý do | Yêu cầu **Đã đóng** |

Chi tiết: [Yêu cầu báo giá](sale/05-yeu-cau-bao-gia.md).

## Luồng 4. Bảng giá mới có hiệu lực từ một ngày ở tương lai

1. Khi duyệt, chọn **Áp dụng từ** là ngày đó. Bảng chuyển sang **Chờ hiệu lực**. Bảng đang dùng được gắn ngày kết thúc ngay trước ngày đó.
2. Tới ngày đó, máy tự dùng bảng mới. Không ai phải bấm gì.
3. Trước ngày đó, báo giá vẫn lấy từ bảng đang dùng hôm nay, kể cả khi ngày gửi hàng rơi vào sau ngày hiệu lực. Ở **Tính giá nhanh**, nếu chọn ngày gửi sau ngày hiệu lực, app hiện khung vàng "Có bảng giá mới đã duyệt cho ngày gửi này, nhưng tới ngày hiệu lực mới được dùng để báo giá" kèm tên đại lý và ngày.

## Luồng 5. Người mới vào làm, người nghỉ việc

**Sale mới:**
1. Quản trị: **Người dùng** → **Thêm tài khoản**, vai Kinh doanh (Sales). Gửi mật khẩu qua kênh riêng.
2. Cần cho xem giá vốn thì tích **Xem giá vốn**.
3. **Khách hàng**: giao khách cho Sale đó ở cột **Sales phụ trách**.
4. Sale đăng nhập, bấm biểu tượng chìa khóa (**Đổi mật khẩu**) ở góc dưới menu.

**Sale nghỉ việc:**
1. Quản trị: **Người dùng** → **Khóa** tài khoản. Người đó bị đăng xuất ngay.
2. **Khách hàng**: các khách của người đó hiện "<tên> (đã khóa, nên giao lại)". Chọn Sale khác ở cột **Sales phụ trách**.
3. Phiếu cũ vẫn giữ nguyên ở **Lịch sử báo giá**.

## Luồng 6. VAT 8% hết hạn (31/12/2026)

Mức VAT 8% là mức giảm tạm thời, app hiểu là chỉ áp tới hết **31/12/2026**.

- Hàng gửi từ **01/01/2027** mà bảng vẫn ghi cộng VAT 8% thì app **tạm khóa** giá đó, không tự đổi sang 10%: "VAT 8% là mức giảm tạm thời, chỉ áp dụng tới 31/12/2026. Hàng gửi từ 01/01/2027 cần Ops xác nhận lại mức VAT trước khi báo giá."
- Phiếu báo giá có giá cộng VAT 8% có hạn hiệu lực tối đa tới 31/12/2026 (nếu không thì 7 ngày như thường).
- Từ 14 ngày trước, chuông của Quản trị và Ops báo "N bảng giá cộng VAT 8% sẽ tạm khóa báo giá từ 01/01/2027". Qua ngày đó chuông đổi thành "N bảng giá đang tạm khóa vì VAT 8% đã hết hạn".

Việc cần làm, theo đúng hướng dẫn trong thông báo:
- **Không gia hạn mức 8%**: mở từng bảng, tạo bản sửa, đổi VAT từng sheet sang mức mới rồi duyệt với ngày hiệu lực 01/01/2027. Mỗi sheet đổi một lần: ở bước "2. Xem giá" bấm "Tìm & công cụ", gõ mức VAT (VD 10) vào ô cạnh nút "Đổi VAT cả sheet", bấm nút đó rồi bấm "Đổi VAT" để xác nhận. Đọc lại file sau đó vẫn giữ mức đã đổi.
- **Nhà nước gia hạn**: nhờ người quản lý hệ thống sửa ngày hết mức giảm trong app. Quản trị không tự sửa được ngày này trên màn hình.
