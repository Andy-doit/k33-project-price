# Hướng dẫn sử dụng Bảng giá K33

Tài liệu cho hai vai: **Quản trị** và **Sale** (Kinh doanh). Đọc phần của vai mình là dùng được ngay.

App mở tại https://banggia.k33.com.vn, dùng Chrome, Edge hoặc Safari, trên máy tính hay điện thoại đều được.

> Hình trong tài liệu chụp từ bản thử với **dữ liệu mẫu**: Đại lý mẫu Alpha, Đại lý mẫu Beta, Công ty Mẫu Minh An… Giá trong hình không phải giá thật.

## Đọc gì trước

| Bạn là | Đọc theo thứ tự |
|---|---|
| Quản trị | [Luồng tổng quan](luong-tong-quan.md) → [Quản trị](quan-tri/README.md) → [Phân quyền](phan-quyen.md) |
| Sale | [Luồng tổng quan](luong-tong-quan.md) → [Sale](sale/README.md) |
| Cần tra một từ, một câu báo lỗi | [Phụ lục](phu-luc.md) |

## Mục lục

- [luong-tong-quan.md](luong-tong-quan.md): từ file bảng giá của đại lý tới phiếu báo giá trong tay khách.
- [phan-quyen.md](phan-quyen.md): Quản trị và Sale được làm gì, thấy gì.
- Quản trị:
  - [quan-tri/README.md](quan-tri/README.md): việc cần làm ngày đầu
  - [quan-tri/01-man-hinh-chung.md](quan-tri/01-man-hinh-chung.md): đăng nhập, menu, chuông thông báo
  - [quan-tri/02-nap-va-duyet-bang-gia.md](quan-tri/02-nap-va-duyet-bang-gia.md): Trợ lý bảng giá, Kiểm duyệt, Ghi nhớ theo đại lý, Phiên bản & vùng giá
  - [quan-tri/03-nguoi-dung.md](quan-tri/03-nguoi-dung.md)
  - [quan-tri/04-khach-hang.md](quan-tri/04-khach-hang.md)
  - [quan-tri/05-muc-loi.md](quan-tri/05-muc-loi.md)
  - [quan-tri/06-mau-phieu-bao-gia.md](quan-tri/06-mau-phieu-bao-gia.md)
  - [quan-tri/07-cai-dat-ai.md](quan-tri/07-cai-dat-ai.md)
  - [quan-tri/08-nhat-ky.md](quan-tri/08-nhat-ky.md)
  - [quan-tri/09-bao-gia.md](quan-tri/09-bao-gia.md): So sánh giá, Tính giá nhanh, Bảng giá đang dùng khi nhìn bằng mắt Quản trị
  - [quan-tri/10-kiem-duyet-chi-tiet.md](quan-tri/10-kiem-duyet-chi-tiet.md): màn Kiểm duyệt từng ô giá, phụ phí, PPXD theo đại lý
- Sale:
  - [sale/README.md](sale/README.md): một ngày làm việc của Sale
  - [sale/01-man-hinh-chung.md](sale/01-man-hinh-chung.md)
  - [sale/02-so-sanh-gia.md](sale/02-so-sanh-gia.md)
  - [sale/03-phieu-va-link-gui-khach.md](sale/03-phieu-va-link-gui-khach.md)
  - [sale/04-lich-su-bao-gia.md](sale/04-lich-su-bao-gia.md)
  - [sale/05-yeu-cau-bao-gia.md](sale/05-yeu-cau-bao-gia.md)
  - [sale/06-khach-hang.md](sale/06-khach-hang.md)
  - [sale/07-khi-duoc-xem-gia-von.md](sale/07-khi-duoc-xem-gia-von.md): Bảng giá đang dùng, Tính giá nhanh
- [phu-luc.md](phu-luc.md): giải nghĩa từ, câu hỏi thường gặp, toàn bộ câu báo lỗi.

Hình nằm trong thư mục [anh/](anh/).

## Vai Vận hành (Ops) và Khách hàng

App còn hai vai nữa. Tài liệu này không viết riêng cho họ, nhưng Quản trị cần biết:

- **Vận hành (Ops)** làm được mọi việc như Quản trị, trừ nhóm QUẢN TRỊ (Cài đặt AI, Người dùng, Mức lời, Mẫu phiếu báo giá, Nhật ký) và trừ việc giao khách cho Sale, khóa khách. Việc nạp và duyệt bảng giá của Ops giống hệt phần [Nạp và duyệt bảng giá](quan-tri/02-nap-va-duyet-bang-gia.md).
- **Khách hàng** đăng nhập cùng địa chỉ và thấy cổng khách: gửi yêu cầu báo giá, xem phiếu của mình. Xem [Cổng khách](quan-tri/04-khach-hang.md#cổng-khách-vai-khách-hàng).
