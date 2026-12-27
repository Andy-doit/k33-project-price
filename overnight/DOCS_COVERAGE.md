# DOCS_COVERAGE — tài liệu hướng dẫn docs/huong-dan (đêm 26→27/12/2026)

## 1. Màn nào có trong tài liệu

| Màn (menu) | Vai thấy | Trang tài liệu | Ảnh |
|---|---|---|---|
| Đăng nhập, Đổi mật khẩu | Mọi vai | quan-tri/01, sale/01 | 01 |
| Khung app: menu, chuông, nút AI, Nạp bảng giá mới | Mọi vai (khác nhau theo vai) | quan-tri/01, sale/01 | 02, 10 |
| Trợ lý bảng giá | Quản trị, Ops | quan-tri/02 | 10–18 |
| Kiểm duyệt (chi tiết) | Quản trị, Ops | quan-tri/10 (tóm tắt ở quan-tri/02) | 20 |
| Ghi nhớ theo đại lý | Quản trị, Ops | quan-tri/02 | 21 |
| Phiên bản & vùng giá (gồm PPXD theo đại lý, Tra nước → zone) | Quản trị, Ops | quan-tri/02, quan-tri/10 | 22 |
| So sánh giá | Quản trị, Ops, Sale | sale/02, quan-tri/09 | 30, 32 |
| Bảng giá đang dùng | Quản trị, Ops, Sale có giá vốn | sale/07, quan-tri/09 | 23 |
| Tính giá nhanh | Quản trị, Ops, Sale có giá vốn | sale/07, quan-tri/09 | 31 |
| Phiếu báo giá, Link gửi khách | Quản trị, Ops, Sale | sale/03 | 33, 36, 51 |
| Lịch sử báo giá | Quản trị, Ops, Sale | sale/04 | 37 |
| Yêu cầu báo giá | Quản trị, Ops, Sale | sale/05 | 38, 39 |
| Khách hàng | Quản trị, Ops, Sale | quan-tri/04, sale/06 | 34, 35 |
| Cổng khách (vai Khách hàng) | Khách hàng | quan-tri/04 | 50, 52 |
| Link báo giá (khách, không đăng nhập) | Ai có link | sale/03 | 51 |
| Cài đặt AI | Quản trị | quan-tri/07 | 44 |
| Người dùng | Quản trị | quan-tri/03 | 40, 41 |
| Mức lời | Quản trị | quan-tri/05 | 42 |
| Mẫu phiếu báo giá | Quản trị | quan-tri/06 | 43 |
| Nhật ký | Quản trị | quan-tri/08 | 45 |

Đủ 15 màn trong menu (NAVS_BY_ROLE ở frontend/src/app/page.tsx) cộng cổng khách và trang link báo giá.

## 2. Bảng quyền

phan-quyen.md lấy từ code: danh sách màn theo vai (NAVS_BY_ROLE, SALES_WITHOUT_COST) và quyền 110 đường API (@Roles, @RequiresCost trong backend/src/modules/**/*.controller.ts), đã thử thật trên dữ liệu mẫu (FINDINGS R117, R122, F242).

## 3. Câu báo lỗi

phu-luc.md mục C: 171 câu báo lỗi khác nhau trích từ backend/src (mọi `throw new …Exception('…')` có chữ tiếng Việt), Câu chép nguyên văn; "…" là chỗ máy điền tên, số, ngày. Chia 2 phần: C1 là 29 câu hay gặp kèm cách xử lý (đã đối chiếu từng câu với mã nguồn); C2 là đủ 171 câu, chia 12 nhóm theo việc đang làm, thu gọn sẵn, bấm tên nhóm mới mở.

## 4. Chuỗi giao diện

Cách đo: trích mọi chuỗi chữ tiếng Việt trong frontend/src (88 file, 1.537 chuỗi đo được sau khi bỏ chuỗi quá ngắn), lấy đoạn chữ dài nhất của mỗi chuỗi (bỏ phần `${…}`), tìm nguyên văn trong tài liệu (không phân biệt hoa thường). Kết quả: **785/1.537 (51%)**.

