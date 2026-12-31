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

## Vòng 9 (23/12 sáng, file thật)
- Cần anh/chị quyết: bảng đã duyệt mà PPXD/VAT còn "Chưa rõ", khi đại lý trả lời thì hiện phải "Tạo bản chỉnh sửa" rồi duyệt lại (có người duyệt lần 2). Có muốn cho sửa thẳng câu PPXD/VAT trên bảng đang dùng (như câu làm tròn) không? Em chưa mở vì sửa thẳng là đổi giá đang báo mà không duyệt lại.

## Đã chốt 23/12 tối
- File trùng mã băm: cùng đại lý → gộp như hiện nay (chỉ thêm cảnh báo khi chọn đại lý khác).
- Key AI: chỉ ADMIN thấy; Sales không cần.
- Sửa thẳng VAT/PPXD trên bảng đang dùng: được, theo 2 lớp (dữ liệu gốc giữ nguyên + bảng all-in áp quyết định). Chờ chốt ai được sửa. Chi tiết ở STATE.md.
- Đã sửa thêm: thu hồi link 2 lần (F69), giới hạn API so giá (F70), mã tiền AI từ ảnh (F71). F6 vẫn không tái hiện.

## Đêm 24/12 — cần anh/chị quyết

### N1. Ai được sửa thẳng VAT/PPXD trên bảng đang dùng (thiết kế 2 lớp gốc / all-in)
- Lựa chọn: (a) Ops + Quản trị; (b) chỉ Quản trị; (c) Ops sửa, Quản trị duyệt lại.
- Đêm nay: chưa làm (là tính năng mới, cần chốt người sửa). Hiện vẫn như cũ: sửa qua trả lời câu hỏi/sửa dòng trước khi duyệt; bảng đang dùng muốn đổi thì nạp lại hoặc tạo bản sửa.
- Em đề xuất (a): Ops đang là người làm bảng giá, Quản trị luôn được. Chi phí: nửa ngày – 1 ngày (lưu quyết định theo sheet, máy tính giá đọc lớp quyết định, màn bảng đang dùng, hiện giá trước/sau).
- Đổi sang lựa chọn khác: chỉ khác danh sách vai ở một chỗ (@Roles) khi làm.

