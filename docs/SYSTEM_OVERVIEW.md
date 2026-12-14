# Tổng quan cho lập trình viên

Đọc xong sẽ biết: hệ thống làm gì, một file đi qua những bước nào, quy tắc nào không được phá, kiểm thế nào sau khi sửa, và sửa ở đâu.

Cài đặt và chạy: [README](../README.md). Sơ đồ kiến trúc, trình tự, dữ liệu: [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md).

## Mới cập nhật (14/12/2026)

| Việc | Tóm tắt | Xem |
|---|---|---|
| Chọn cột giá theo nước, mã bưu chính | Bảng zone UPS theo nước; bảng mã bưu chính Úc, New Zealand; lọc cột châu Âu theo nước nhận | mục 7 |
| Tên cột, hãng giao | Cột "Zone 2, 3…" nằm sau cột ghi tên UPS/DHL được giữ đúng hãng; dòng phụ phí không còn bị đọc thành số vùng | `rate-repair.ts`, `rate-tables.ts` |
| Dòng cân | Đọc được "21kg trở lên" và dải gõ nhầm "11.-20" | `cells.ts` |
| Phí biến động theo nước | Lưu đủ từng nước, nêu trên cảnh báo báo giá, không tự cộng | mục 7 |
| Tra file gốc | Tìm và xem mọi dòng của file Excel ngay trên màn duyệt | mục 8 |
| Lưu đủ dữ liệu | Mọi dòng của mọi sheet vào bảng mới `sheet_rows` | mục 8 |

**Sau khi pull:** DB có thêm bảng `sheet_rows`: trong `backend` chạy `npx prisma db push` rồi `npm run build`. Không có biến môi trường mới. DB to gần gấp đôi (13 file: khoảng 290 MB lên 540 MB), bản sao lưu cũng vậy. Dữ liệu đã nạp từ trước phải nạp lại hoặc "đọc lại" mới có các cải tiến của bộ đọc.

## 1. Bài toán

Công ty mua dịch vụ vận chuyển quốc tế từ nhiều nhà cung cấp (NCC). Mỗi nhà gửi bảng giá Excel theo bố cục riêng: nhiều sheet, giá theo mức cân và vùng, phụ phí viết lẫn trong câu chữ. Hệ thống biến file đó thành bảng giá đã được người kiểm, rồi tính báo giá.

Nguyên tắc gốc: **không chắc thì khoá hoặc hỏi người, không tự đoán.** Người trong công ty được xem mọi giá; thứ gửi ra cho khách phải đúng.

```
frontend/  Next.js 14, cổng 3000. /api/* chuyển tiếp sang backend
backend/   NestJS + Prisma, cổng 3001
  src/modules/   intake, parser, skill, candidate, quote, catalog, rates, guidance
  src/domain/    công thức và quy tắc tính giá, không phụ thuộc NestJS
data/      SQLite k33_pricing.db, backups/, ai-runs.jsonl (không lên git)
storage/   file gốc đã nạp (không lên git)
tn/        file thật của NCC dùng để thử (không lên git)
```

## 2. Từ vựng

| Từ | Nghĩa |
|---|---|
| Receipt | Một lần nhận file. Nhận diện bằng SHA-256 của nội dung. |
| Batch | Một bản bảng giá đọc ra từ receipt, có số phiên bản theo NCC. |
| Item | Một dòng giá cước: dịch vụ, vùng, mức cân, giá, và **ô nguồn** trong file. |
| Surcharge rule | Một khoản phụ phí hoặc điều kiện: mặt hàng, vùng xa, phí bắt buộc, giới hạn. |
| PPXD | Phụ phí nhiên liệu. |
| Finding | Cảnh báo do code phát hiện (giá tụt bất thường, giá đổi so với bản trước...). |
| Câu hỏi (clarification) | Chỗ hệ thống không tự quyết được. `BLOCKER` thì chưa trả lời không duyệt được. |
| Skill đại lý | Những gì đã duyệt và đã trả lời cho một NCC, áp lại cho file sau. |
| Guidance | Tài liệu hướng dẫn người dùng tải lên để AI tham khảo. |

## 3. Vòng đời một bảng giá

```
Tải file → INGESTING → PENDING_REVIEW → (trả lời câu hỏi, duyệt phụ phí) → APPROVED → (áp dụng) → ACTIVE
```