Phần chưa có nguyên văn trong tài liệu chủ yếu là:
- câu báo kết quả có ghép lỗi máy chủ (VD "Lỗi cập nhật: …"): nội dung lỗi đã liệt kê ở phụ lục C;
- nhãn cho trình đọc màn hình (aria-label), chú thích khi rê chuột;
- các dạng câu của cùng một thông báo (số ít/số nhiều, có/không tên);
- chi tiết sâu của màn Kiểm duyệt (đã mô tả theo ý, không chép từng câu);
- 2 file không được màn nào dùng (GuidedIntakeWizard.tsx, ClarificationChecklistPanel.tsx) đã xóa sáng 27/12 (N31).

Bảng theo file (script: docs27/cover.py, chạy lại khi sửa tài liệu):

| Màn | File | Chuỗi có trong tài liệu |
|---|---|---|
| (chuỗi dùng chung) | `lib/api-client.ts` | 0/5 |
| (chuỗi dùng chung) | `lib/assistant.ts` | 17/40 |
| (chuỗi dùng chung) | `lib/export-gate.ts` | 4/4 |
| (chuỗi dùng chung) | `lib/group-rules.ts` | 0/1 |
| (chuỗi dùng chung) | `lib/interview.ts` | 0/6 |
| (chuỗi dùng chung) | `lib/labels.ts` | 19/44 |
| (chuỗi dùng chung) | `lib/money.ts` | 0/4 |
| (chuỗi dùng chung) | `lib/public-quote.ts` | 4/16 |
| (chuỗi dùng chung) | `lib/top-options.ts` | 0/3 |
| (chuỗi dùng chung) | `lib/unusual-confirm.ts` | 1/1 |
| (chuỗi dùng chung) | `lib/weight.ts` | 0/1 |
| (chú thích thuật ngữ) | `components/ui/index.tsx` | 1/8 |
| (hộp xác nhận chung) | `components/blocks/ConfirmDialog.tsx` | 1/2 |
| (khung chờ tải) | `components/primitives/TableSkeletonRows.tsx` | 0/2 |
| (tiêu đề trang) | `app/layout.tsx` | 0/2 |
| (trang lỗi) | `app/error.tsx` | 0/1 |
| (trang lỗi) | `app/global-error.tsx` | 0/2 |
| Bảng giá đang dùng | `components/features/RatesMatrixTab.tsx` | 34/43 |
| Chuông | `components/blocks/NotificationBell.tsx` | 4/5 |
| Cài đặt AI | `components/blocks/AiConfigModal.tsx` | 0/1 |
| Cài đặt AI | `components/blocks/AiConfigPanel.tsx` | 19/30 |
| Cài đặt AI | `components/features/AiSettingsTab.tsx` | 1/5 |
| Cổng khách | `components/features/CustomerPortal.tsx` | 15/29 |
| Ghi nhớ theo đại lý | `components/features/PartnerSkillsTab.tsx` | 2/19 |
| Ghi nhớ theo đại lý | `components/features/SkillsScreen.tsx` | 7/30 |
| Khung app, menu, tên màn | `app/page.tsx` | 56/65 |
| Khung app, menu, tên màn | `app/q/[token]/page.tsx` | 1/1 |
| Khách hàng | `components/features/CustomersScreen.tsx` | 25/34 |
| Kiểm duyệt (chi tiết) | `components/features/IntakeGateTab.tsx` | 2/5 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/ApprovalFooter.tsx` | 13/24 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/BulkActionBar.tsx` | 1/3 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/GateHeader.tsx` | 14/31 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/ItemsTable.tsx` | 15/17 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/ListTools.tsx` | 8/13 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/LockBanners.tsx` | 6/11 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/PolicyPanel.tsx` | 12/18 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/ReplaceWarning.tsx` | 2/3 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/SheetInspector.tsx` | 7/13 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/SheetTabs.tsx` | 2/4 |
| Kiểm duyệt (chi tiết) | `components/features/intake-gate/useIntakeGate.tsx` | 9/27 |
| Kiểm duyệt: Cần kiểm tra | `components/features/FindingsPanel.tsx` | 12/48 |
| Kiểm duyệt: file gốc | `components/blocks/SourceBrowser.tsx` | 2/11 |
| Kiểm duyệt: file gốc | `components/blocks/SourceGrid.tsx` | 0/2 |
| Kiểm duyệt: lưới giá | `components/blocks/PriceMatrix.tsx` | 11/31 |
| Kiểm duyệt: người duyệt | `components/blocks/ReviewerFields.tsx` | 1/2 |
| Kiểm duyệt: phụ phí | `components/blocks/MandatoryFeesCard.tsx` | 0/1 |
| Kiểm duyệt: phụ phí | `components/features/BulkRulePanel.tsx` | 3/12 |
| Kiểm duyệt: phụ phí | `components/features/IntakeTaskBoard.tsx` | 19/24 |
| Kiểm duyệt: phụ phí | `components/features/PolicyRuleActions.tsx` | 7/16 |
| Kiểm duyệt: sửa ô | `components/blocks/CandidateModals.tsx` | 8/31 |
| Link báo giá (khách) | `components/features/PublicQuote.tsx` | 7/11 |
| Link gửi khách | `components/blocks/QuoteSharePanel.tsx` | 8/12 |
| Lịch sử báo giá / phiếu | `components/features/QuoteSnapshotsTab.tsx` | 32/35 |
| Menu trái | `components/blocks/AppSidebar.tsx` | 5/6 |
| Mẫu phiếu báo giá | `components/features/admin/QuoteDocumentScreen.tsx` | 15/23 |
| Mức lời | `components/features/admin/PoliciesScreen.tsx` | 16/23 |
| Người dùng | `components/features/admin/UsersScreen.tsx` | 35/43 |
| Nhật ký | `components/features/admin/AuditScreen.tsx` | 18/23 |
| Nạp bảng giá mới | `components/features/UploadDrawer.tsx` | 4/37 |
| Phiên bản & vùng giá | `components/features/CatalogAndZonesTab.tsx` | 10/15 |
| Phiên bản & vùng giá: PPXD | `components/features/FuelSurchargePanel.tsx` | 31/49 |
| Phiếu: đầu phiếu | `components/blocks/QuoteLetterhead.tsx` | 1/1 |
| So sánh giá | `components/features/CompareQuotesTab.tsx` | 35/49 |
| So sánh giá: biên lãi | `components/primitives/MarkupControl.tsx` | 5/7 |
| So sánh giá: tóm tắt | `components/features/TopServices.tsx` | 1/5 |
| Tiến độ đọc file | `components/features/UploadJobList.tsx` | 3/17 |
| Tiến độ đọc file | `components/features/UploadTray.tsx` | 8/21 |
| Trợ lý bảng giá | `components/features/assistant/AiRereadButton.tsx` | 3/10 |
| Trợ lý bảng giá | `components/features/assistant/AiWaitingCard.tsx` | 5/14 |
| Trợ lý bảng giá | `components/features/assistant/ApproveCard.tsx` | 10/17 |
| Trợ lý bảng giá | `components/features/assistant/AssistantTab.tsx` | 28/61 |
| Trợ lý bảng giá | `components/features/assistant/BasicAllinCard.tsx` | 7/9 |
| Trợ lý bảng giá | `components/features/assistant/DraftTablePanel.tsx` | 10/14 |
| Trợ lý bảng giá | `components/features/assistant/FindingsCard.tsx` | 10/15 |
| Trợ lý bảng giá | `components/features/assistant/PartnerPickCard.tsx` | 3/4 |
| Trợ lý bảng giá | `components/features/assistant/QuestionCard.tsx` | 11/23 |
| Trợ lý bảng giá | `components/features/assistant/SheetInterview.tsx` | 11/18 |
| Trợ lý bảng giá | `components/features/assistant/SupplierQuestionsCard.tsx` | 4/7 |
| Trợ lý bảng giá | `components/features/assistant/TypedAnswerForms.tsx` | 9/17 |
| Trợ lý: báo cáo AI | `components/blocks/AiRunReport.tsx` | 3/15 |
| Trợ lý: phí vùng xa | `components/features/RemoteBatchPanel.tsx` | 3/10 |
| Tính giá nhanh | `components/features/QuoteSimulatorTab.tsx` | 20/52 |
| Tính giá nhanh: kết quả | `components/features/QuoteResultPanel.tsx` | 12/24 |
| Yêu cầu báo giá | `components/features/RequestsScreen.tsx` | 15/21 |
| Đăng nhập | `components/features/LoginScreen.tsx` | 4/6 |
| Đổi mật khẩu | `components/features/admin/ChangePasswordDialog.tsx` | 6/9 |

