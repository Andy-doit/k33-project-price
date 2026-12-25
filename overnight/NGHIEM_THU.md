# Kịch bản nghiệm thu trước deploy (26/12/2026)

Chạy trên bản build production, máy local, DB trống. Ghi mỗi bước: **Đạt / Không đạt + mã lỗi**. Dùng 25 file thật (bí danh F01–F25) và câu trả lời TEST. Không ghi giá thật hay tên đại lý vào file này.

Lỗi gặp được xếp theo quy tắc chung:
- **Chặn**: sai giá, mất dữ liệu, kẹt luồng chính, lộ giá vốn, bảo mật.
- **Vừa**: sửa trước 03:00.
- **Nhỏ / tiềm ẩn**: ghi sổ.

## A. Quản trị: dựng từ đầu (DB trống)
| # | Bước | Mong đợi |
|---|---|---|
| A1 | Khởi động máy chủ với DB trống | Tạo bảng, có tài khoản quản trị đầu tiên; health xanh |
| A2 | Đăng nhập quản trị, vào **Người dùng**, tạo 1 Ops, 1 Sales (không xem giá vốn), 1 Sales xem giá vốn | Tạo được; mật khẩu yếu bị chặn; lỗi hiện cạnh ô |
| A3 | **Cài đặt AI**: xem trạng thái key (không lộ key), bật/tắt AI | Chỉ hiện key đã che; bật/tắt có hiệu lực ngay |
| A4 | **Mức lời**: đặt mức lời TEST | Lưu được, có trong **Nhật ký** |
| A5 | **Mẫu phiếu báo giá**: logo, tên, website TEST | Lưu được; logo sai định dạng bị chặn, báo cạnh ô |

## B. Ops: từ file đến bảng giá đang dùng
| # | Bước | Mong đợi |
|---|---|---|
| B1 | Nạp 18 file Excel cùng lúc | Chạy nền, badge tiến trình; xong cả 18, không file nào kẹt |
| B2 | Nạp lại 1 file đã nạp | Báo trùng, không tạo bảng mới |
| B3 | Nạp F22 với AI bật (AI#1) | Xong; số giá khớp lần không AI (1.617) |
| B4 | Nạp ảnh F03 với AI bật (AI#2) | 34 giá; PPXD/VAT không ghi thì hỏi, không tự điền |
| B5 | Nạp 1 ảnh khi AI tắt | "Chưa đọc được giá", 0 giá giả |
| B6 | **Trợ lý bảng giá**: mở 1 bảng, đọc câu hỏi theo sheet, trả lời PPXD/VAT TEST | Áp đúng vào dòng giá; có lịch sử |
| B7 | Thử duyệt khi còn câu chặn duyệt | Bị chặn, nói rõ câu nào |
| B8 | **Kiểm duyệt (chi tiết)**: sửa tay 1 giá bình thường | Lưu, có lịch sử giá cũ → mới |
| B9 | Sửa tay 1 giá gõ thừa số 0 (×10) | Hỏi "Giá bất thường… Vẫn lưu?" (N19); bỏ qua thì không lưu, lỗi hiện cạnh ô |
| B10 | Hai tab cùng sửa 1 ô | Người sau bị chặn, biết ai vừa sửa |
| B11 | Trả lời hết câu chặn → Chốt duyệt → Kích hoạt | Bảng sang "đang dùng"; thông báo đúng |
| B12 | Nạp bản mới cùng đại lý, chọn thay bảng cũ | Bảng cũ bị thay, không nhân đôi giá |
| B13 | **Phiên bản & vùng giá**: xem vùng, nước | Đúng đại lý, không lẫn |
| B14 | **Ghi nhớ theo đại lý**: xem câu đã nhớ | Chỉ câu trùng khít được dùng lại |

## C. Sales: so giá và báo giá
| # | Bước | Mong đợi |
|---|---|---|
| C1 | Đăng nhập Sales **không** xem giá vốn | Không thấy giá vốn ở mọi màn (so giá, bảng giá, phiếu) |
| C2 | **So sánh giá**: tuyến + cân TEST (4 mốc cân) | Khớp tay tính; nhãn PPXD/VAT đúng |
| C3 | Cân lẻ, cân ngoài bảng, nước không có | Làm tròn đúng; ngoài phạm vi thì báo, không đoán |
| C4 | **Tính giá nhanh**: câu gõ tự do | Không có cân thì hỏi lại, không tự lấy cân |
| C5 | Tạo phiếu báo giá, xuất file | Mã QT- theo giờ VN; xuất bị chặn khi còn mục chưa rõ |
| C6 | **Lịch sử báo giá**: mở lại phiếu | Đúng số đã lưu; ngày lập giờ VN |
| C7 | Chia sẻ link báo giá | Link mở được, đếm lượt xem |
| C8 | **Khách hàng**: thêm khách TEST, gắn phiếu | Lưu được; Sales khác không sửa nhầm |
| C9 | Sales xem giá vốn đăng nhập | Thấy giá vốn đúng chỗ |

## D. Khách hàng
| # | Bước | Mong đợi |
|---|---|---|
| D1 | Mở link báo giá công khai | Không lộ giá vốn/đại lý; trang noindex |
| D2 | Cổng khách: gửi yêu cầu báo giá | Sales thấy ở **Yêu cầu báo giá**, có badge |
| D3 | Link hết hạn / sai mã | Báo rõ, không lỗi 500 |

## E. Chung
| # | Bước | Mong đợi |
|---|---|---|
| E1 | Mỗi màn: console sạch, request không 4xx/5xx ngoài ý muốn | Sạch |
| E2 | Sales/khách gọi thẳng API của Ops (đọc code + test sẵn có, không thử trên app đang chạy) | Bị chặn (mặc định từ chối) |
| E3 | Đăng xuất / hết phiên | Về trang đăng nhập; dữ liệu cũ không còn trên màn |
| E4 | Màn hẹp 360 px ở 3 màn chính | Không tràn ngang |
| E5 | **Nhật ký**: các thao tác trên có đủ, đúng tài khoản | Đủ |

## F. Giống deploy thật
| # | Bước | Mong đợi |
|---|---|---|
| F1 | Đóng gói đúng như quy trình deploy, chạy từ thư mục trống | Chạy được, không cần file ngoài gói |
| F2 | Sao lưu → xoá dữ liệu thử → khôi phục | Dữ liệu về đúng như trước |
| F3 | Tắt máy chủ giữa lúc đang đọc file | Bật lại tự đọc tiếp, không mất file |
| F4 | Lên bản mới rồi quay về bản trước | Quay về được, dữ liệu không hỏng |
| F5 | Chạy lại 25 file trên bản cuối | 40.583 giá, khớp số liệu gốc |