| Trạng thái | Ý nghĩa | Dùng để báo giá? |
|---|---|---|
| `INGESTING` | Đang ghi, hoặc lần nạp bị đứt. Nạp lại hay đọc lại sẽ làm lại từ file gốc | Không |
| `AI_UNAVAILABLE` | PDF hoặc ảnh mà không gọi được AI | Không |
| `PENDING_REVIEW` | Đang chờ người kiểm, còn sửa được | Chỉ khi người dùng chủ động chọn, báo giá mang mã `NHAP-` |
| `APPROVED` / `SCHEDULED` | Đã chốt, khoá sửa, chưa dùng | Không |
| `ACTIVE` | Đang áp dụng | Có |
| `SUPERSEDED` | Bị bản mới thay | Không |
| `REJECTED` | Bị huỷ | Không |

Bảng đã khoá muốn sửa thì "Tạo bản chỉnh sửa" (clone sang batch mới), không sửa trực tiếp.

## 4. Nạp một file Excel

Giao diện gọi `POST /api/v1/intake/uploads`. File vào hàng đợi (`intake/upload-queue.service.ts`) và được đọc **lần lượt từng file**, vì SQLite chỉ cho một người ghi. File chờ nằm trong `storage/raw/_queue/`, máy chủ khởi động lại sẽ đọc tiếp.

`IntakeService.processUpload` làm theo thứ tự:

1. **Nhận diện NCC** theo tham số, tên file, rồi nội dung. Không nhận ra thì từ chối, không gộp vào mã chung.
2. **Chống nạp trùng** bằng SHA-256. File gốc lưu ở `storage/raw/` và không bao giờ sửa.
3. **Code đọc file** (xem mục 5). Mọi con số giá đều do code đọc.
4. **AI rà thêm**: hiểu cấu trúc sheet và ghi chú. Kết quả về PPXD/VAT chỉ được nhận khi câu trích có thật trong file (`verify-ai-quote.ts`). Phụ phí chỉ AI thấy được để ở `HOLD`, không cộng vào giá.
5. **Kiểm tra** (`parser/validators/rate-table.validator.ts`).
6. **Áp skill đại lý** đang `ACTIVE`, chỉ khi nội dung trong file trùng nguyên văn với cái đã duyệt.
7. **Ghi DB** trong một giao dịch (`writeParsed`, dùng chung cho nạp mới và đọc lại). Batch ở `INGESTING` cho tới khi xong bước 8.
8. **Lập câu hỏi** (`skill/lib/clarification-sync.ts`). Danh sách việc bắt buộc do code lập, nên chạy lại cho cùng kết quả.

> **Chú ý về AI:** bước 4 tự chạy khi `backend/.env` có khoá. Lúc đó nội dung file được gửi ra ngoài. Muốn chạy không AI thì bỏ trống các khoá.

CSV đọc bằng code. **PDF và ảnh thì AI đọc cả con số**, nên người duyệt phải soi kỹ hơn.

## 5. Bộ đọc Excel

Điểm vào: `parser/strategies/excel-parser.strategy.ts`; các phần nằm trong `strategies/excel/`. Mỗi sheet được dựng thành lưới ô (kèm ô gộp), rồi phân loại:

| Loại sheet | Xử lý |
|---|---|
| Bảng nước → vùng | `country-zones.ts`. Nhiều khối đặt cạnh nhau được đọc riêng, mỗi khối theo hãng ghi ở tiêu đề. Bảng UPS có cột Saver, Expedited riêng |
| Bảng mã bưu chính → vùng (Úc, New Zealand) | `postcode-zones.ts` (xem mục 7) |
| Vùng xa, ZIP, phụ phí | `fee-sheets.ts`, `../uk-remote-block.ts` |
| Phụ thu theo mặt hàng | `item-fee-table.ts`, `commodity-block.ts` |
| Bảng cước | Các bước dưới |

Với bảng cước, thứ tự là:

| Bước | File | Làm gì |
|---|---|---|
| 1 | `rate-tables.ts` | Tìm cột cân, tiêu đề, đọc giá. Hỗ trợ bảng cạnh nhau và chồng nhau |
| 2 | `horizontal-bands.ts` | Bảng có mức cân nằm ngang (trucking) |
| 3 | `step-table.ts` | Bảng "0,5kg đầu / mỗi 0,5kg tiếp theo" (`PER_STEP`) |
| 4 | `rate-repair.ts` | Nối phần bảng bị tách, gán vùng cho bảng con không có tiêu đề |
| 5 | `column-labels.ts` | Đảm bảo hai cột giá khác nhau không trùng tên |
| 6 | `fluctuation-notes.ts`, `footnote-surcharges.ts` | Phụ phí viết trong câu chữ; bảng phí biến động theo nước (lưu đủ từng nước) |
| 7 | `unread-cells.ts` | Đối soát: ô trông như tiền, câu có tiền mà chưa đọc |