### N2. 5 ảnh còn lại (F04, F15–F18) không được gửi AI đêm nay
- Lựa chọn: (a) giữ "Chờ AI đọc lại" tới khi anh/chị cho gửi; (b) cho gửi cả 5 ảnh lên AI ở lần chạy sau (mỗi ảnh 1 lần gọi).
- Đêm nay: (a) — chỉ ảnh F03 (AI#2) và file F22 (AI#1) được gửi AI theo đúng cho phép. 5 ảnh nạp khi AI tắt để kiểm app báo đúng "chưa đọc được giá", không sinh giá giả.
- Đề xuất: (b) khi cần dùng các bảng đó (chi phí nhỏ, vài nghìn token mỗi ảnh).

### N3. CSP chưa có script-src (D2)
- Lựa chọn: (a) giữ như hiện tại (đã khoá frame-ancestors, base-uri, form-action, object-src); (b) thêm script-src với nonce qua middleware Next.
- Đêm nay: (a), không đổi.
- Đề xuất: (b) khi lên VPS thật, làm cùng đợt cấu hình nginx/HTTPS; chi phí ~2–3 giờ + kiểm lại mọi trang.

### N4. Bảng hẹn ngày gặp bảng sửa áp dụng sau (F87)
- Tình huống: đã hẹn bảng tháng sau (ví dụ từ 15/01), rồi đại lý gửi bản sửa cho tháng này và Ops áp dụng ngay.
- Trước đây: tới 15/01 cả hai bảng cùng dùng, có thể còn báo giá cũ.
- Đêm nay đã làm (mặc định an toàn): bản sửa tự dùng tới 14/01; tới 15/01 bảng hẹn thay nó. Màn kích hoạt ghi rõ "Bảng này dùng tới 14/01/2027 vì đã có bảng cùng dịch vụ hẹn dùng từ 15/01/2027". Khi áp dụng mà chọn "giữ bảng cũ" thì không gắn ngày.
- Cần anh/chị xác nhận: có trường hợp nào muốn bản sửa dùng tiếp sau ngày hẹn (khi đó phải huỷ hẹn bảng kia — app chưa có nút huỷ hẹn) không? Nếu có, cần thêm nút "huỷ hẹn" (việc mới, chưa làm).
- Chưa xử lý: hai bảng cùng dịch vụ hẹn **đúng cùng một ngày** — vẫn có thể cùng dùng (rất hiếm).

### N5. Cân nặng viết "1.200" (F97, F98)
- Tình huống: tiếng Việt "1.200 kg" là một nghìn hai trăm, nhưng nhiều người (và máy) viết "1.2" là một phẩy hai. Trước đây app đọc "1.200" thành 1,2 kg — báo giá thấp nghìn lần.
- Đêm nay đã làm (mặc định an toàn, không đoán): ô cân ở So sánh giá, Tính giá nhanh và cổng khách không nhận dạng "1.200 / 12.500"; báo ngay "số nghìn viết liền (1200), số lẻ dùng dấu phẩy (30,5)". Câu tìm nhanh có "1.200kg" thì không lấy cân, tóm tắt ghi rõ. "1200", "1,2", "2.5", "30,5" vẫn đọc như cũ.
- Cần xác nhận: có muốn app hiểu luôn "1.200" là 1200 kg (theo kiểu Việt) thay vì bắt gõ lại không? Em đề xuất giữ như đêm nay: một câu nhắc rẻ hơn một báo giá sai.

### N6. Câu tìm nhanh không có cân thì app tự lấy 2 kg (D11, chưa sửa)
- Hiện tại: tóm tắt có ghi "(Cân: 2 kg)" nên không im lặng, nhưng vẫn là một số tự đặt.
- Đề xuất: không tính giá khi chưa có cân, hỏi lại. Đổi hành vi màn Tính giá nhanh nên để anh/chị quyết.

### N7. Dấu "$" đứng một mình trong câu ghi chú phụ phí (F99)
- App vốn hiểu "$" là USD ("A$" là AUD, "C$" là CAD) ở mọi chỗ đọc phụ phí; đêm nay sửa cho câu ghi chú đi cùng quy tắc đó (trước lưu "$" thô, không quy đổi được, câu hỏi tỷ giá "$" không trả lời được).
- Trên 18 file thật: 252 mục thành USD; 7 mục trong số đó nằm ở sheet chỉ có giá AUD — có thể là AUD. Mọi mục này đều ở trạng thái "chờ duyệt", người duyệt thấy tiền tệ và đổi được.
- Cần xác nhận: giữ "$" = USD, hay ở sheet chỉ có giá AUD thì hiểu "$" là AUD? Em giữ nguyên quy tắc chung, chưa đổi.

### N8. Giờ tạo bản ghi và mã bảng trước khi chạy thật (F107, D13, D15)
- Đêm nay sửa (F107): phiếu nhận, bản lưu file và bảng giá mới ghi giờ tạo thật; trước đó lưu chữ "CURRENT_TIMESTAMP" nên danh sách bảng và thông báo chờ duyệt sắp ngẫu nhiên.
- Đêm 24→25/12 (F108): dòng giá, phụ phí, bảng vùng nạp mới cũng ghi giờ thật. Còn lại: dữ liệu đã nạp trước F107/F108 vẫn lưu chữ đó. Mã bảng "BAT-…" ghi giờ UTC (lệch 7 tiếng so với mã phiếu "QT-…").
- Đề xuất: làm một lần trong đợt chuẩn bị DB chạy thật: migration đổi mặc định sang giờ máy chủ, lấp giờ cũ từ ngày nhận file, mã mới dùng giờ VN. Chi phí ~2 giờ + chạy lại golden. Không cần quyết gì về nghiệp vụ, chỉ cần chọn thời điểm.

### N9. Bảng nước → vùng ở màn Phiên bản & vùng giá (D14)
- Bảng không có cột đại lý/file: hai file cùng đại lý hiện dòng giống hệt; vùng của các đại lý khác nhau cho cùng một nước đứng cạnh nhau mà không biết của ai.
- Lựa chọn: (a) thêm cột đại lý; (b) thêm ô lọc theo đại lý, mặc định chỉ hiện bảng đang dùng. Em đề xuất (b).

## Đêm 24→25/12/2026

### N10. Hai bảng cùng dịch vụ hẹn dùng cùng một ngày (F110)
- Trước: hai bảng được hẹn cùng ngày thì tới ngày cả hai cùng được dùng để báo giá (không bảng nào bị thay).
- Lựa chọn: (a) bảng hẹn sau thay bảng hẹn trước ngay lúc hẹn (giống "file mới thay file cũ" ở bảng đang dùng); (b) từ chối hẹn, bắt Ops đổi ngày (nhưng app chưa có nút huỷ hẹn nên Ops dễ bị kẹt); (c) giữ cả hai.
- Đêm nay em làm (a), chỉ khi người duyệt chọn thay bảng cũ; chọn "giữ bảng cũ" thì vẫn để cả hai như trước. Thông báo ghi rõ "N bảng cùng dịch vụ đã hẹn dùng cùng ngày được thay bằng bảng này".
- Muốn đổi sang (b): thay đoạn "sameDayScheduled" trong candidate.service.ts activateBatch bằng ConflictException; ~15 phút. Nên đi cùng nút "huỷ hẹn" (N4).

### N11. Giá ngoại tệ có 3 số lẻ (F116)
- Tình huống: NCC ghi giá USD/EUR dạng 4,125 hay 3,375 (3 số lẻ). Trước đêm nay, ô số kiểu này bị đọc gấp 1000 lần (4,125 USD thành 4125 USD; cột trộn còn thành tiền đồng), không có cảnh báo. Đã sửa (F116), file thật hiện chưa có bảng cước nào dính.
- Còn một điểm cần chọn: giá ngoại tệ đang được làm tròn 2 số lẻ khi lưu (quy ước có sẵn), nên 3,375 lưu thành 3,38; chữ gốc ô vẫn lưu để đối chiếu.
- Lựa chọn: (a) giữ làm tròn 2 số lẻ (tiền cent) như hiện nay; (b) giữ đúng số lẻ của file (tối đa 4 số), chỉ làm tròn khi ra báo giá.
- Đêm nay em giữ (a), không đổi. Em nghiêng về (b) vì không sửa giá gốc của NCC; đổi ở roundMoney (parser.dispatcher.ts) và 3 chỗ làm tròn trong rate-tables.ts / fee-sheets.ts, kèm chạy lại toàn bộ file mẫu; ~1 giờ.

### N12. Tên người duyệt lưu kèm phụ phí / bảng giá (rà be-audit, không sửa)
- Hiện tại: cột "người duyệt" (verified_by) lấy tên do trình duyệt gửi lên — tên gõ gần nhất trên máy đó (hoặc ô tên trong hộp thoại duyệt), không lấy từ tài khoản đang đăng nhập. Máy dùng chung thì tên có thể sai người; duyệt hàng loạt khi chưa ai gõ tên thì ghi "Chưa ghi tên".
- Không mất dấu vết: Nhật ký thao tác (Quản trị) vẫn ghi đúng tài khoản thật cho mọi lần duyệt.
- Lựa chọn: (a) giữ như hiện nay; (b) máy chủ ghi tên tài khoản đăng nhập, tên gõ tay (nếu có) ghi kèm làm ghi chú. Em nghiêng về (b); đổi ở candidate.service (các hàm duyệt/giữ/kích hoạt) + màn hiển thị, ~1–2 giờ, cần chạy lại luồng duyệt.

### N13. RAM cho VPS (số đo đêm nay, dùng khi chọn gói)
- Đọc file Excel chạy trong worker giới hạn 1 GB (file quá nặng thì worker dừng, máy chủ vẫn chạy — F130).
- "Tra file gốc" giữ bản đọc của tối đa 3 file gần nhất trên tiến trình chính: file lớn nhất đang có ~110–120 MB mỗi file → tối đa ~360 MB (đo F06/F07/F08/F19).
- Cộng Node + Next + SQLite: em đề xuất VPS tối thiểu 4 GB RAM cho app này (2 GB dễ hết bộ nhớ khi vừa nạp file lớn vừa tra cứu). Nếu chỉ có 2 GB: (a) hạ K33_CPU_WORKER_HEAP_MB xuống 512 (file rất lớn có thể không đọc được, sẽ báo "quá nặng") hoặc (b) giữ 1 GB và thêm swap 2 GB.

### N14. File đã bị "Từ chối" thì không nạp lại được (F134)
- Hiện tại: từ chối một bảng rồi nạp lại đúng file đó (cùng nội dung) → app dùng lại bảng đã hủy, không đọc lại. Từ đêm nay app nói rõ "(bảng này đã hủy)" và chỉ cho "Mở xem". Muốn đọc lại phải sửa file (lưu lại để nội dung khác đi).
- Lựa chọn: (a) giữ như hiện nay (từ chối là loại hẳn file đó); (b) nạp lại file đã từ chối thì tạo bảng mới chờ duyệt (bảng hủy giữ làm lịch sử). Em nghiêng về (b) nếu Ops hay bấm nhầm "Từ chối"; đổi ở intake.service (nhánh file trùng) + test, ~1 giờ.

### N15. Số rất nhỏ trong cột giá bị bỏ qua không báo (D25)
- Hiện tại: ô số trong cột giá nhỏ hơn 0,5 (ngoại tệ) hoặc 1.000 (VND) bị coi là không phải giá và bỏ qua, không hiện ở "ô chưa đọc".
- Lý do có ngưỡng: tránh nhận nhầm số vùng, số cân, số thứ tự thành giá.
- Đo trên 18 file Excel thật: không ô giá nào bị bỏ vì ngưỡng; 20 ô dưới ngưỡng duy nhất (F02) là cột cân nặng, không phải giá.
- Lựa chọn: (a) giữ như cũ; (b) vẫn bỏ khỏi bảng giá nhưng liệt kê vào "ô chưa đọc". Theo số đo, (b) hiện chỉ sinh 20 ô báo thừa (cột cân) mà không cứu được giá nào → em đề xuất (a), xem lại khi có nhà cung cấp báo giá rất nhỏ (vd. USD/kg dưới 0,5).

### N16. "Giữ song song bảng giá cũ" cho file cùng dịch vụ (F141)
- Hiện tại (sau F141): nếu hai file của một nhà cung cấp cùng sheet giá mà vẫn chọn "Giữ song song", app hiện giá của bảng nạp sau cùng, gắn cảnh báo "đang có N bảng giá dùng song song" và **không cho gửi khách** dịch vụ đó cho tới khi ngừng một bảng.
- Lý do không làm hơn: hai bảng đang trùng mã dịch vụ (mã dựng từ nhà cung cấp + tên sheet + cột). Cho cả hai cùng báo giá thì phải đổi cách đặt mã, ảnh hưởng phụ phí xăng theo dịch vụ, báo giá đã lưu, ma trận giá — là thiết kế lại, ngoài phạm vi đêm nay.
- Cần anh quyết: (a) giữ như hiện tại (an toàn, phải ngừng một bảng mới gửi khách được); (b) khi chọn "Giữ song song" mà file cùng dịch vụ thì app từ chối và gợi ý "Thay bảng cũ cùng dịch vụ"; (c) cho hai bảng cùng báo giá như hai lựa chọn riêng (cần đổi mã dịch vụ, việc lớn). Em đề xuất (b) nếu "Giữ song song" chỉ dùng cho file khác dịch vụ; (a) nếu có lúc cần giữ tạm cả hai.

### N17. Ảnh ghi "Min 1kg" (D26)
- Hiện tại: AI đọc dòng "Min 1kg" của ảnh thành mức 1 kg. Hàng dưới 1 kg bị chặn "ngoài phạm vi", hàng 1,5 kg bị chặn "khoảng hở", chờ người trả lời câu hỏi bước cân. Không có giá sai, chỉ thiếu báo giá cho hàng nhẹ.
- Lựa chọn: (a) giữ, người duyệt trả lời câu hỏi bước cân/cân tối thiểu; (b) làm thêm: khi đọc ảnh mà thấy "Min X kg" thì ghi cân tối thiểu X kg (hàng nhẹ hơn tính X kg) và vẫn hỏi lại để xác nhận. Em đề xuất (b) ở đợt sau.

### N18. Cập nhật cấu trúc DB khi deploy bằng `prisma db push` (R59)
- Hiện tại: `deploy/remote-deploy.sh` sao lưu DB rồi chạy `prisma db push` không có `--accept-data-loss` — thay đổi nào làm mất dữ liệu thì deploy dừng, bản đang chạy không bị đụng. Các file `backend/prisma/sql/*.sql` chỉ để tham khảo, không có bảng ghi "đã chạy migration nào".
- Rủi ro: quy tắc BE-1 muốn migration là nguồn duy nhất của cấu trúc DB. Với `db push`, đổi tên cột sẽ thành xoá + tạo (deploy dừng, phải xử lý tay); không có lịch sử cấu trúc theo phiên bản để quay lại.
- Lựa chọn: (a) giữ `db push` cho giai đoạn dùng thử (một máy, SQLite, có sao lưu trước deploy) — em đề xuất; (b) chuyển sang `prisma migrate` (tạo migration gốc từ cấu trúc hiện tại, deploy chạy `migrate deploy`) trước khi có dữ liệu thật lâu dài. Chi phí (b) ~2–3 giờ + chạy lại toàn bộ test; nên làm cùng đợt chuẩn bị DB chạy thật ở N8.

### N19. Máy chủ chưa hỏi lại khi giá sửa tay lệch rất xa giá cũ (R73)
- Hiện tại: sửa giá một dòng chỉ bị chặn ≤ 0 hoặc quá lớn. Màn hình đã hỏi lại khi gõ kiểu "4,125" với tiền ngoại (F156), nhưng gọi thẳng API hoặc gõ nhầm "1200000" thay vì "120000" vẫn được lưu. Mọi lần sửa đều ghi lịch sử (giá cũ → giá mới, người sửa) và bảng phải được duyệt mới dùng, nên vẫn tìm lại và sửa được.
- Lựa chọn: (a) giữ như hiện tại; (b) làm thêm: khi giá mới lệch quá ×10 hoặc ÷10 so với giá đọc từ file thì máy chủ trả 409 "Giá lệch nhiều, xác nhận lại", và người sửa phải bấm xác nhận mới lưu (giống chặn tỷ giá bất thường). Em đề xuất (b) ở đợt sau. Đây là hành vi mới nên đêm nay em chưa làm.

### N20. Giá tiền đồng rất nhỏ trong file CSV (D29)
- Hiện tại: CSV dạng cột (weight; rate) nhận cả giá 99,5 đ hay bảng ghi "tính theo nghìn đồng" (120 = 120.000 đ) thành giá thật, chỉ hỏi PPXD/VAT như thường. CSV dạng bảng nhiều vùng và Excel thì bỏ giá dưới 1.000 đ. Các dòng CSV bị bỏ không được báo. 25 file thật hiện không có CSV nên chưa gặp.
- Cần anh/chị chốt: có loại cước nào dưới 1.000 đ (ví dụ cước xe tải nội địa theo kg) không?
- Lựa chọn: (a) không có → dùng chung ngưỡng 1.000 đ cho mọi CSV và báo "N dòng bị bỏ vì giá quá nhỏ" thành câu hỏi chặn duyệt; (b) có → giữ dòng nhưng thêm câu hỏi chặn duyệt "giá dưới 1.000 đ, có phải bảng tính theo nghìn đồng?". Em đề xuất (b) vì không bỏ dữ liệu.

## Đêm 25→26/12/2026

### N21. Sao lưu ra ngoài VPS: chọn nơi lưu
- Hiện tại: `deploy/backup-offsite.sh` đã sẵn (rclone, chạy đúng với bản Docker khi đặt `SHARED=/opt/k33`), nhưng chưa bật vì cần tài khoản nơi lưu của anh/chị. Mất VPS là mất cả DB lẫn các bản sao lưu trên VPS.
- Script cố ý không xoá bản cũ ở nơi lưu (đúng quyết định giữ toàn bộ dữ liệu): mỗi đêm thêm một bản DB nén, nên dung lượng ở nơi lưu tăng dần theo ngày.
- Cần chốt: (1) nơi lưu (Google Drive, Backblaze B2 hoặc S3); (2) có đặt quy tắc tự dọn ở nơi lưu không (ví dụ giữ 90 ngày). Mặc định em để: chưa bật, không dọn.

### N22. Báo khi app ngừng chạy: đặt một secret
- Đã có workflow `uptime.yml` (15 phút gọi trang kiểm tra một lần, lỗi 3 lần liền thì workflow đỏ, GitHub gửi mail). Nó chỉ chạy khi có secret `UPTIME_URL` = `http://<IP của VPS>` (có tên miền thì nên đổi sang `https://<tên miền>`; để nguyên IP vẫn chạy vì kiểm tra đi theo chuyển hướng sang tên miền — F200).
- Lưu ý: GitHub tự tắt lịch chạy của repo công khai nếu 60 ngày không có commit nào.

### N23. Tắt đăng nhập SSH bằng mật khẩu
- Sau khi thêm khoá SSH của anh/chị vào VPS: `sudo bash deploy/docker/k33.sh ssh-key-only` (gõ `co` để xác nhận). Lệnh từ chối nếu chưa có khoá của người dùng, và `ssh-key-only off` để mở lại. Hướng dẫn từng bước cho Windows ở `docs/TRIEN_KHAI_DOCKER.md` mục 9.

### N24. PR tự động của Dependabot (thư viện và image Docker)
- Từ nay Dependabot mở PR hằng tuần cho npm và cho image gốc Node/Caddy (image đã ghim đúng bản, F192). Gộp PR vào main = VPS tự deploy và app khởi động lại khoảng 1 phút (trang tự kết nối lại, F196).
- Đề xuất: gộp vào lúc không ai dùng (tối), sau khi CI + Docker trên PR xanh.

### N25. Dung lượng ổ đĩa cho DB và bản sao lưu
- Đo trên bản thử đủ 25 file (mỗi file một phiên bản): DB khoảng 0,7 GB. Phần lớn là danh sách mã ZIP vùng xa (~0,3 GB kể cả chỉ mục) và bản chép từng dòng sheet để xem ô gốc (~0,3 GB kể cả chỉ mục).
- Giữ tối đa 7 bản tự động + 5 bản trước khi cập nhật + 5 bản tay = 17 bản, mỗi bản bằng cỡ DB → khoảng 12 GB lúc đầu. Theo quyết định giữ hết dữ liệu, mỗi lượt cập nhật đủ 25 file thêm khoảng 0,7 GB vào DB (và vào mỗi bản sao lưu).
- Bản sao lưu nén rất tốt: 0,7 GB → 77 MB (gzip mức nhanh, 2 giây).
- Mặc định đã áp dụng: giữ nguyên (sao lưu không nén). Đã có chặn: ổ không đủ chỗ thì bỏ sao lưu và ghi lý do, không làm đầy ổ.
- Với ổ VPS 35 GB (ghi trong STATE 25/12): còn trống cho dữ liệu ước khoảng 25–27 GB (em ước, chưa đo trên VPS). DB 0,7 GB → 17 bản ≈ 12 GB, ổn. Nhưng khi DB lên khoảng 1,4 GB (sau một lượt cập nhật đủ file nữa) thì 17 bản ≈ 24 GB, sát giới hạn; từ đó bước chặn sẽ bỏ qua sao lưu (có ghi log) → **có thể mất sao lưu trong 1–2 tháng nếu không làm gì**.
- Cần anh/chị quyết (nên trước lượt cập nhật lớn tiếp theo): (a) cho em đổi sang sao lưu nén (bản sao nhỏ ~9 lần; cần đổi cả lệnh khôi phục trong k33.sh và diễn tập lại), hoặc (b) giảm số bản giữ (ví dụ 3 / 2 / 2), hoặc (c) tăng ổ VPS. Sao lưu ra ngoài VPS (N21) nên gửi bản nén.

## Sáng 26/12/2026

### N26. Bảng "So sánh giá" rất dài khi đủ 25 bảng đang dùng (D34)
- Đo trên bản sao dữ liệu thật (mọi bảng coi là đang dùng): tuyến "Đa vùng" có 595 lựa chọn, vẽ hết một lần; trình duyệt đứng khoảng 0,3 s × 2 trên máy nhanh (máy yếu có thể 1 s trở lên). Từ lúc bấm tới khi thấy bảng khoảng 2,6 s.
- Cần chọn cách hiện: (a) giữ nguyên; (b) hiện 100 dòng rẻ nhất + nút "Xem thêm"; (c) chia trang như "Bảng giá đang dùng". Em đề xuất (b): Sales thường chỉ cần các giá đầu, không mất dòng nào.
- Mặc định đang áp dụng: (a) giữ nguyên, không đổi giao diện.

### Đã xử lý, mục cũ ở trên không còn đúng
- **N25 đã chọn (a) sao lưu nén** (trưa 26/12, anh/chị bảo "hoàn thiện"; F224): mọi bản sao lưu mới là `.db.gz`, nhỏ khoảng 9 lần (DB 670 MB → 74–78 MB). 17 bản ≈ 1,3 GB thay vì ≈ 12 GB. Lúc sao lưu cần chỗ tạm bằng cỡ DB. Khôi phục nhận cả `.db.gz` lẫn bản `.db` cũ, mất khoảng 20–30 s. Đã diễn tập trên Docker (Linux) với dữ liệu đủ 25 file. Chưa chạy trên VPS thật.
- **N26 đã chọn (b)** (F223): So sánh giá hiện 100 lựa chọn rẻ nhất, có "Xem thêm 100", "Xem tất cả" và "Thu gọn", không mất dòng nào.
- R114 (dòng "Đang tải…" ở màn nội bộ) đã sửa (F222).
- Mới: màn Trợ lý có nút **"Cho AI đọc cả N file"** (F225, F227) cho mọi file nạp lúc chưa có key: ảnh/PDF và Excel đang chờ duyệt (CSV không qua AI nên không có). Chỉ hiện khi AI đã bật và có key. Excel đọc lại giữ câu đã trả lời, giá sửa tay, phụ phí đã duyệt nếu file vẫn ra đúng số cũ; chỗ nào ra số khác thì kết quả ghi rõ bảng nào để sửa lại.
- D32 ("Tạo bản chỉnh sửa" giữ khoá 29 s) đã sửa sáng 26/12 (F216).
- "Quyền xem cấu hình AI": người không phải Quản trị nay nhận `maskedKey` rỗng (kiểm lại đêm nay bằng tài khoản Sales TEST).
- Số bản sao lưu giữ lại (26/12 trưa, theo ý anh/chị): 4 tự động / 2 trước cập nhật / 2 tay, tối đa 8 bản ≈ 0,6 GB khi DB 0,7 GB. Bản `k33_truoc_khi_khoi_phuc_…` vẫn giữ hết.

## Đêm 26→27/12/2026
- **N27 — Báo giá cho ngày gửi sau khi bảng mới có hiệu lực (F232).** Hiện: So sánh giá với "Ngày gửi" trong tương lai chỉ dùng bảng đang dùng phủ ngày đó; bảng mới đã duyệt nhưng "Chờ hiệu lực" không được dùng, đại lý đó biến mất khỏi danh sách, không có câu giải thích. Lựa chọn: (a) dùng luôn bảng chờ hiệu lực cho ngày gửi từ ngày hiệu lực (đúng giá hơn; đổi cách chọn bảng ở ~6 chỗ tính tiền, khoảng 2–3 giờ kể cả test); (b) chỉ nhắc "Đại lý X có bảng mới từ dd/mm, chưa dùng để báo trước" (khoảng 1 giờ); (c) giữ như hiện tại. Đêm nay: đã làm (b) — màn Tính giá nhanh nhắc bảng chờ hiệu lực và câu lỗi nêu ngày hiệu lực; cách tính tiền không đổi. Đề xuất: (a) nếu Sales hay báo giá trước cho tuần sau. Đổi: báo em làm (a), hoặc bỏ dòng nhắc.
- **N28 — Mức lời sàn cho Sales được xem giá vốn (F235).** Hiện: Sales **không** xem giá vốn không báo được dưới mức lời của khách/tuyến; Sales **được** bật "Xem giá vốn" thì hạ được (như Ops/Quản trị). Lựa chọn: (a) giữ (tin người được bật quyền); (b) chặn mọi Sales, chỉ Ops/Quản trị được hạ (sửa 1 dòng + test, ~20 phút). Đêm nay: giữ (a), chỉ sửa câu chữ màn Mức lời cho đúng. Đổi: báo em làm (b).
- **N29 — Hạn phiếu khi giá có VAT 8% (F240, đã sửa đêm nay).** Trước: phiếu lập 25–31/12 ghi hạn 7 ngày, sang tới 01–07/01/2027, dù VAT 8% hết sau 31/12/2026 (máy khóa giá 8% cho hàng gửi từ 01/01). Nay: phiếu có giá "Gồm VAT 8%" hết hạn chậm nhất 31/12/2026; phiếu đã lưu trước đây không đổi. Nếu nhà nước gia hạn mức 8%: sửa ngày `REDUCED_VAT_UNTIL` trong backend/src/domain/vat-policy.ts (một chỗ, cả khóa giá lẫn hạn phiếu theo đó). Chưa xử lý: giá file đã gồm sẵn VAT 8% ("VAT đã gồm trong giá file") — máy không biết đại lý có đổi giá sang năm không; đề xuất nhắc Ops hỏi đại lý. Đổi: báo em nếu muốn giữ đủ 7 ngày như cũ.
- **N30 — CẦN LÀM TRƯỚC 01/01/2027: bảng có VAT 8% sẽ bị khóa báo giá.** Máy (từ trước, đúng thiết kế) khóa mọi giá "cộng VAT 8%" cho hàng gửi từ 01/01/2027, chờ xác nhận mức VAT mới. Trên DB thử bằng file thật: 9/19 bảng có dòng VAT 8% chưa gồm trong giá (5.089/40.549 dòng) → khoảng một nửa bảng sẽ báo "Tạm khóa" từ 01/01. Lựa chọn: (a) nhà nước gia hạn mức 8% → sửa `REDUCED_VAT_UNTIL` trong backend/src/domain/vat-policy.ts rồi deploy; (b) không gia hạn → Ops mở từng bảng: "Tạo bản chỉnh sửa" → sửa VAT của các sheet thành 10% → duyệt, chọn ngày hiệu lực 01/01/2027 (bảng tự lên dùng 0h ngày đó). Em không tự đổi: đây là quyết định thuế. Đề xuất: theo dõi văn bản, nếu tới 30/12 chưa có gia hạn thì làm (b).
- **N31 — Hai màn cũ không còn dùng (ghi nhận, không xoá).** GuidedIntakeWizard và ClarificationChecklistPanel trong frontend không được màn nào mở, nhưng vẫn còn câu chữ cũ (VD nút "Tạo Bộ Skill Đại Lý"). Không ảnh hưởng người dùng. Đề xuất: xoá trong một lần dọn code riêng (cần anh/chị đồng ý vì là xoá file). Đổi: báo em xoá.
- **N32 — Nhật ký: cột "Đối tượng" hiện mã máy (R123).** Một số dòng hiện mã dạng UUID thay vì tên khách/phiếu/người dùng. Không sai dữ liệu, chỉ khó đọc. Đề xuất: hiện tên kèm mã (khoảng 1 giờ, chỉ đổi phần hiển thị). Đổi: báo em làm.
- **N33 — Câu trống khi chưa có bảng nào đang áp dụng (R124).** Màn Bảng giá đang dùng và Tính giá nhanh bảo "duyệt bảng ở mục Kiểm duyệt"; Sales được xem giá vốn không có màn đó. Chỉ hiện khi cả hệ thống chưa có bảng nào (không xảy ra khi đang dùng thật). Đề xuất: thêm "hoặc nhờ Ops" cho Sales khi tiện (khoảng 15 phút).
- **N34 — NÊN LÀM SỚM: repo GitHub đang công khai và có tên đại lý, tên file bảng giá thật (có từ trước, không phải đêm nay).** Kiểm lúc 02:25: trang GitHub của repo mở được không cần đăng nhập. Quét bằng danh sách tên đại lý + tên file lấy từ DB thử (không in tên ra đâu): (1) log test cũ trong `overnight/evidence/iter-4…6/` (thêm từ 23/12) có tên file bảng giá thật, khoảng 300 dòng; (2) code nhận diện đại lý (`backend/src/domain/partner-code.ts`, `scripts/golden-benchmark.js`…) có tên/mã đại lý — đây là một phần cách máy nhận ra đại lý. Không có giá, không có khoá/mật khẩu. Thay đổi đêm nay: 0 dòng khớp. Lựa chọn: (a) chuyển repo sang **Private** (GitHub → Settings → General → Danger Zone → Change visibility). CI/Docker/Deploy vẫn chạy; tài khoản GitHub Free có 2.000 phút Actions mỗi tháng cho repo riêng; mỗi lần push chạy CI + Docker + Deploy, thời gian thật xem ở tab Actions. (b) giữ công khai, xoá log cũ: không đủ, vì lịch sử git vẫn còn; muốn sạch hẳn phải viết lại lịch sử (force push), em không làm. Em không tự đổi: em không có quyền sửa cài đặt repo. Đề xuất: (a).
- **N35 — QUAN TRỌNG: bản đêm nay CHƯA lên production (đã push rồi tự hoàn tác).** 04:59 push e4133db lên main (đủ 7/7 cổng). CI xanh nhưng workflow Docker đỏ ở bước "Chạy" (`docker compose up --wait`) chỉ sau 17 giây, nên Deploy tự bỏ qua, production không đổi. Theo quy tắc đêm nay, 05:03 em push commit hoàn tác b96e3d6 (cây file giống hệt 6a69de2); CI + Docker + Deploy của b96e3d6 đều xanh; 05:06 production trả trang 200, readiness READY. Chưa rõ nguyên nhân: log của GitHub phải đăng nhập mới đọc được (máy em không có `gh`, không có Docker); trên máy em, các bước migrate, backend và frontend bản build sạch với DB trống đều chạy được, không sập (lỗi xảy ra ở giây 17, đúng lúc frontend bắt đầu chạy); đêm nay không đổi Dockerfile, compose, cấu hình FE, schema. Có thể là lỗi chập chờn của máy GitHub, cũng có thể là lỗi thật. Cách làm: (1) mở lượt Docker đỏ https://github.com/Andy-doit/k33-project-price/actions/runs/52014776324 → bước "Chạy" và "Log khi lỗi" xem container nào lỗi; (2) nếu là lỗi chập chờn: trên main chạy `git revert --no-edit b96e3d6` rồi push (đưa lại đúng code đêm nay; CI/Docker/Deploy tự chạy); nếu là lỗi thật: gửi em đoạn log. Lưu ý: gộp nhánh overnight/2026-12-27 vào main KHÔNG đưa code về (commit hoàn tác vẫn thắng), phải revert commit hoàn tác. Tài liệu docs/huong-dan (commit 9f4317a) chỉ có trên nhánh, chưa push.

## Sáng 27/12/2026 (nhánh fix/2026-12-27-day từ main 26a4079)
- **N35 xong:** 08:02 đã đưa lại code đêm nay (26a4079 = hoàn tác b96e3d6 + gộp nhánh), CI + Docker + Deploy xanh, production có câu mới của F244. Lần Docker đỏ lúc 04:59 nhiều khả năng là chập chờn (cùng code, lần sau xanh).
- **N31 xong** (7395d3c, xóa 2 component không dùng). **N32 xong** (F247). **N33 xong** (F245). R120 xong (F246).
- Còn chờ anh/chị quyết: N27, N28, N29, N30 (VAT 8% trước 01/01/2027), N34 (chuyển repo sang Private).
- **N36 — Hẹn ngày kiểu "Thay tất cả bảng cũ" (F268, ghi nhận).** "Đã có bảng thay" nay chỉ tính bảng hẹn ngày **cùng dịch vụ** với bảng sắp hết hạn (cùng quy tắc lúc áp dụng thay bảng). Nếu anh/chị cố ý hẹn ngày một bảng để thay **tất cả** bảng cũ của đại lý, các bảng khác dịch vụ vẫn hiện lời nhắc "xin file mới" cho tới ngày thay. Ngược lại, tới ngày đó máy vẫn tự đánh dấu "đã thay" mọi bảng của đại lý hết hạn đúng hôm trước (cách có từ trước, chưa đổi), kể cả bảng khác dịch vụ tình cờ hết hạn cùng ngày; bảng đó đằng nào cũng đã hết hạn nên không mất giá đang dùng, nhưng sẽ không còn lời nhắc "đã hết hạn". Chọn nhắc thừa trước ngày vì ít hại hơn im lặng khi một dịch vụ sắp hết giá. Muốn chặt hơn cần ghi lại lúc hẹn ngày là thay bảng nào (thêm một cột, khoảng nửa ngày).
- **N37 — Lời nhắc "bảng chờ hiệu lực" ở Tìm nhanh (F267, ghi nhận).** Nay chỉ nêu bảng chờ có dòng cùng tuyến/hãng đang hỏi và mỗi đại lý một lần. Bảng nhiều vùng (theo zone) vẫn được nêu khi hỏi bất kỳ nước nào, giống cách máy đang lọc bảng đang dùng ở bước này.
- **N38 — Thẻ máy trong ghi chú ô giá (F257/F270).** Ô sửa ghi chú chỉ cho sửa phần chữ; các thẻ máy ([CONF:…], [PRICE_FLOOR:…], [VAT_COND:…]…) được giữ khi lưu và không xoá được qua ô này (máy tính giá đọc các thẻ đó). Chữ viết hoa trong ngoặc của file như "[DDP]" vẫn hiện và sửa được như chữ thường.
- **N39 — Bản sửa đã duyệt nhưng chưa áp dụng (F274, ghi nhận).** Máy nay chặn tạo bản sửa thứ hai khi bảng đã có bản sửa **chưa duyệt** (chờ duyệt hoặc AI chưa đọc được; nút đổi thành "Mở bản vN đang sửa"). Nếu bản sửa v2 đã **duyệt** hoặc **hẹn ngày** mà chưa tới ngày áp dụng, bấm "Tạo bản chỉnh sửa" trên bản đang dùng v1 vẫn tạo bản v3 chép từ v1 (không có phần đã sửa ở v2); áp dụng v3 sau thì phần sửa của v2 mất. Cách làm đúng lúc này: mở bản v2 rồi tạo bản chỉnh sửa từ v2. Muốn máy tự chặn luôn trường hợp này thì cần quyết: chặn hẳn, hay tự chép từ bản đã duyệt mới nhất.
- **N40 — Lúc đang "Đọc lại file" một bản sửa (F277, ghi nhận).** Trong khoảng một phút máy đọc lại bản sửa v2, người khác bấm "Tạo bản chỉnh sửa" trên bản đang dùng vẫn tạo được v3, ra hai bản nháp. Không chặn lúc này vì nếu lần đọc lại bị đứt, bản v2 kẹt ở trạng thái "đang nạp" mà không từ chối được, chặn thì bảng không bao giờ tạo được bản sửa nữa. Hai người cùng bấm đúng phút đó thì hiếm; nếu gặp, từ chối một trong hai bản.
- **N41 — Đại lý mới chỉ có bảng hẹn ngày (ghi nhận, chưa đổi).** Thử với đại lý mẫu mới: bảng duyệt với ngày hiệu lực 01/01/2027 thì trước ngày đó dịch vụ của đại lý này không có trong Tìm nhanh và So sánh giá (kể cả khi chọn ngày gửi sau 01/01), vì hai màn này chỉ lấy bảng đang áp dụng. Quản trị/Ops vẫn "Tính thử" được bảng đó ở ô Nguồn giá. Nếu anh/chị muốn Sales báo trước giá cho chuyến gửi sau ngày hiệu lực, cần quyết thêm (ví dụ So sánh giá có ô ngày gửi).
- **N42 — Xóa ghi chú mức lời (F283/F290).** Lưu lại một tầng mà để trống ô ghi chú thì giữ ghi chú cũ; muốn bỏ ghi chú thì bấm "Xóa ghi chú" trên dòng đó (máy chỉ xoá ghi chú, giữ nguyên mức lời đang lưu, có ghi nhật ký). Xoá cả tầng và xoá ghi nhớ đại lý nay đều hỏi lại trước khi xoá.
- **N43 — Cần quyết: mức lời cho bảng đa vùng (MULTI_ZONE) (ghi nhận, chưa đổi).** Mức lời theo tuyến đang áp theo **mã tuyến của bảng giá**. Bảng đa vùng (vd. UPS theo Zone) có mã riêng "MULTI_ZONE", nên khi So sánh giá đi Mỹ, lựa chọn đa vùng dùng mức của khách/mặc định chứ không dùng mức riêng của tuyến USA. Ví dụ: USA 30%, mặc định 10% → lựa chọn UPS đa vùng tính 10%, và Sales không xem giá vốn được báo thấp tới 10%. Nếu muốn lựa chọn đa vùng dùng mức của tuyến khách đang hỏi, báo em đổi; hoặc đặt một tầng riêng cho "Đa vùng (Zone)" ở màn Mức lời.
- **N44 — Chọn đích danh bảng đang dùng đã hết hạn qua API — ĐÃ SỬA 27/12 chiều (F304, 64bc015).** Gửi thẳng mã bảng (batch_id) của một bảng đang áp dụng mà ngày gửi nằm ngoài hạn của bảng thì giờ chỉ được tính thử (phiếu NHAP-), so sánh giá không cho gửi khách. Trên giao diện vốn không bấm ra được.
- **N45 — Tên đại lý có dấu trong tên phụ phí trên phiếu khách (ghi nhận, sửa sau).** Phiếu khách ẩn tên phụ phí nếu lẫn mã đại lý, nhưng so khớp chưa bỏ dấu: một phụ phí file ghi kèm tên đại lý có dấu (vd. "Phụ phí <tên đại lý>") có thể hiện trên link/cổng khách. Sửa vội (so khớp bỏ dấu) dễ che nhầm các tên phụ phí bình thường, nên để sau đợt này và thử trên dữ liệu thật ở máy em trước.
- **N46 — Lỗi cũ ở phần hẹn ngày / thay bảng (F299–F303, ghi nhận, sửa đợt sau).** Rà 27/12 chiều thấy 5 lỗi có từ trước (đang có trên production, không do đợt này): (1) đổi ngày hiệu lực của bảng đang "chờ hiệu lực" sang ngày muộn hơn làm khoảng giữa không có giá và bảng cũ không bị thay; (2) "Thay tất cả" có thể lấy nhầm ngày cắt từ bảng hẹn của dịch vụ khác; (3) hai người cùng bấm áp dụng một bảng hẹn ngày thì người sau ghi đè mà không bị báo — **đã sửa chiều 27/12 (F301): người sau nhận báo "vừa được người khác xử lý"**; (4) máy chủ tắt đúng ngày hiệu lực khi có hai bảng hẹn nối nhau thì bảng đầu kẹt; (5) **bảng CSV hoặc ảnh không có tên sheet của cùng đại lý bị coi là cùng dịch vụ**, nên áp dụng bảng CSV dịch vụ B với "Thay bảng cũ cùng dịch vụ" sẽ thay luôn bảng CSV dịch vụ A. Cách tránh tạm cho Ops: với bảng CSV/ảnh của dịch vụ khác, chọn "Giữ song song bảng cũ"; không đổi ngày của bảng đang chờ hiệu lực, muốn đổi thì báo em. (Chiều 27/12 em đã thử sửa (1) và (5) nhưng rà lại thấy cách sửa có thể gây lỗi khác nặng hơn — vd. kéo dài hạn của bảng cũ quá ngày đại lý ghi — nên đã hoàn tác; (1), (2), (5) cần lưu thêm thông tin lúc hẹn/thay bảng, sẽ làm đợt sau. (4) chỉ xảy ra khi máy chủ tắt đúng ngày.)
- **N47 — Cần quyết: phân quyền (rà 27/12 chiều, lỗi/thiết kế có từ trước, chưa đổi).** (1) Sales chưa được xem giá vốn vẫn thấy giá bán và % biên lãi (tự chọn ở ô "Biên lãi"), nên chia ngược ra được giá vốn trọn gói (giá bán ÷ (1 + %)). Muốn che hẳn thì phải bỏ ô % biên lãi khỏi màn Sales và chỉ cho chọn theo mức chính sách — báo em nếu muốn. (2) Khách được chuyển sang Sales khác thì Sales cũ vẫn xem và tạo link được cho các phiếu mình đã lập cho khách đó. Nếu muốn Sales cũ mất quyền ngay, báo em. (3) Hiếm: Ops đóng yêu cầu báo giá đúng lúc Sales đang tính giá cho yêu cầu đó thì yêu cầu có thể bị mở lại thành "Đã báo giá" và khách xem được phiếu — **đã sửa chiều 27/12 (F305): yêu cầu đã đóng thì giữ nguyên đóng.** (1) và (2) vẫn cần bạn quyết.
- **N48 — So sánh giá mất 2,5–3,5 giây khi có nhiều bảng đang dùng (đo 27/12 tối, chưa đổi).** Trên bản sao 19 bảng thật (khoảng 40 nghìn giá) ở máy em, mỗi lần so sánh giá mất 2,5–3,5 giây; bản trên production chạy cùng code nên cũng cỡ đó khi số bảng tương tự. Phần lớn thời gian là đọc mọi dòng giá đang dùng từ DB rồi mới lọc theo nước. Đề xuất: lọc theo nước/tuyến ngay khi đọc DB (ước 2–3 giờ làm + đối chiếu giá trước/sau trên dữ liệu thật). Chưa làm tối nay vì đụng đường tính giá. Không cần bạn làm gì nếu 3 giây vẫn chấp nhận được.
- **N49 — Danh sách vùng xa dạng "khoảng mã bưu chính" (từ mã – đến mã) chưa đọc được (ghi nhận, chưa đổi).** Một file thật có sheet vùng xa ghi theo khoảng mã (hơn 100 nghìn ô). App không đọc sheet này, hỏi Ops "Có cần dùng bảng này không?"; chọn "Có cần dùng" thì mọi báo giá của bảng đó nhắc "Chưa đọc được bảng mã vùng… hãy đối chiếu file gốc". Báo giá không sai im lặng, nhưng Sales phải tự tra mã vùng xa của khách. Muốn app tự tra thì cần thêm cách đọc dạng khoảng mã (tính năng mới, ước nửa ngày).
- **N50 — Cần quyết: nạp file cũ sau file mới cùng ngày hiệu lực (thử 27/12 tối, có từ trước, chưa đổi).** Hai file cùng đại lý, cùng dịch vụ (vd. bảng tháng 10 và tháng 11), Ops chọn "Áp dụng từ hôm nay" cho cả hai. Áp dụng bảng tháng 11 rồi mới áp dụng bảng tháng 10 thì bảng tháng 10 thay bảng tháng 11. App chỉ chặn khi bảng đang dùng có ngày hiệu lực **sau** ngày của bảng mới; trùng ngày thì cho thay. Hiện có cảnh báo "giá thay đổi" phải bấm xác nhận, nhưng thông báo cuối gọi bảng tháng 11 là "bảng cũ". Đề xuất: khi trùng ngày, so thêm ngày gửi file / ngày ghi trên file; nếu bảng sắp thay có vẻ cũ hơn thì hỏi lại rõ ("File này cũ hơn file đang dùng, vẫn thay?"). Cần anh/chị chọn dấu hiệu "file mới hơn" (ngày nhận email hay ngày ghi trong tên/sheet). Ước 2–3 giờ.
- **N51 — Cột giá ghi mã nước (F313–F316, 27/12 tối, đã sửa; còn giới hạn).** Bảng đa vùng có cột kiểu "Zone 1- HK", "Zone 3-JP/CN/TW/KR": nay cột chỉ dành cho các nước ghi trên nhãn (trước đó Hồng Kông lấy cả giá cột Singapore, Thái Lan lấy giá cột HK/SG, Nhật/Hàn/Đức không thấy cột của mình). Gõ tên nước tiếng Việt ("Mỹ", "Anh", "Nhật Bản") nay ra như tiếng Anh. Còn lại: (1) gõ tên nước lạ hoặc viết kiểu khác (vd. "Deutschland") thì không lấy cột có mã — thà thiếu một lựa chọn hơn báo giá cột nước khác; (2) bảng nội địa Mỹ ghi mã bang ("Zone 2 - CA") sẽ bị hiểu là mã nước — dữ liệu thật hiện chưa có kiểu này; (3) "China"/"Trung Quốc" vẫn khớp cả dòng "Hong Kong SAR, China" trong bảng vùng của hãng, như trước đây với tên tiếng Anh. (4) Tìm nhanh chưa nhận ra "Hồng Kông"/"Hong Kong" trong câu gõ (có từ trước): ra lựa chọn mọi nước, Sales phải tự lọc.
- **N52 — Máy chủ nhận tỷ giá của mọi loại tiền gửi kèm câu trả lời (ghi nhận, chưa đổi).** Ô tỷ giá trên màn hình nay chỉ gửi loại tiền câu hỏi đang hỏi (F311), và câu tự cập nhật danh sách (F310/F321). Nhưng nếu hai người cùng làm: người A đang gõ tỷ giá CHF, người B vừa nhập CHF ở bảng khác, màn của A chưa tải lại thì bấm lưu vẫn ghi đè tỷ giá CHF chung. Muốn chặn hẳn thì máy chủ phải từ chối loại tiền đã có tỷ giá chung khi câu còn mở; cần xem kỹ đường "tự điền theo lần trước" trước khi đổi. Ước 1 giờ.
- **N53 — ĐÃ XONG 22:21 (push 7c08f4b, CI/Docker/Deploy xanh). Trước đó: bản tối 27/12 (501b538) chưa lên production, cần chạy lại Docker.** 20:13 đẩy 501b538 (F307–F324 + lời tài liệu) lên main: CI xanh, workflow Docker đỏ ở bước "Chạy" (`docker compose up -d --wait`) sau 16 giây, giống lần N35 sáng nay (cùng code, lần sau xanh). Deploy tự bỏ qua; production vẫn 6d1463c và chạy bình thường (20:16 trang chủ 200, sẵn sàng 200, API chưa đăng nhập 401). Em chạy lại đúng các bước của workflow Docker với bản 501b538 trên máy em (20:16–20:19): build xong, `up --wait` thành công, backend/frontend/caddy Healthy, migrate thoát 0, gọi thử 200/200/401. Nên lỗi trên GitHub là do môi trường chạy, không phải do code. Em không tự đẩy lại, không hoàn tác, không sửa CI/CD. **Để đưa bản mới lên:** vào GitHub → Actions → Docker → lần chạy của commit 501b538 → "Re-run failed jobs"; Docker xanh thì Deploy tự chạy (k33.sh tự quay lại nếu readiness hỏng). Muốn hết hẳn kiểu đỏ này: có thể cho workflow chạy `docker compose run --rm migrate` trước rồi mới `up --wait` các dịch vụ còn lại. Đó là sửa CI/CD nên chờ anh/chị đồng ý.
- **N54 — Cần quyết: ghi nhớ đại lý luôn là "Nháp, chưa dùng" sau khi duyệt, không ai được nhắc kích hoạt.** Duyệt bảng (Trợ lý hoặc màn chi tiết) lưu một ghi nhớ trạng thái Nháp; file sau của đại lý chỉ được điền sẵn khi có người vào Ghi nhớ theo đại lý bấm "Kích hoạt". Trên dữ liệu mẫu cả 5 ghi nhớ đều còn Nháp. Không có thông báo hay nút kích hoạt ngay chỗ duyệt. 27/12 22:40 đã ghi rõ trong tài liệu (quan-tri/02, phụ lục B) và chưa đổi code. Hai hướng: (a) giữ như cũ, Ops tự kích hoạt sau khi xem; (b) thêm nút hoặc ô "Dùng câu trả lời này cho file sau" ở phần duyệt (đổi giao diện, cần chủ chọn).

## Đêm 30→31/12 (nhánh overnight/2026-12-31, CHƯA lên main)
- **N54 — ĐÃ LÀM theo hướng (b) (396cc90).** Lúc duyệt (Trợ lý và màn chi tiết) có ô "Dùng câu trả lời này cho file sau của đại lý", mặc định bật: duyệt xong ghi nhớ thành Đang dùng, ghi nhớ Đang dùng cũ của đại lý đó chuyển Lưu trữ (ghi nhớ Nháp cũ giữ Nháp). Bỏ chọn thì như cũ (Nháp). Máy chủ từ chối bật khi bảng chưa duyệt.
- **N55 — Cần quyết: phí nhập tay không gỡ khóa "file ghi chưa gồm phí Trucking".** Theo D2(b), thêm "Phí Trucking" bằng tay vẫn không gỡ khóa xuất phiếu/gửi khách mà file đặt ra. Nếu muốn: khi Ops nhập phí Trucking thì gỡ đúng khóa đó (đổi quy tắc chặn, cần chủ đồng ý).
- **N56 — Báo giá tính bằng USD có phí nhập tay thì bị khóa (ghi nhận).** Phí nhập tay chỉ bằng đồng; máy chưa quy đổi nên khóa giá và nói rõ lý do. Hướng sau: quy đổi bằng tỷ giá FX đã lưu.
- **N57 — Cần xác nhận: bảng ghi "đã gồm VAT" thì phí nhập tay được coi là đã gồm VAT.** Máy không cộng VAT cho phí nhập tay và ghi giả định trên phiếu. Tối 31/12 (bản rà lần 2 thấy): ô nhập ghi "chưa VAT" mà không nói ngoại lệ này, người gõ số chưa VAT sẽ báo thiếu khoảng 8% phí. Đã sửa chữ cho khớp (ô nhập, giả định, hướng dẫn 09: "bảng giá ghi đã gồm VAT thì gõ số đã gồm VAT"). Còn hở: So sánh giá có cả đại lý cộng VAT và đại lý đã gồm VAT thì cùng một số gõ bị hiểu hai cách. Muốn máy tự cộng VAT cho phí nhập tay ở bảng "đã gồm VAT" thì K33 phải cho một mức cố định (VD luôn 8%), vì bảng này thường không ghi mức % và máy không được tự đoán 8%. Hỏi K33 (K1).
- **N58 — Phụ phí đọc từ ảnh/PDF (da5fe89): CHƯA thử với AI thật.** Dòng có một mức thu rõ (có thể kèm "tối thiểu") thành loại hàng & phụ thu chờ duyệt; chưa duyệt thì không cộng, vẫn nằm trong nhắc "CHƯA cộng vào giá". Khoảng giá, %, "liên hệ", dòng không có tên phí vẫn là lưu ý như cũ. Phụ thu vùng xa trên ảnh cũng thành một loại hàng để chọn tay (chưa tự áp theo mã bưu chính). Máy em không có AI key nên chỉ thử bằng bộ đọc giả lập; nên nạp thử 1–2 ảnh/PDF trên máy có key trước khi lên trang thật. Đã đi đủ luồng trên trình duyệt với bộ đọc giả lập (ảnh Đại lý mẫu Gamma): duyệt → chốt → áp dụng → Tính giá nhanh 2 kg cộng phụ thu pin 300.000 (mức tối thiểu). Câu lệnh gửi AI đổi chút (mỗi phụ phí một chuỗi nguyên văn, mẫu dạng chỗ trống, không có số mẫu để AI chép).
- **N59 — Ghi nhớ hiện "VAT mặc định: Chưa rõ VAT" khi VAT đọc từ file (đã sửa tối 31/12, 5be9880: ô ghi "Không ghi nhớ, đọc theo file"; sheet khác nhau thì "Khác nhau theo sheet (xem bảng dưới)").** Ghi nhớ chỉ lưu câu trả lời hỏi-đáp; VAT đọc thẳng từ file thì để "chưa rõ". Vô hại: ghi nhớ chỉ điền VAT khi file mới không ghi VAT và ghi nhớ có giá trị rõ. Có thể sửa phần hiển thị cho đỡ khó hiểu.
- **N60 — Sự cố suýt xảy ra, không gây hại (23:54 30/12).** Script em viết để đặt mật khẩu thử cho DB mẫu dùng biến DATABASE_URL, nhưng schema Prisma ghi cứng đường dẫn `../../data/k33_pricing.db` nên biến bị bỏ qua: script tạo một file rỗng 0 byte `mvp-v1-overnight/data/k33_pricing.db` rồi lỗi ở bước đọc, không ghi gì. DB thật `mvp-v1/data/k33_pricing.db` (+ -wal, -shm) vẫn giữ dấu giờ 21/12 (em kiểm 3 lần trong đêm). Đã xoá file rỗng; script nay truyền url tường minh và tự chặn nếu url không phải DB mẫu. Bài học đã ghi: mọi script dùng PrismaClient phải truyền `datasources.db.url`.
- **N61 — Việc còn lại sau đêm nay.** Đơn nhiều loại hàng (phụ thu theo cân phần hàng, trừ khi file ghi theo tổng cân lô) chưa làm. B2/B5 chờ D1/D4. Thêm câu trả lời phụ thu vào answer.docx (em đã đề nghị, chưa làm). N34 repo Private.
- **N63 — ĐÃ LÀM tối 31/12 theo cách gộp (43e20cf, c512256), đổi được nếu bạn chọn khác. Trước đó: cần quyết trước khi đưa B4 lên trang thật: ghi nhớ tự bật có thể đè ghi nhớ của file khác cùng đại lý.** Mỗi đại lý chỉ có một ghi nhớ Đang dùng, tạo từ đúng một bảng: điền sẵn PPXD/VAT theo tên trang và mang quyết định phụ phí theo câu gốc. Đại lý gửi nhiều file khác nhau (bảng DHL và UPS riêng, ảnh từng nước): duyệt file này với ô bật sẵn thì ghi nhớ của file kia chuyển Lưu trữ, lần sau nạp file kia không được điền sẵn. Đã thấy trên dữ liệu thử (Gamma: ảnh Thái Lan đè ảnh Cambodia). Trước tối nay chỉ xảy ra khi có người tự bấm "Kích hoạt". Em khuyên gộp: ghi nhớ mới giữ phần trang/phụ phí của ghi nhớ cũ cho các trang không có trong bảng vừa duyệt (áp cho cả nút "Kích hoạt" cho thống nhất). Cách khác: mỗi file một ghi nhớ; hoặc giữ như cũ + câu cảnh báo cạnh ô. Em chưa sửa vì đổi cách ghi nhớ hoạt động.
- **N64 — Cần quyết: phí đọc từ ảnh áp cho mọi lô (VD "Phí khai báo hải quan: 350.000đ") chưa cộng tự động được.** Phí đọc từ ảnh/PDF có số rõ đều thành "loại hàng & phụ thu" chờ duyệt: chỉ cộng khi nhân viên chọn đúng khoản đó, còn lại hiện ở "Chi phí có thể phát sinh". Lúc duyệt, Ops sửa được số, đơn vị, loại tiền, mức tối thiểu, nhưng không đổi được thành "phí cộng mọi lô" như phí bắt buộc đọc từ Excel. Mỗi phiếu chỉ chọn được một loại hàng, nên lô vừa có phí khai báo vừa là hàng pin chỉ cộng được một khoản (khoản kia nằm ở "có thể phát sinh"). Em khuyên: thêm lựa chọn lúc duyệt "Cộng cho mọi lô của bảng này" (đổi khoản đó thành phí bắt buộc, ghi người duyệt), khoảng 2 giờ, có test. Em chưa làm vì đổi cách cộng tiền đã duyệt.
- **N65 — Cần quyết (lỗi có từ trước, đang có trên trang thật): bảng phí Excel ghi "/kiện" được lưu là "theo món".** Dòng như "Hàng cồng kềnh: 200.000/kiện" hoặc cột đơn vị "KIỆN" thành đơn vị "/món, kiện": lúc báo giá máy hỏi "Số lượng món / chai / cái" chứ không lấy ô "Số kiện". Nhân viên gõ số chai (VD 40) thay số kiện (VD 2) thì phụ thu bị nhân sai. Phụ phí đọc từ ảnh tối 31/12 đã đổi sang "theo số kiện" (nhân ô Số kiện, chưa nhập thì tính 1 kiện và ghi rõ), và lúc duyệt Ops chọn được đơn vị "/kiện (theo số kiện)". Em khuyên đổi phần Excel cho giống (chỉ áp cho file nạp hoặc đọc lại sau khi lên; khoản đã duyệt giữ nguyên, Ops đổi đơn vị lúc duyệt nếu cần). Em chưa làm vì đổi cách tính của bảng Excel đang chạy và một kiểm thử dữ liệu thật dựa vào cách cũ.
- **N66 — Ghi nhận (giới hạn có từ trước): ghi nhớ đại lý nhận ra sheet theo tên.** Hai file khác nhau của cùng đại lý mà có sheet trùng tên (VD cả hai đều tên "Sheet1", hoặc hai ảnh không ghi nước, không có tên bảng nên đều thành "Ảnh · trang 1") thì duyệt file sau sẽ thay câu trả lời PPXD/VAT của "Sheet1" bằng câu của file sau; lần nạp file kia, máy điền sẵn theo câu của file sau. Trước khi gộp (N63) thì còn mất cả các sheet khác, nên gộp không làm tệ hơn. Muốn sửa hẳn phải nhận ra sheet theo cả tên file, và tên file của đại lý hay đổi theo tháng, nên em chưa làm. Hiện vẫn an toàn vì câu điền sẵn sai thì vẫn hiện để người duyệt thấy và sửa trước khi duyệt.
- **N62 — Ba chỗ hiển thị nhỏ có từ trước (đã sửa tối 31/12: (1) 3c84da8, (2) 0552bf8, (3) b032f97 + 3c839c0; thêm 11a72a3 cho ô lưu ý ở Tính giá nhanh).** (1) Màn duyệt phụ phí: dòng "Số máy đọc được" không ghi mức tối thiểu (cả file Excel); mức tối thiểu vẫn có trong câu gốc và trong ô "Mức tối thiểu" khi mở sửa. (2) Ô chọn "Loại hàng & phụ thu" ở Tính giá nhanh lặp tên trang tính hai lần. (3) So sánh giá có chọn loại hàng: đại lý không có loại hàng đó bị khóa giá (đúng) nhưng lý do ghi "chưa được duyệt" thay vì "đại lý này không có phụ thu này". Cùng lúc em đã sửa một lỗi đang có trên trang thật (72fd4f4): ô "Lưu ý & Các khoản còn tính trong file" ghi mọi phụ phí đã duyệt là "(chưa rõ loại tiền)" vì API không gửi loại tiền.