## 5. Ảnh

35 ảnh trong docs/huong-dan/anh/, đánh số theo tên file (Hình N = file N-…). Chụp từ bản chạy trên máy với **dữ liệu mẫu** (Đại lý mẫu Alpha/Beta, Công ty Mẫu Minh An, tài khoản demo), không có dữ liệu thật. Ảnh 02, 30, 33, 36, 42, 45, 46, 51 chụp đêm 27/12 sau khi đóng băng code (bản build có F231–F243); các ảnh khác chụp đêm 26/12, nội dung màn không đổi ở những chỗ ảnh thể hiện. Ảnh 36 che phần mã cuối link gửi khách bằng dấu •. Ảnh 34 là màn Khách hàng của Quản trị; ảnh 46 là màn đó khi Sale đăng nhập.

## 6. Kiểm tra

- Đọc độc lập bằng subagent (đọc tài liệu đối chiếu code, xem mẫu ảnh): xem mục 7.
- Quét bí mật và dữ liệu thật trong docs/ và overnight/: xem LOG.

## 7. Kết quả đọc độc lập

Một subagent đọc toàn bộ bản nháp, đối chiếu với mã nguồn frontend/backend và xem các ảnh. Nêu 14 điểm; đã sửa cả 14:

| # | Điểm nêu | Đã sửa |
|---|---|---|
| 1 | Cột giá mua, đại lý ở So sánh giá chỉ hiện khi tick "Hiện thông tin nội bộ" | sale/02, sale/07 |
| 2 | Ops không đổi được Sale phụ trách, không khóa khách | quan-tri/04, phan-quyen |
| 3 | Ảnh 51 còn hạn cũ | chụp lại từ phiếu 27/12 (hạn 31/12/2026) |
| 4 | Nút trên dòng khách tên là "Phiếu" | sale/06, quan-tri/04 |
| 5 | Thiếu ô "Tuyến" ở So sánh giá | sale/02 |
| 6 | Chỉ Sale đến màn "Phiên bản & vùng giá" mà Sale không có | sale/02, phu-luc B |
| 7 | Bảng giá đang dùng thiếu cột Tuyến, PPXD và nút trang (100 dòng) | sale/07 (màn này mô tả ở đó) |
| 8 | Khóa đăng nhập là 5 lần sai trong 15 phút, theo tài khoản và mạng | quan-tri/01, sale/01, phan-quyen, phu-luc |
| 9 | Sale không thấy trạng thái AI | phan-quyen |
| 10 | Nút chỉ có biểu tượng (chìa khóa, mũi tên, ✕, ☰, thu gọn) | quan-tri/01, sale/01, sale/03 |
| 11 | Phụ lục C quá dài, nhiều chữ kỹ thuật | tách C1 (29 câu hay gặp) và C2 (đủ, thu gọn) |
| 12 | Câu chữ dòng "Xem mức lời" của Sale | phan-quyen |
| 13 | Tên danh sách là "Bảng giá đang chờ duyệt" | quan-tri/02 |
| 14 | Thiếu: báo trước 7 ngày khi bảng giá sắp hết hạn; link tối đa 30 ngày | phu-luc D |