Bước 7 quan trọng nhất khi sửa bộ đọc: **ô không đọc được phải được báo ra, không được biến mất.** Mỗi sheet còn ô chưa đọc sinh một câu hỏi `BLOCKER`.

## 6. Điều kiện để duyệt

Trong `CandidateService.approveBatch`. Từ chối nếu còn bất kỳ điều nào:

- dòng giá lỗi (`ERROR`), hoặc batch không có dòng nào;
- mã vùng xa, phụ phí bắt buộc, hoặc quy tắc bắt buộc chưa tự tính được mà chưa "Duyệt" hoặc "HOLD";
- câu hỏi `BLOCKER` chưa trả lời;
- dòng chưa rõ PPXD hoặc VAT (trừ sheet đã được chọn "giữ khoá" PPXD: chốt được bảng nhưng dòng đó không ra báo giá);
- cảnh báo bắt buộc xác nhận chưa được bấm "Đúng rồi", gồm cả giá thay đổi so với bản trước.

**Khoản "duyệt khi cần"** (`domain/rule-review.ts`): phụ thu mặt hàng, phí nhập khẩu, điều khoản, miễn trừ, giới hạn. Không chặn duyệt bảng, nhưng chưa duyệt thì không được dùng: loại hàng vẫn hiện với nhãn "(chưa duyệt)" và chọn vào sẽ khoá báo giá.

Dòng bảng mã bưu chính → vùng (`ZIP_ZONE_MAP`) là dữ liệu tra cứu, không phải phụ phí: không cần duyệt, đi cùng bảng khi chốt. `tiersJson` của dòng này ghi mã dịch vụ, không phải bậc tiền.

Duyệt chưa phải là dùng. Phải bấm "Áp dụng" (`activateBatch`), có ba cách (`candidate/replace-scope.ts`):

- `REPLACE_SAME` (mặc định): chỉ thay bảng cùng dịch vụ, nhận biết bằng **trùng tên sheet giá**. Nếu bản mới đổi hết tên sheet thì bị coi là dịch vụ khác; màn hình liệt kê file ngừng dùng và file còn giữ để người duyệt kiểm.
- `REPLACE_ALL`: thay mọi bảng đang dùng của NCC.
- `KEEP_OLD`: giữ tất cả.

## 7. Tính báo giá

`QuoteService.simulateQuote` chọn dữ liệu, `DomainPricingEngine` (`domain/pricing-engine.service.ts`) tính.

1. Chỉ lấy batch `ACTIVE` còn hiệu lực ở ngày gửi. Có ZIP đích thì vùng không phục vụ ZIP đó bị khoá (`domain/destination.ts`).
   - **Vùng theo nước** (`domain/country-zone-match.ts`): chỉ chiều gửi đi; bảng Saver chỉ áp cho giá Saver của đúng nhóm sheet.
   - **Cột châu Âu** (`domain/europe.ts`): sheet gắn vùng chung `EU`, cột được lọc theo tên nước trong tên cột, rồi theo bảng vùng của sheet. Cột không ghi nước mà sheet cũng không có bảng vùng thì vẫn hiện. "Áo", "Ý" chỉ nhận khi người dùng gõ, không dò trong tên cột ("QUẦN ÁO", "LƯU Ý").
   - **Vùng theo mã bưu chính** (`domain/postcode-zone.ts`): chỉ áp khi đại lý gửi bảng tra cho đúng mã dịch vụ của cột giá (Úc, ví dụ `AIR-AU`) hoặc bảng "Zone Guide" (New Zealand). Sai vùng, không có trong bảng, hoặc một mã ghi nhiều vùng thì khoá và nêu lý do. Mã dịch vụ đảo hai đuôi cuối (`…-BH-TOLL` và `…-TOLL-BH`) coi là một.
2. Cân tính cước = max(cân thật, cân thể tích). Kích thước nhập cho **mỗi kiện**.
3. Ba mức giá: cước gốc → cộng PPXD → cộng phụ phí và VAT (giá vốn). Markup cộng sau cùng.
4. Thiếu thứ bắt buộc (PPXD, tỷ giá, vùng...) thì trả **"không báo giá được" kèm lý do**, không trả số.
5. Mỗi lần tính lưu một `QuoteSnapshot` không sửa được.

**Phí biến động theo nước** (`domain/country-fees.ts`): bảng "nước → phí/kg" nằm trong `tiersJson` của lưu ý phí biến động. Báo giá tới nước có trong bảng thì cảnh báo nêu mức phí và ô nguồn; tiền **không** được cộng, giá vẫn khoá gửi khách.

