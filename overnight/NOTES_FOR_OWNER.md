# Việc cần anh/chị quyết (họp 07:00)

1. **Push nhánh overnight?** Em không push vì repo GitHub đang public. Muốn push thì nên chuyển repo sang private trước.

## F6 — proxy báo ECONNRESET một lần (chưa tái hiện)
- Lúc gửi 5 file liền nhau, một lần tải danh sách upload qua proxy Next bị "Failed to proxy … ECONNRESET" (giao diện sẽ thấy lỗi 500). Thử lại 42 lần không ra.
- Nghi: backend dùng keep-alive 5 s mặc định của Node, proxy dùng lại socket vừa bị đóng. Cách xử lý thường dùng: đặt `server.keepAliveTimeout` (ví dụ 65 s) và `headersTimeout` lớn hơn trong backend/src/main.ts. Khi lên VPS có nginx đứng trước thì cũng cần chỉnh giá trị này cho khớp. Em không sửa vì chưa chứng minh được nguyên nhân.

## Đọc CSV lớn
- CSV 100k dòng mất ~47 s; server vẫn trả lời các request khác bình thường. Muốn nhanh hơn thì phải ghi DB theo lô lớn hơn; đây là việc lớn hơn 45 phút nên em để lại.

## Lịch sử chạy AI nằm ngoài thư mục dữ liệu
- `data/ai-runs.jsonl` (hoặc biến K33_AI_RUN_LOG) giữ chi phí mọi lần AI đọc, kể cả của bản demo. Xoá dữ liệu demo không xoá file này, nên màn "Các lần chạy file này" có thể hiện lần chạy cũ. Mỗi lần xem, máy đọc lại toàn bộ file; khi file lớn dần (hàng chục nghìn lần chạy) nên chuyển vào DB. Em không sửa.
- (F6, thêm) Sau mỗi lần khởi động lại backend, request đầu tiên qua proxy Next có thể lỗi ECONNRESET một lần (socket cũ). Khi lên VPS nên để nginx đứng trước và bật thử lại 1 lần cho GET (`proxy_next_upstream error`).

## Quyền xem cấu hình AI
- `GET /api/v1/system/ai-config` mở cho cả Sales (`@Roles(...STAFF)`), trả cả `maskedKey` và `keyHint` (đã che, chỉ lộ vài ký tự cuối). Rủi ro thấp. Nếu muốn chặt hơn: chỉ ADMIN mới nhận trường key. Em không đổi vì đó là đổi API.

## Các điểm nhỏ thấy khi rà, em không đổi (đổi hành vi/API)
- Hàng đợi nạp gộp file trùng theo mã băm (sha256): nếu nạp lại đúng file đó nhưng chọn đại lý khác thì vẫn gộp vào phiếu cũ (đại lý cũ). Cần anh quyết: gộp hay tách theo đại lý.
- Tự đổi mật khẩu (nhập mật khẩu cũ) dùng chung cơ chế khóa đăng nhập, không có khóa riêng khi nhập sai mật khẩu cũ nhiều lần. Rủi ro thấp (đã đăng nhập mới gọi được).
- Thu hồi một link chia sẻ đã thu hồi rồi sẽ ghi đè người/giờ thu hồi lần đầu. Nên trả "đã thu hồi" và giữ thông tin cũ.
- Công tắc bật/tắt AI trong app ghi `AI_ENABLED` vào file `.env` mà K33_ENV_FILE trỏ tới. Khi chạy thử cùng `.env` thật, bấm công tắc sẽ đổi file thật. Đêm nay em không bấm công tắc; muốn tắt AI thì khởi động lại backend không có `--ai`.
- Cửa API so sánh/tính giá (`/quotes/compare`, `/quotes/simulate`) không giới hạn trên cân nặng và độ dài tên vùng (cổng khách có Max 100.000 kg). Không gây sai giá (cân quá lớn bị chặn "ngoài phạm vi"), chỉ ra chữ "1e+308kg". Nên thêm `@Max(100000)` và `@MaxLength(80)`; em chưa làm vì đó là siết hợp đồng API.

## Vòng 8 (23/12 sáng)
- Mã tiền do AI đọc từ ảnh không bị giới hạn danh sách (ai-gateway dòng ~1258). Nếu AI trả mã lạ (ví dụ "US$"), câu hỏi tỷ giá sẽ không lưu được vì F32 chỉ nhận 3 chữ cái. Rủi ro thấp; có thể chuẩn hoá mã ở bước đọc ảnh.
- F37: chặn "Quản trị cuối cùng" chưa nằm trong transaction (hai admin hạ quyền nhau đúng cùng lúc). Rất khó xảy ra; nếu muốn chắc thì gói đếm + cập nhật vào `$transaction`.

## Vòng 9 (23/12 sáng, file thật)
- Cần anh/chị quyết: bảng đã duyệt mà PPXD/VAT còn "Chưa rõ", khi đại lý trả lời thì hiện phải "Tạo bản chỉnh sửa" rồi duyệt lại (có người duyệt lần 2). Có muốn cho sửa thẳng câu PPXD/VAT trên bảng đang dùng (như câu làm tròn) không? Em chưa mở vì sửa thẳng là đổi giá đang báo mà không duyệt lại.
- F45: khi chưa có AI Key, cửa sổ nạp file vẫn ghi "nội dung được gửi tới AI" và cho chọn model. Thực tế không gửi. Nên ẩn phần chọn model và đổi câu khi AI tắt; em chưa sửa vì đụng phần cấu hình AI.
- Đổi câu tỷ giá từ "nhập tỷ giá" sang "giữ ngoại tệ" không xoá tỷ giá đã lưu (tỷ giá là dùng chung mọi đại lý). Nếu muốn "giữ ngoại tệ" nghĩa là khóa lại thì cần quyết định thêm.