Ảnh: subagent xác nhận mọi ảnh dùng dữ liệu mẫu; nêu thêm ảnh 34 là màn của Quản trị (đã thêm ảnh 46 cho Sale) và ảnh 36 lộ mã link trên máy thử (đã chụp lại và che mã).

## 8. Cập nhật tối 27/12/2026 (theo F307–F324)

| Thay đổi trong app | Trang tài liệu | Ảnh |
|---|---|---|
| So sánh giá nhận tên nước tiếng Việt thường gặp (Mỹ, Anh, Úc, Nhật Bản…, thêm Nga, Thổ Nhĩ Kỳ, Mã Lai, Miến Điện, Tân Tây Lan; châu Âu có sẵn) (F314, F326); Tìm nhanh không AI nhận Hồng Kông, Ma Cao, Ấn Độ, Indonesia, Philippines (F325) | sale/02 (ô Nước nhận, Không ra kết quả), phu-luc B | 30 chụp lại (gõ "Nhật Bản") |
| Cột giá ghi mã nước ("Zone 1- HK", "Zone 3-JP/CN/TW/KR") chỉ dành cho các nước đó (F313, F322–F324) | sale/02 (Đọc kết quả), phu-luc B | — |
| Câu tỷ giá chỉ hỏi loại tiền chưa có tỷ giá chung; ô đã gõ cho loại vừa có tỷ giá chung không gửi đi (F310, F311, F321) | quan-tri/02 (Bước 3) | — (cần tải file mẫu để có câu hỏi; lời đã đủ) |
| Câu đã trả lời: "· hệ thống tự ghi", ngày kiểu Việt (F307, F309); ô của câu đổi sau đồng bộ (F312) | quan-tri/02 (Bước 3) | — |
| Nút "Xóa ghi chú" ở Mức lời (F283/F290, phiên ngày) | quan-tri/05 | 42 chụp lại |