**Gửi cho khách** (`frontend/src/lib/export-gate.ts`). Không in được khi:

- bảng chưa duyệt hoặc giá đang khoá;
- chưa kiểm được phụ phí vùng xa;
- cân đúng mốc giữa hai mức mà file không nói thuộc mức nào;
- còn phí ghi trong file chưa cộng vào giá (phí bắt buộc, biến động/cao điểm, trucking).

Thiếu nước nhận, mã bưu chính hoặc kích thước thì ghi "giá tạm tính". Giá chỉ áp cho một khu vực hoặc loại hàng thì kèm câu nhắc. **Các khoá này mới ở giao diện, máy chủ chưa chặn.**

## 8. Tra file gốc

Không phải bảng nào cũng thành giá. Màn duyệt có nút **"Tra file gốc"** (chỉ file `.xlsx`): tìm chữ không cần dấu trên mọi sheet, hoặc xem lần lượt từng dòng của một sheet.

- API: `GET /api/v1/intake/batches/:batchId/source-search?q=&sheet=&offset=&row=&limit=` (`limit` tối đa 100).
- `modules/intake/source-workbook.ts` đọc thẳng file gốc, không qua bộ đọc giá, không ghi DB. Giữ 3 file gần nhất trong bộ nhớ; lần đầu mỗi file mất khoảng 10 giây.
- Giao diện: `frontend/src/components/blocks/SourceBrowser.tsx`.

**Lưu đủ dữ liệu** (`modules/intake/sheet-rows.ts`): khi nạp hoặc đọc lại file `.xlsx`, mọi dòng có dữ liệu được ghi vào `sheet_rows` (`cellsJson` theo chữ cột), không phụ thuộc bộ đọc giá có hiểu bảng hay không. Dòng thuộc danh sách "Country | Low | High" có thêm cột `country`, `lowCode`, `highCode`. Chưa có chỗ nào dùng bảng này để tính giá. Kiểm bằng `npm run store:check`.

| Dữ liệu trong file | Nằm ở đâu | Vào báo giá |
|---|---|---|
| Giá cước | DB (`candidate_items`) | Có, khi bảng `ACTIVE` |
| Phụ phí đọc được, mã bưu chính, vùng theo nước | DB | Có, theo quy tắc ở mục 6, 7 |
| Phí biến động theo nước | DB | Chỉ nêu trên cảnh báo |
| Giá container, hàng nhập về Việt Nam, phí phát Philippines, danh sách vùng xa toàn cầu, một số phụ thu lẻ | DB (`sheet_rows`), xem bằng "Tra file gốc" | Không |

## 9. Quy tắc không được phá

1. `UNKNOWN` khác `0`. Không biết PPXD/VAT/tiền tệ thì không coi là không thu.
2. Số giá lấy từ code đọc file, không lấy từ câu trả lời của AI.
3. File gốc và quote snapshot không sửa.
4. Chỉ `ACTIVE` mới vào báo giá thật.
5. Chữ đưa cho khách không được lộ tên đại lý, giá vốn, biên lãi (`frontend/src/lib/public-quote.ts`, `backend/src/modules/quote/customer-view.ts`).
6. Không thêm `any`, `@ts-ignore`, `eslint-disable`, `it.skip`.
7. Đổi cách đọc file thì làm đủ mục 10.

## 10. Kiểm sau khi sửa

Chạy trong `backend`, trừ dòng cuối:

| Lệnh | Kiểm gì | Ghi chú |
|---|---|---|
| `npm test` | Test tích hợp và bộ giá chuẩn | Cần `tn/` |
| `npm run reader:check -- <thư mục>` | Đọc lại XML gốc bằng đường riêng: giá có khớp ô, ô tiền nào bị bỏ, sheet nào mất dòng so với mốc | Hơn 10 phút với khoảng 20 file. Cần `npm run build` trước. `--update` để lưu mốc mới |
| `npm run flow:check -- <thư mục>` | Đi cả luồng: nạp → trả lời → duyệt → áp dụng → báo giá | Khoảng 30 phút. Cần build trước. DB tạm, không AI, đáp án và tỷ giá là giả. Đừng build trong lúc chạy |
| `npm run store:check` | Mọi ô của file gốc đã nạp có trong `sheet_rows` | Cần build trước. Chỉ đọc DB |
| `npm test` trong `frontend` | Khoá xuất báo giá, chữ gửi khách | |

