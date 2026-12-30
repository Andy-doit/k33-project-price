# Phụ lục

- [A. Giải nghĩa các từ trên màn hình](#a-giải-nghĩa-các-từ-trên-màn-hình)
- [B. Câu hỏi thường gặp](#b-câu-hỏi-thường-gặp)
- [C. Các câu báo lỗi](#c-các-câu-báo-lỗi)
- [D. Các con số cố định](#d-các-con-số-cố-định)

## A. Giải nghĩa các từ trên màn hình

| Từ | Nghĩa |
|---|---|
| Đại lý, nhà cung cấp (NCC), Đối tác | Bên bán cước cho K33 và gửi file bảng giá |
| Hãng | Hãng vận chuyển của dịch vụ, VD: DHL, UPS, FedEx |
| Dịch vụ | Một loại cước của một hãng trong bảng giá, VD: chuyển phát nhanh hàng hóa |
| Zone (vùng) | Nhóm nước cùng mức giá trong bảng của một hãng. Mỗi hãng chia zone khác nhau |
| Tuyến | Nơi hàng đi tới (nước, khu vực). Dùng khi đặt mức lời theo tuyến |
| Mốc cân | Các mức cân trong bảng giá (0,5 kg, 1 kg…). Hàng nặng giữa hai mốc thì tính theo mốc trên |
| Theo mốc / theo kg | Theo mốc: trả một lần cho cả lô theo mốc cân. Theo kg (thường từ 21 kg): đơn giá nhân số kg |
| Cân quy đổi (DIM) | Cân theo thể tích = dài × rộng × cao (cm) chia hệ số DIM của hãng. Tính cước theo số lớn hơn giữa cân thật và cân quy đổi |
| Cân tính cước | Số kg dùng để tính tiền, sau khi so cân thật với cân quy đổi và làm tròn |
| Cước gốc | Giá ghi trong file của đại lý, chưa cộng gì |
| PPXD | Phụ phí xăng dầu, tính theo % trên cước gốc theo mức đại lý công bố |
| VAT | Thuế giá trị gia tăng. Mức 8% là mức giảm tạm thời, app hiểu là chỉ áp tới 31/12/2026 |
| All-in, đơn giá trọn gói | Cước gốc đã cộng PPXD, phụ phí bắt buộc và VAT |
| Basic All-in | All-in chưa tính phí có điều kiện (vùng xa, hàng đặc biệt). Các phí đó chỉ cộng khi báo giá thật |
| Giá mua | Cột ở So sánh giá (chỉ người xem giá vốn thấy): giá vốn All-in K33 trả đại lý, chưa cộng mức lời |
| Giá vốn | Tổng K33 phải trả đại lý cho lô hàng = cước gốc + PPXD + phí khác + VAT, chưa có lời |
| Mức lời, biên lãi | % cộng vào giá vốn để ra giá bán |
| Mức lời theo chính sách | Mức Quản trị đặt ở màn Mức lời cho khách, tuyến đó |
| Giá bán khách | Giá vốn cộng mức lời đang áp cho khách và tuyến đó |
| Giá tạm tính | Giá khi còn thiếu mã bưu chính hoặc kích thước kiện; có thể đổi khi có đủ |
| Tỷ giá quy đổi FX | Số đ cho 1 đơn vị ngoại tệ, dùng khi cước và phụ phí khác tiền tệ |
| Phiên bản (v1, v2…) | Mỗi lần nạp file mới hoặc tạo bản chỉnh sửa của cùng đại lý là một phiên bản. Bản cũ vẫn giữ |
| Đợt | Một lần nạp file. Dòng "Máy chủ hoạt động (N đợt)" đếm số đợt đã nạp |
| Chờ duyệt | Đã đọc xong, còn câu hỏi hoặc chưa bấm duyệt. Chưa dùng để báo giá |
| Khóa báo giá, Tạm khóa | Sheet hoặc giá còn thiếu thông tin (câu chưa chốt, VAT chưa rõ, tỷ giá chưa có…), chưa dùng được |
| Đủ điều kiện duyệt | Đã trả lời hết, chờ người bấm Duyệt & áp dụng |
| Đang áp dụng | Đang dùng để báo giá |
| Chờ hiệu lực, Đã duyệt, chờ áp dụng | Đã duyệt, tự dùng từ ngày Áp dụng từ |
| Chờ AI đọc lại, Chưa đọc được | Ảnh hoặc PDF chưa đọc được vì chưa có AI |
| Đọc bởi: hệ thống | File đọc bằng quy tắc có sẵn, chưa có AI rà ghi chú |
| Khoản giữ lại | Phụ phí máy đọc được nhưng chưa duyệt, không cộng vào giá |
| Phí giao nội địa | Phí giao trong nước, tách khỏi bảng cước quốc tế |
| Mã QT-… | Mã một phiếu báo giá. Phiếu giữ nguyên như lúc tạo |
| Mã YC… | Mã một yêu cầu báo giá khách gửi từ cổng khách |
| Mã KH… | Mã khách hàng |
| Khách lẻ | Báo giá không chọn khách nào |
| Bản tính thử nội bộ | Phiếu tính trên bảng chưa duyệt. Không gửi khách được |
| Cổng khách | Màn khách thấy khi đăng nhập bằng tài khoản vai Khách hàng |
| Link báo giá | Đường link Sale gửi khách để xem phiếu, không cần tài khoản |

## B. Câu hỏi thường gặp

| Câu hỏi | Trả lời |
|---|---|
| Quên mật khẩu | Nhờ Quản trị vào Người dùng, bấm **Đặt lại mật khẩu**. Đăng nhập xong thì đổi ngay |
| Nhập sai mật khẩu nhiều lần, không vào được | Sai 5 lần trong 15 phút thì tạm khóa 15 phút (tính theo tài khoản và mạng đang dùng). Chờ, hoặc nhờ Quản trị đặt lại mật khẩu (gỡ khóa ngay) |
| Đang dùng thì bị đưa về màn đăng nhập | Phiên đã hết (7 ngày không dùng), hoặc Quản trị vừa đổi vai, khóa tài khoản, đặt lại mật khẩu. Đăng nhập lại; không được thì hỏi Quản trị |
| Trang báo "Chưa kết nối được máy chủ" | Máy chủ đang khởi động lại sau khi cập nhật. Trang tự thử lại, chờ một lát |
| Bảng giá vừa nạp không có trong So sánh giá | Bảng chưa duyệt, hoặc đang Chờ hiệu lực. Quản trị, Ops xem trạng thái ở Phiên bản & vùng giá; Sale hỏi Ops |
| So sánh giá không ra kết quả | Kiểm tên nước (tiếng Anh như Japan, hoặc tên tiếng Việt thường gặp như Nhật Bản, Mỹ, Hàn Quốc) và cân. Xóa ô Nước nhận để xem các tuyến đang có; vẫn không có thì hỏi Ops |
| Gõ tên nước tiếng Việt có được không | Ở So sánh giá được với các nước thường gặp: Mỹ (Hoa Kỳ), Anh, Úc, Tân Tây Lan, Nhật Bản, Hàn Quốc, Trung Quốc, Đài Loan, Hồng Kông, Ma Cao, Thái Lan, Mã Lai, Miến Điện, Ấn Độ, Campuchia, Lào, Nga, Thổ Nhĩ Kỳ và các nước châu Âu (Đức, Pháp, Ý, Tây Ban Nha, Bồ Đào Nha, Hà Lan, Bỉ, Áo, Thụy Sĩ, Thụy Điển, Đan Mạch, Na Uy, Phần Lan, Ba Lan, Hy Lạp). Nước khác gõ tên tiếng Anh. Ở Tìm nhanh khi chưa có AI, máy chỉ nhận các nước hay gặp (châu Á, Mỹ, Anh, Úc, Canada, New Zealand, Đức, Pháp), tên Việt hay tên Anh đều được; nước khác thì dùng So sánh giá |
| Singapore không ra giá ở cột "Zone 1- HK" dù cùng Zone 1 | Đúng thiết kế: cột ghi rõ mã nước chỉ dành cho các nước ghi trên cột. Cột không ghi mã rõ ràng thì máy theo bảng vùng của hãng như trước |
| Dòng kết quả báo chưa xác nhận hệ số DIM | Nhờ Ops xác nhận hệ số DIM cho bảng giá đó. Trong lúc chờ, bỏ trống kích thước để có giá tạm tính |
| Không chọn được biên lãi thấp hơn | Mức lời tối thiểu của khách do Quản trị đặt ở màn Mức lời. Muốn giảm thì nhờ Quản trị đặt mức riêng cho khách |
| Sale không thấy giá vốn, tên đại lý | Đúng thiết kế. Quản trị bật ô **Xem giá vốn** cho người cần |
| Sale không thấy một khách | Khách chưa giao, hoặc giao cho Sale khác. Nhờ Quản trị giao ở màn Khách hàng |
| Sale nghỉ việc, khách của họ thì sao | Quản trị khóa tài khoản, khách hiện "(đã khóa, nên giao lại)"; giao cho Sale khác |
| Nạp ảnh hoặc PDF mà không có giá | Chưa có AI nên file chờ đọc lại. Khi Quản trị lưu Key, bấm **Cho AI đọc cả N file** ở Trợ lý bảng giá |
| File không nhận ra đại lý | Chọn đại lý trong danh sách, hoặc **Đại lý mới…** rồi gõ tên. Lần sau dùng đúng tên đó để máy dùng lại câu trả lời (khi ghi nhớ của đại lý đã kích hoạt) |
| File mới của đại lý cũ không được điền sẵn câu trả lời | Ghi nhớ của đại lý đó chưa được kích hoạt (lúc duyệt đã bỏ chọn ô **Dùng câu trả lời này cho file sau của đại lý**, hoặc bảng duyệt trước bản cập nhật 31/12). Vào **Ghi nhớ theo đại lý**, thẻ **Hệ thống tự ghi nhớ**, chọn ghi nhớ mới nhất của đại lý, bấm **Kích hoạt**. File nạp sau đó mới được điền sẵn. Hai bảng phải nạp dưới **cùng một tên đại lý** |
| Đại lý đổi cách tính (VD PPXD) mà file mới vẫn được điền theo cách cũ | Ghi nhớ cũ đang dùng. Sửa câu trả lời ở mục **Đã trả lời** trước khi duyệt; duyệt xong thì kích hoạt ghi nhớ mới, hoặc **Lưu trữ** ghi nhớ cũ |
| Gõ cân 1.200 thì máy không nhận | Máy không đoán "1.200" là 1.200 kg hay 1,2 kg (đoán sai là lệch gấp nghìn lần) nên bắt gõ lại. Số nghìn viết liền (1200), số lẻ dùng dấu phẩy (30,5) |
| Có nên tải tài liệu hướng dẫn AI không | Chỉ khi đã có AI Key và đại lý có cách trình bày riêng khó đọc. Tài liệu không tự điền giá, PPXD hay VAT. Xem [Ghi nhớ theo đại lý](quan-tri/02-nap-va-duyet-bang-gia.md#thẻ-hướng-dẫn-bạn-tải-lên) |
| Đã duyệt mà muốn đổi PPXD, VAT | Mở bảng, **Tạo bản chỉnh sửa**, sửa, duyệt lại. Bản cũ vẫn giữ |
| Link báo giá khách mở không được | Link đã hết hạn hoặc đã bị thu hồi. Tạo phiếu mới rồi tạo link mới |
| Mất link vừa tạo | Link chỉ hiện một lần. Tạo link mới |
| Bảng giá đổi thì phiếu cũ có đổi không | Không. Phiếu giữ nguyên như lúc tạo; muốn giá mới thì tạo phiếu mới |
| Hạn báo giá ngắn hơn 7 ngày | Bảng giá của đại lý hết hạn sớm hơn, hoặc giá có cộng VAT 8% (tối đa tới 31/12/2026) |
| Từ 01/01/2027 nhiều giá báo "Tạm khóa" vì VAT 8% | Xem [Luồng 6](luong-tong-quan.md#luồng-6-vat-8-hết-hạn-31122026) |
| Có bảng mới đã duyệt mà Tính giá nhanh vẫn ra giá cũ | Bảng mới đang Chờ hiệu lực. Tới ngày hiệu lực mới dùng. Khung vàng dưới ô dịch vụ ghi bản nào chưa áp dụng; bấm **Tính thử bản N** để xem giá bản đó |
| Phiếu tính thử trên bảng chưa duyệt ghi "Tạm khóa" | Bảng chưa duyệt chỉ làm phiếu không gửi khách được, không làm khóa giá. Lý do khóa ghi ở dòng **Tạm khóa: …** trong Lịch sử báo giá và khung **Giá đang bị khóa** trong phiếu (VD cân nằm giữa hai mốc giá). Xử lý đúng lý do đó; duyệt bảng không tự mở khóa |
| Phiếu cũ không thấy trong Lịch sử báo giá | Màn hiện 50 phiếu mới nhất. Gõ mã QT-…, tên khách hoặc chọn khách để thấy phiếu cũ hơn |
| Không tạo được link cho phiếu | Phiếu "chưa được phép gửi khách". Làm theo lý do ghi trên phiếu rồi tạo phiếu mới |

Lỗi khác hoặc app không mở được: chụp màn hình, ghi lại giờ và việc đang làm, gửi cho người phụ trách hệ thống.

## C. Các câu báo lỗi

### C1. Câu hay gặp và cách xử lý

| Câu trên màn hình | Làm gì |
|---|---|
| Tên đăng nhập hoặc mật khẩu không đúng. | Gõ lại, chú ý chữ hoa/thường. Quên thì nhờ Quản trị đặt lại |
| Nhập sai quá nhiều lần. Thử lại sau … phút. | Chờ hết số phút, hoặc nhờ Quản trị đặt lại mật khẩu |
| Phiên đăng nhập đã hết. Vui lòng đăng nhập lại. | Đăng nhập lại |
| Tài khoản của bạn không có quyền làm việc này. | Việc này không thuộc vai của bạn. Hỏi Quản trị |
| Màn này có giá vốn và tên nhà cung cấp. Nhờ Quản trị bật quyền xem giá vốn cho tài khoản của bạn. | Quản trị vừa tắt quyền xem giá vốn, hoặc chưa bật. Tải lại trang |
| Chưa có mức lời mặc định. Nhập mức lời (%) lớn hơn 0, hoặc nhờ Quản trị đặt mức lời mặc định. | Gõ % biên lãi, hoặc nhờ Quản trị đặt mức ở màn Mức lời |
| Mức lời phải từ 0 đến …%. / Mức lời tối đa …%. | Nhập số từ 0 đến 300 |
| Không có bảng cước đang áp dụng ngày … cho dịch vụ … | Chưa có bảng đang dùng cho ngày gửi đó. Đọc tiếp câu: nếu có bảng mới chờ hiệu lực thì đợi tới ngày đó |
| Lựa chọn này đã cũ. Bấm "So sánh giá" lại rồi lưu phiếu. | Bấm So sánh giá lại rồi Tạo phiếu |
| Khách … đang bị khóa, chưa báo giá mới được. | Nhờ Quản trị mở khóa khách |
| Không tìm thấy khách hàng này trong danh sách khách của bạn. | Khách không do bạn phụ trách. Nhờ Quản trị giao |
| Chỉ Quản trị đổi được người phụ trách hoặc khóa khách hàng. | Nhờ Quản trị |
| Mã khách … đã có. Chọn mã khác hoặc để trống cho máy tự đặt. | Đổi mã, hoặc để trống |
| Phiếu đã quá hạn hiệu lực. Tạo phiếu mới rồi gửi link. | Tạo phiếu mới |
| Link báo giá không còn mở được (đã hết hạn hoặc bị thu hồi). … | (Khách thấy) Sale tạo phiếu và link mới |
| Ghi lý do đóng yêu cầu để khách biết. | Gõ lý do rồi đóng |
| Yêu cầu … đã đóng. | Yêu cầu không còn mở, không báo giá được nữa |
| Chỉ nhận file .xlsx, .xls, .csv, .pdf, .png, .jpg, .jpeg. | Đổi định dạng file |
| Chưa đọc được file Excel kiểu cũ (.xls) hoặc file đặt mật khẩu. … | Mở bằng Excel, bỏ mật khẩu, lưu thành .xlsx |
| File CSV không lưu dạng UTF-8 … | Mở bằng Excel, lưu thành "CSV UTF-8" |
| Không nhận ra đại lý từ file. … (khung **Nạp bảng giá mới** ghi "nhà cung cấp") | Chọn đại lý, hoặc **Đại lý mới…** (khung nạp: **Nhà cung cấp mới…**) rồi gõ tên. Trong khung **Nạp bảng giá mới**: chọn lại file rồi bấm **Phân tích file** |
| "…" gần giống nhà cung cấp đã có (…). … | Chọn đại lý có sẵn trong danh sách, trừ khi đúng là đại lý mới |
| Bảng giá này đã khóa. Hãy "Tạo bản chỉnh sửa" rồi đánh dấu trên bản đó. | Bấm Tạo bản chỉnh sửa |
| Bảng này đã có bản vN đang sửa, chưa duyệt. Mở bản đó để sửa tiếp, hoặc từ chối bản đó rồi mới tạo bản mới. | Người khác vừa tạo bản sửa: nút đổi thành **Mở bản vN đang sửa**, bấm để mở |
| Bảng giá này đã hết hạn ngày …. Sửa ngày hết hạn hoặc nạp bảng giá mới rồi mới áp dụng. | Sửa ngày Hết hạn, hoặc nạp file mới |
| Giá bất thường: … Kiểm tra lại số vừa gõ (thừa hoặc thiếu số 0?). | Kiểm số; đúng thì bấm Vẫn lưu |
| Tỷ giá bất thường: … | Kiểm số tỷ giá; đúng thì bấm Vẫn lưu |
| AI đang tắt trên máy chủ. Bật AI trong phần cài đặt rồi thử lại. | Quản trị bật AI ở Cài đặt AI |
| Chưa có API Key của …. / Chưa cấu hình API Key cho …. | Quản trị lưu Key ở Cài đặt AI |
| Logo phải là ảnh PNG, JPG hoặc WebP, tối đa khoảng 300 KB. | Thu nhỏ ảnh, chọn lại |

Câu có chữ kỹ thuật (VD "đợt bóc tách", "Kho P0", "candidate", "Skill", "is_simulation") là câu nội bộ của hệ thống: chụp màn hình, báo người quản lý hệ thống.

### C2. Toàn bộ câu báo, theo việc đang làm

Trích từ mã nguồn máy chủ, chép nguyên văn. Dấu "…" là chỗ máy điền tên, số hoặc ngày. "Đợt bóc tách" và "đợt bảng giá" đều là một lần nạp file. Bấm tên nhóm để mở.

<details>
<summary><b>Đăng nhập, tài khoản, quyền</b> (15 câu). Thường do: Sai mật khẩu, hết phiên, tài khoản bị khóa, hoặc vai không có quyền làm việc đó. Hỏi Quản trị.</summary>

- Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.
- Tài khoản của bạn không có quyền làm việc này.
- Màn này có giá vốn và tên nhà cung cấp. Nhờ Quản trị bật quyền xem giá vốn cho tài khoản của bạn.
- Nhập tên đăng nhập và mật khẩu.
- Nhập sai quá nhiều lần. Thử lại sau … phút.
- Tên đăng nhập hoặc mật khẩu không đúng.
- Tên đăng nhập 3–40 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang.
- Vai trò không hợp lệ.
- Tên đăng nhập "…" đã có.
- Tài khoản Khách hàng phải chọn thuộc khách nào.
- Không tìm thấy khách hàng này.
- Không thấy tài khoản này.
- Đây là Quản trị cuối cùng đang hoạt động. Tạo hoặc bật một Quản trị khác trước.
- Mật khẩu hiện tại không đúng.
- Mật khẩu mới phải khác mật khẩu cũ.

</details>

<details>
<summary><b>Khách hàng</b> (8 câu). Thường do: Thiếu tên khách, trùng mã, Sale phụ trách không hợp lệ.</summary>

- Không tìm thấy khách hàng này trong danh sách khách của bạn.
- Khách … đang bị khóa, chưa báo giá mới được.
- Người phụ trách phải là tài khoản Sales đang dùng.
- Nhập tên khách hàng.
- Mã khách … đã có. Chọn mã khác hoặc để trống cho máy tự đặt.
- Chưa đặt được mã khách, thử lại.
- Chỉ Quản trị đổi được người phụ trách hoặc khóa khách hàng.
- Tên khách hàng không được để trống.

</details>

<details>
<summary><b>Mức lời</b> (5 câu). Thường do: Số ngoài 0–300, khách hoặc tuyến không còn.</summary>

- Không tìm thấy khách hàng này.
- Mức lời tối đa …%.
- Chưa có mức lời mặc định. Nhập mức lời (%) lớn hơn 0, hoặc nhờ Quản trị đặt mức lời mặc định.
- Mức lời phải từ 0 đến …%.
- Không thấy mức lời này.

</details>

<details>
<summary><b>So sánh giá, Tính giá nhanh, phiếu báo giá</b> (7 câu). Thường do: Chưa có bảng giá đang áp dụng cho dịch vụ, ngày gửi hoặc tuyến đó.</summary>

- Không tìm thấy bảng cước cho dịch vụ …
- Không tìm thấy báo giá mã ….
- Không tìm thấy link này.
- Thiếu dịch vụ hoặc tuyến cần tính giá.
- Không có bảng cước đang áp dụng ngày … cho dịch vụ ….… Muốn tính thử trên bảng chưa duyệt, hãy chọn đúng bảng đó.
- Không tìm thấy bảng giá.
- Lựa chọn này đã cũ. Bấm "So sánh giá" lại rồi lưu phiếu.

</details>

<details>
<summary><b>Yêu cầu báo giá, cổng khách</b> (10 câu). Thường do: Thiếu nước nhận, cân; yêu cầu đã đóng; không phải khách của mình.</summary>

- Tài khoản này chưa được gắn với khách hàng nào. Liên hệ K33 để được hỗ trợ.
- Tài khoản khách đang tạm khóa, chưa gửi yêu cầu mới được. Liên hệ K33 để được hỗ trợ.
- Nhập nước nhận hàng.
- Bạn đang có 20 yêu cầu chờ báo giá. Vui lòng chờ K33 trả lời bớt rồi gửi thêm.
- Không tìm thấy báo giá này.
- Không tìm thấy yêu cầu này.
- Yêu cầu … đã đóng.
- Phiếu cho yêu cầu … phải chọn đúng khách đã gửi yêu cầu.
- Ghi lý do đóng yêu cầu để khách biết.
- Yêu cầu … đã đóng rồi.

</details>

<details>
<summary><b>Link gửi khách</b> (4 câu). Thường do: Phiếu chưa được phép gửi khách, link đã hết hạn hoặc bị thu hồi.</summary>

- Phiếu đã quá hạn hiệu lực. Tạo phiếu mới rồi gửi link.
- Không tìm thấy link này.
- Link báo giá không còn mở được (đã hết hạn hoặc bị thu hồi). Vui lòng liên hệ người gửi để nhận link mới.
- Báo giá này hiện không xem được. Vui lòng liên hệ người gửi.

</details>

<details>
<summary><b>Nạp file, đọc file</b> (25 câu). Thường do: File sai định dạng, quá lớn, chưa chọn đại lý, ảnh/PDF khi chưa có AI.</summary>

- Tên file quá dài (tối đa … ký tự). Đổi tên file ngắn hơn rồi nạp lại.
- Chỉ nhận file .xlsx, .xls, .csv, .pdf, .png, .jpg, .jpeg.
- Tên nhà cung cấp tối đa … ký tự.
- Vui lòng chọn file tải lên!
- Vui lòng chọn hoặc truyền nội dung file tải lên!
- Nội dung file rỗng!
- Chưa đọc được file Excel kiểu cũ (.xls) hoặc file đặt mật khẩu. Hãy mở bằng Excel, bỏ mật khẩu và lưu lại thành .xlsx.
- File CSV không lưu dạng UTF-8 nên chữ có dấu (tên vùng, dịch vụ) sẽ bị lỗi. Hãy mở bằng Excel, chọn Lưu thành "CSV UTF-8 (Comma delimited)" rồi nạp lại.
- File Excel bị hỏng hoặc không phải Excel. Hãy mở bằng Excel, lưu lại thành .xlsx rồi nạp lại.
- File Excel quá lớn sau khi giải nén (vượt 400 MB). Hãy xóa các sheet, ảnh không cần rồi lưu lại và nạp lại.
- Tên nhà cung cấp "…" cần có ít nhất một chữ cái hoặc chữ số (A–Z, 0–9) để tạo mã. Hãy thêm tên viết bằng chữ Latin, ví dụ tên giao dịch tiếng Anh.
- "…" trùng mã với nhà cung cấp đã có (…) vì phần đầu tên giống nhau.
- "…" gần giống nhà cung cấp đã có (…). Hãy chọn nhà cung cấp đó, hoặc đặt tên khác hẳn nếu đúng là đơn vị mới.
- Không nhận ra nhà cung cấp từ file. Hãy chọn nhà cung cấp, hoặc chọn "Nhà cung cấp mới" và nhập tên.
- Không đọc được dòng giá nào trong file "…"…
- File Excel bị hỏng (nén lỗi, không giải nén được). Hãy mở bằng Excel, lưu lại thành .xlsx rồi nạp lại.
- Bảng này đang được lưu sau khi nạp file. Đợi lưu xong (khoảng một phút với file lớn) rồi tải lại trang.
- Bảng này đang được đọc lại. Đợi lần đọc đang chạy xong rồi tải lại trang.
- Không tìm thấy đợt bảng giá.
- Không thể đọc lại đợt đang ở trạng thái …. Hãy tạo bản chỉnh sửa mới nếu cần.
- Không tìm thấy file gốc RAW trên ổ đĩa để đọc lại.
- Không tìm thấy đợt bóc tách.
- File gốc không tồn tại trên ổ đĩa lưu trữ.
- Chỉ tra cứu được file Excel (.xlsx). Hãy tải file gốc về để xem.
- Định dạng file '.…' chưa được hỗ trợ. Vui lòng tải lên .xlsx, .xls, .csv, .pdf hoặc ảnh (.png, .jpg).

</details>

<details>
<summary><b>Kiểm duyệt, sửa giá, duyệt bảng</b> (27 câu). Thường do: Còn việc chưa xong trước khi duyệt, số giá bất thường, ngày sai dạng.</summary>

- … "…" không hợp lệ. Nhập theo dạng năm-tháng-ngày, ví dụ 2026-12-14.
- Giá bất thường: giá mới … … giá đang có …. Kiểm tra lại số vừa gõ (thừa hoặc thiếu số 0?).
- Số ngày phải từ 0 đến 90.
- Không tìm thấy dòng cước candidate!
- Không thể chỉnh sửa vì đợt bóc tách đang ở trạng thái ….
- Không tìm thấy đợt bảng giá!
- Cần chọn ít nhất trạng thái PPXD hoặc VAT để cập nhật hàng loạt.
- Không tìm thấy đợt bóc tách!
- Đợt bóc tách đang ở trạng thái …, không thể phê duyệt lại.
- Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.
- Chưa thể kích hoạt: đợt bóc tách phải được Phê duyệt dữ liệu (APPROVED) trước khi kích hoạt vào Kho P0.
- Đợt bảng giá này đã được kích hoạt (ACTIVE) trên Kho P0.
- Không thể kích hoạt đợt đang ở trạng thái ….
- Bảng giá này đã hết hạn ngày …. Sửa ngày hết hạn hoặc nạp bảng giá mới rồi mới áp dụng.
- Đợt bóc tách đang ở trạng thái …, không thể từ chối.
- Bảng giá này đã khóa. Hãy "Tạo bản chỉnh sửa" rồi đánh dấu trên bản đó.
- Bảng này đã có bản vN đang sửa, chưa duyệt. Mở bản đó để sửa tiếp, hoặc từ chối bản đó rồi mới tạo bản mới.
- Bản vN chưa duyệt: làm tiếp trên bản này (sửa, đọc lại hoặc từ chối), không cần tạo bản mới.
- Có cảnh báo không thuộc bảng giá này. Hãy tải lại trang.
- Không tìm thấy đợt bóc tách nguồn!
- Không tìm thấy đợt bảng giá này.
- Danh sách có khoản không thuộc bảng giá này. Hãy tải lại trang.
- Không tìm thấy quy tắc phụ phí / điều kiện này.
- Quy tắc đang gắn UNSUPPORTED_RULE chưa có công thức tự động, không thể đánh dấu APPROVED áp dụng thẳng (chỉ giữ NEED_REVIEW hoặc HOLD theo Q06).
- Phụ phí này tính theo nhiều bậc/khoảng giá: sửa một số đơn không có tác dụng. Hãy sửa số của từng bậc.
- max_weight phải là số kg, VD 50.
- … phải là số nguyên không âm.
- Chữ tìm dài quá 200 ký tự.
- Không tìm thấy chứng cứ cho ô … trong sheet …

</details>

<details>
<summary><b>Tỷ giá, danh mục</b> (9 câu). Thường do: Tỷ giá bất thường, mã tiền tệ sai.</summary>

- Tỷ giá bất thường: 1 … = … đ (thường trong khoảng … – …). Kiểm tra lại số vừa gõ.
- Mã tiền tệ phải gồm 3 chữ cái, ví dụ USD, EUR.
- VND là tiền gốc để quy đổi nên không cần nhập tỷ giá.
- Tỷ giá quy đổi sang VND phải là số lớn hơn 0.
- Đã có quy tắc PPXD v… (…) trùng phạm vi và chồng khoảng hiệu lực (… -> …).
- Không tìm thấy quy tắc PPXD.
- Quy tắc đang ở trạng thái …, không thể phê duyệt.
- Chỉ quy tắc đã duyệt mới được kích hoạt. Trạng thái hiện tại: ….
- Quy tắc cần thay phải là PPXD đang dùng của cùng đối tác. Chưa đổi gì.

</details>

<details>
<summary><b>Trả lời câu hỏi, ghi nhớ theo đại lý</b> (52 câu). Thường do: Câu trả lời máy chưa hiểu, số PPXD/VAT ngoài khoảng hợp lý, file hướng dẫn sai dạng.</summary>

- Hãy đặt tên cho tài liệu.
- File không có nội dung.
- Tài liệu dài quá … ký tự.
- Đây không phải file văn bản. Chỉ nhận .md hoặc .txt.
- Hãy chọn nhà cung cấp cho tài liệu này.
- "…" gần giống nhà cung cấp đã có (…). Hãy chọn đúng trong danh sách.
- AI chưa tóm tắt được (chưa có AI Key hoặc AI đang lỗi). Hãy tự viết tóm tắt.
- Bản tóm tắt tối đa … ký tự.
- Bản tóm tắt đang trống. Hãy viết tóm tắt trước khi bật dùng.
- Vượt sức chứa gửi AI: các tài liệu đang dùng đã chiếm …/… ký tự. Hãy rút ngắn tóm tắt hoặc tắt bớt tài liệu.
- Tài liệu đang được dùng. Hãy tắt trước khi xóa.
- Tài liệu này vừa được người khác tải lên. Hãy tải lại danh sách rồi thử lại.
- Không tìm thấy tài liệu hướng dẫn.
- Mức % phải là số từ 0 đến 100.
- Không tìm thấy đợt bảng giá!
- Không tìm thấy câu hỏi làm rõ!
- Chỉ trả lời bổ sung được khi bảng giá đang … (hiện tại: …).
- Hãy chọn một trong các lựa chọn của câu này.
- Đáp án chọn không hợp lệ!
- Tỷ giá … đã có trong cấu hình chung (dùng cho mọi đại lý), nên bảng này vẫn quy đổi theo tỷ giá đó, không khóa riêng được. Muốn đổi tỷ giá thì sửa ở phần cấu hình tỷ giá.
- Hãy chọn một trong các đáp án có sẵn, hoặc trả lời bằng lời.
- Bản xem trước đã hết hạn hoặc không khớp. Hãy bấm Gửi để xem lại.
- Chưa hiểu câu trả lời này ứng với lựa chọn nào, nên chưa áp gì vào bảng giá. Hãy bấm một lựa chọn có sẵn, hoặc viết rõ hơn (ví dụ "DIM 6000", "chưa gồm VAT 8%").
- Vui lòng chọn đáp án hoặc nhập câu trả lời!
- Không tìm thấy file gốc của đợt này!
- Thiếu ngày hiệu lực hợp lệ (YYYY-MM-DD)!
- Hãy chọn một trong các đáp án có sẵn.
- Đơn vị tiền không hợp lệ!
- Sheet "…" không còn dòng nào chưa rõ tiền tệ.
- Hệ số DIM không hợp lệ!
- Thiếu dữ liệu tỷ giá FX hợp lệ!
- Tỷ giá phải là số lớn hơn 0.
- Trạng thái PPXD không hợp lệ!
- Trạng thái VAT không hợp lệ!
- Mức phí phải là số lớn hơn 0.
- Đơn vị tính phí không hợp lệ.
- Loại tiền không hợp lệ.
- Câu hỏi không gắn với quy tắc phụ phí cụ thể!
- Phụ phí này tính theo nhiều bậc/khoảng giá. Hãy sửa số từng bậc ở bảng Chính sách & Phụ phí.
- Không tìm thấy đợt bảng giá (CandidateBatch)!
- Câu hỏi quy tắc không gắn với sheet nào!
- Bước làm tròn không hợp lệ!
- Cân tính tối thiểu không hợp lệ!
- Thiếu danh sách mã ZIP!
- Bảng giá này chưa đọc xong hoặc đã bị từ chối, chưa xuất biên bản được.
- Chưa xuất được biên bản: bảng giá còn việc chưa xong. …
- Chưa chọn câu nào để trả lời.
- Quá nhiều câu trong một lần (tối đa 200).
- Đáp án giả lập/kiểm thử (is_simulation=true) không được phép lưu vào Skill dùng cho lần sau — cần Ops xác nhận thật (OPS_CONFIRMED).
- Chưa cấu hình AI. Hãy chọn mức trực tiếp trong bảng bên dưới.
- AI chưa đọc được câu này. Hãy chọn mức trực tiếp trong bảng.
- Không tìm thấy bộ Skill đại lý!

</details>

<details>
<summary><b>Cài đặt AI</b> (7 câu). Thường do: Chưa có Key, Key sai, hết hạn mức, nhà cung cấp AI lỗi tạm thời.</summary>

- Nhà cung cấp AI không hợp lệ.
- Model AI không nằm trong danh sách được chọn.
- AI đang tắt trên máy chủ. Bật AI trong phần cài đặt rồi thử lại.
- Chưa cấu hình API Key cho ….
- API Key không hợp lệ (quá ngắn). Vui lòng kiểm tra lại.
- Chưa có API Key của ….
- Tên mô hình không hợp lệ.

</details>

<details>
<summary><b>Mẫu phiếu báo giá</b> (2 câu). Thường do: Thiếu tên công ty, logo sai dạng hoặc quá lớn.</summary>

- Tên công ty không được để trống.
- Logo phải là ảnh PNG, JPG hoặc WebP, tối đa khoảng 300 KB.

</details>

## D. Các con số cố định

| Con số | Giá trị |
|---|---|
| Mật khẩu tối thiểu | 10 ký tự |
| Phiên đăng nhập | 7 ngày kể từ lần dùng gần nhất |
| Nhập sai mật khẩu | 5 lần trong 15 phút → tạm khóa 15 phút |
| Báo bảng giá sắp hết hạn | Trước 7 ngày |
| Link gửi khách | Hết hạn cùng hạn phiếu; không ghi hạn thì 7 ngày; tối đa 30 ngày |
| Mức lời | 0% đến 300% |
| Hạn báo giá | 7 ngày (ngắn hơn nếu bảng giá hết hạn sớm hơn; giá cộng VAT 8% tối đa tới 31/12/2026) |
| Báo trước VAT 8% hết hạn | 14 ngày |
| Lịch sử báo giá | 50 phiếu mới nhất mỗi lần xem |
| Nhật ký | 200 thao tác gần nhất |
| So sánh giá | Hiện tối đa 100 dòng, bấm Xem tất cả để xem thêm |
| Logo phiếu | PNG, JPG, WebP, tối đa 300 KB |
| Số kiện (Tính giá nhanh, So sánh giá, yêu cầu của khách) | 1 đến 1000 |
| Cân nặng (So sánh giá, yêu cầu của khách) | Từ 0,1 kg |