Ảnh chụp lại dùng dữ liệu mẫu (Công ty Mẫu Minh An, Đại lý mẫu, tài khoản demo), không có dữ liệu thật. PDF: ghép README + Luồng tổng quan + trang của vai + Phân quyền + Phụ lục thành 2 file (Quản trị & Ops, Sale).

## 9. Bổ sung 27/12 tối muộn (22:27–22:40, chủ dự án: "bổ sung toàn bộ tài liệu pdf")

Rà từng màn so với tài liệu (script đếm chuỗi giao diện chưa có trong tài liệu, scratch docs28/miss.py), bổ sung chỗ thiếu ý (không chép từng câu báo lỗi):
- quan-tri/02: khung **Nạp bảng giá mới** (chọn đại lý, model AI, dữ liệu nào gửi AI, file trùng, ảnh/PDF khi chưa có AI, danh sách file vừa nạp) + Hình 19 mới; khung **Tiến độ đọc file** (bảng trạng thái, nút); các khung khác trong bảng (sheet khóa báo giá, câu AI còn mở, điểm nên xem, bảng chưa có giá, đọc lại bằng AI); trả lời bằng lời, chọn ngày, ô chưa đọc; **Ghi nhớ theo đại lý** viết lại (ghi nhớ mới luôn Nháp, phải Kích hoạt; trạng thái; xem/tải/lưu trữ/xóa; tài liệu hướng dẫn AI: phạm vi, tóm tắt 4.000 ký tự, tổng 8.000, bản mới, tắt/xóa) + Hình 21 chụp lại, Hình 24 mới.
- quan-tri/10: thêm 11 loại điểm "Cần kiểm tra", cách đánh dấu Đúng rồi/Hoàn tác, Tra file gốc, cửa sổ sửa một ô cước.
- sale/02: khung tóm tắt kết quả (đường bay/biển/bộ, phương án, khoảng giá theo vùng, dòng chữ đỏ), cách gõ số cân (dấu phẩy, không viết 1.200), lọc tuyến không ra giá. sale/05: dòng "Đang báo giá cho yêu cầu", nút Báo giá thường.
- phu-luc B: 4 câu hỏi mới (ghi nhớ chưa kích hoạt, đại lý đổi cách tính, gõ 1.200, tài liệu hướng dẫn AI).
- Sửa lời sai: tài liệu cũ viết như thể file sau tự được điền sẵn sau khi duyệt; thật ra phải kích hoạt ghi nhớ (ghi N54).
- Ảnh chụp trên bản sao dữ liệu mẫu w28d (tên đại lý mẫu, file chọn thử tên TEST, tài liệu hướng dẫn TEST). Không mở danh sách đại lý khi chụp.
- PDF: Ops 60 link/28 ảnh, Sale 41 link/12 ảnh, 0 link hỏng, 0 bảng tràn. Quét diff: 0 bí mật/tên thật.