Mã thoát 1 của hai lệnh `check` nghĩa là "có điểm cần xem", không nhất thiết là hỏng: đọc danh sách in ra.

**Sửa bộ đọc cho một file đọc sai:**

1. Tìm ô nguồn: mỗi item lưu `sheet` và địa chỉ ô.
2. Viết test nhỏ tái hiện bằng lưới ô giả (mẫu: `test/integration/table-merging.test.js`).
3. Sửa theo đặc điểm của bố cục, không theo tên NCC hay địa chỉ ô cụ thể.
4. Chạy `npm test` và `reader:check`. Mất dòng giá so với mốc thì phải giải thích được từng dòng trước khi `--update`.

Dữ liệu đã nạp **không tự đổi** khi sửa code: phải "đọc lại" batch đang chờ duyệt, hoặc nạp lại.

## 11. Sửa ở đâu

Đường dẫn tính từ `backend/src/`, trừ khi ghi khác.

| Việc | Chỗ |
|---|---|
| Đọc sai giá cước | `modules/parser/strategies/excel/` (bảng ở mục 5) |
| Số tiền trong câu chữ | `modules/parser/money-text.ts` |
| Thêm câu hỏi cho người kiểm | `modules/skill/lib/clarification-sync.ts` |
| Xử lý câu trả lời | `modules/skill/lib/clarification-answer.ts` |
| Skill đại lý | `modules/skill/lib/skill-generate.ts`, `skill-apply.ts`; `modules/skill/rule-memory.ts`, `answer-memory.ts` |
| Công thức tính giá | `domain/pricing-engine.service.ts` |
| Cảnh báo phạm vi báo giá | `domain/quote-coverage.ts` |
| Gọi AI, cache, chọn model | `infrastructure/ai-gateway/` |
| Sao lưu, khôi phục | `infrastructure/backup/db-backup.ts`, `backend/scripts/restore-backup.js` |
| Cấu trúc DB | `backend/prisma/schema.prisma` |
| Màn duyệt | `frontend/src/components/features/IntakeGateTab.tsx` và `intake-gate/` (state ở `useIntakeGate.tsx`) |
| Gọi API từ giao diện | `frontend/src/hooks/usePricingQueries.ts` |

Danh sách API: `http://127.0.0.1:3001/api/docs`.

## 12. Hạn chế đã biết

- Chưa có đăng nhập, phân quyền. Tên người duyệt là tự khai. Chỉ chạy nội bộ.
- Bộ đọc đoán bố cục bằng quy tắc rút từ các file đã có. File bố cục lạ có thể đọc sót hoặc hiểu sai. Đề xuất: [THIET_KE_CAU_HINH_NCC.md](THIET_KE_CAU_HINH_NCC.md) (chờ duyệt).
- Một số bảng cố ý chưa đọc thành giá, ví dụ giá riêng theo mặt hàng và theo vùng cùng lúc; cột giá không có tiêu đề cần hỏi NCC.
- Danh sách vùng xa toàn cầu dạng dải mã (UPS, FedEx: nước, từ mã, đến mã) chưa dùng để tính; báo giá liên quan vẫn cảnh báo "chưa kiểm được vùng xa". Cần bảng dữ liệu riêng.
- Giá theo mặt hàng và theo vùng cùng lúc, giá nguyên container, hàng nhập về Việt Nam chưa báo giá được (chỉ tra ở file gốc).
- Ảnh bảng giá chỉ đọc được khi bật AI.
- Nhiều file không ghi PPXD hoặc VAT nên phải hỏi NCC mới báo giá được.
- Đọc file chạy chung tiến trình với API, tốn bộ nhớ (khoảng 1,5 GB khi nạp liền nhiều file).
- `clarification-sync.ts`, `quote.service.ts`, `ai-gateway.service.ts`, `intake.service.ts` còn lớn.
- `schema.prisma` **ghi cứng đường dẫn database thật**: đặt `DATABASE_URL` không có tác dụng. Test cần DB riêng phải tạo schema tạm (xem `test/integration/db-backup.test.js`).

## 13. Vận hành

- **Sao lưu:** lúc khởi động và mỗi 6 giờ khi dữ liệu đổi, vào `data/backups/`, giữ 10 bản.
- **Khôi phục:** tắt máy chủ, trong `backend` chạy `npm run db:restore -- <tên file>`. Không kèm tên thì liệt kê các bản.
- **Báo giá mẫu:** `npm run samples:make` tạo `data/bao-gia-mau/mau.csv`; người phụ trách đánh dấu ca đúng; `npm run samples:check` tính lại trên bản sao DB và báo ca lệch.
