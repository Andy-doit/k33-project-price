# Thiết kế: cấu hình đọc file theo từng nhà cung cấp

Trạng thái: **bản đề xuất, chờ duyệt**. Chưa viết code.

## 1. Vấn đề

Hệ thống đoán cấu trúc file bằng quy tắc viết trong code, rút ra từ 6 file đã có. Nhà cung cấp trình bày khác đi thì phải sửa code, và có thể đọc sai mà không ai biết.

## 2. Ý tưởng

Với mỗi kiểu bảng, người dùng xác nhận **một lần** cột nào là gì. Hệ thống lưu lại và dùng cho các file sau cùng mẫu.

```
Nạp file
  ├─ Mẫu đã biết  → đọc đúng theo cấu hình
  └─ Mẫu mới      → hệ thống đề xuất cấu hình → người dùng sửa, xác nhận → lưu → đọc
```

## 3. Một cấu hình gồm

| Mục | Ví dụ |
|---|---|
| Dấu nhận dạng bảng | Chữ ở các ô tiêu đề (không lấy số, vì giá đổi theo tháng) |
| Dòng tiêu đề, dòng bắt đầu | Dòng 6, dữ liệu từ dòng 7 |
| Cột cân | A: "đến N kg", "từ N kg", hoặc khoảng "N–M" |
| Từng cột giá | B = Cali, C = ngoài Cali |
| Đơn vị | Theo lô, mỗi kg, cộng dồn mỗi 0,5kg (có thể đổi từ một mức cân) |
| Tiền tệ | VND hoặc USD |
| Của cả sheet | Xăng dầu, VAT, hệ số quy đổi thể tích |

Giá vẫn do code đọc từ ô. Người dùng và AI chỉ nói **ô nằm ở đâu và nghĩa là gì**, không nhập hay đoán giá.

## 4. Màn xác nhận

Hiện sheet gốc dạng lưới, tô màu phần hệ thống hiểu là cột cân, cột giá, tiêu đề. Bên cạnh hiện 3 dòng đọc thử: "7kg, đi Cali: 1.332.000đ theo lô". Người dùng sửa đến khi 3 dòng đúng rồi bấm lưu.

## 5. Khi nào hỏi lại

- Không tìm thấy dấu nhận dạng: coi là mẫu mới.
- Tiêu đề khớp một phần (thêm, bớt cột): hiện chỗ khác nhau và hỏi, không tự áp.
- Đọc theo cấu hình mà còn ô tiền chưa dùng: vẫn tạo câu hỏi bắt buộc như hiện nay.

## 6. Ngoài phạm vi bản đầu

- Phụ phí và ghi chú bằng câu chữ: giữ cách đọc hiện tại, vẫn phải duyệt.
- Bảng ZIP vùng xa, bảng nước–zone: giữ cách đọc hiện tại.
- PDF, ảnh chụp.

## 7. Các bước làm

| Bước | Nội dung | Ước lượng | Kết quả kiểm được |
|---|---|---|---|
| A | Bộ đọc theo cấu hình | 2–3 ngày | Viết cấu hình tay cho 3 bảng đang có, ra giá trùng 100% với hiện tại |
| B | Lưu cấu hình, nhận dạng mẫu | 1–2 ngày | Nạp lại file cùng mẫu thì không hỏi |
| C | Màn xác nhận | 3–4 ngày | Người chưa quen cấu hình được một bảng mới |
| D | Đề xuất cấu hình tự động (quy tắc, rồi AI khi cần) | 2 ngày | Phần lớn trường hợp chỉ cần bấm xác nhận |

Ước lượng là thời gian làm việc, chưa tính thời gian chờ phản hồi.

Cách đọc hiện tại **được giữ** làm phương án mặc định, nên các file đang chạy không bị ảnh hưởng.

## 8. Tiêu chí đạt

- 5 file của nhà cung cấp chưa từng thấy đọc đúng bảng giá **mà không sửa code**.
- Mỗi file mới cấu hình dưới 15 phút.
- File tháng sau cùng mẫu không phải cấu hình lại.

## 9. Cần quyết định

1. Ai được sửa cấu hình: mọi người dùng, hay chỉ người phụ trách giá? (Đề xuất: chỉ người phụ trách, vì sai một cấu hình thì sai mọi file sau.)
2. Có file thật của nhà cung cấp mới để thử không? Thiếu nó thì bước A–C vẫn làm được, nhưng không chứng minh được mục tiêu ở mục 8.
