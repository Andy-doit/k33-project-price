# Tổng quan hệ thống

Tài liệu cho lập trình viên mới. Đọc xong sẽ biết: hệ thống làm gì, một file đi qua những bước nào, quy tắc nào không được phá, và sửa ở đâu.

## 1. Bài toán

Công ty mua dịch vụ vận chuyển quốc tế từ nhiều nhà cung cấp. Mỗi nhà gửi bảng giá Excel theo bố cục riêng: nhiều sheet, giá theo mức cân và vùng, phụ phí viết lẫn trong câu chữ. Hệ thống biến file đó thành bảng giá đã được người kiểm, rồi tính báo giá.

Nguyên tắc gốc: **không chắc thì khoá hoặc hỏi người, không bao giờ tự đoán.** Báo giá sai là mất tiền thật.

## 2. Từ vựng

| Từ | Nghĩa |
|---|---|
| Receipt | Một lần nhận file. Nhận diện bằng SHA-256 của nội dung. |
| Batch | Một bản bảng giá đọc ra từ receipt, có số phiên bản theo nhà cung cấp. |
| Item | Một dòng giá cước: dịch vụ, vùng, mức cân, giá, và **ô nguồn** trong file. |
| Surcharge rule | Một khoản phụ phí hoặc điều kiện: mặt hàng, vùng xa, phí bắt buộc, giới hạn. |
| PPXD | Phụ phí nhiên liệu (xăng dầu). |
| Finding | Cảnh báo do code phát hiện (giá tụt bất thường, giá đổi so với bản trước...). |
| Câu hỏi (clarification) | Chỗ hệ thống không tự quyết được. `BLOCKER` thì chưa trả lời không duyệt được. |
| Skill đại lý | Những gì đã duyệt và đã trả lời cho một nhà cung cấp, áp lại cho file sau. |
| Guidance | Tài liệu hướng dẫn người dùng tải lên để AI tham khảo. Không bắt buộc AI theo. |

## 3. Vòng đời một bảng giá

```
Tải file → INGESTING → PENDING_REVIEW → (trả lời câu hỏi, duyệt phụ phí) → APPROVED → (áp dụng) → ACTIVE
```

| Trạng thái | Ý nghĩa | Dùng để báo giá? |
|---|---|---|
| `INGESTING` | Đang ghi, hoặc lần nạp bị đứt giữa chừng. Nạp lại hay bấm đọc lại sẽ làm lại từ file gốc | Không |
| `AI_UNAVAILABLE` | PDF hoặc ảnh mà không gọi được AI | Không |
| `PENDING_REVIEW` | Đang chờ người kiểm, còn sửa được | Chỉ khi người dùng chủ động chọn, báo giá mang mã `NHAP-` |
| `APPROVED` / `SCHEDULED` | Đã chốt, khoá sửa, chưa dùng | Không |
| `ACTIVE` | Đang áp dụng | Có |
| `SUPERSEDED` | Bị bản mới thay | Không |
| `REJECTED` | Bị huỷ | Không |

Bảng đã khoá muốn sửa thì "Tạo bản chỉnh sửa" (clone sang batch mới), không sửa trực tiếp.

## 4. Chuyện gì xảy ra khi tải một file Excel

Giao diện gọi `POST /api/v1/intake/uploads`: file vào hàng đợi (`intake/upload-queue.service.ts`) rồi đọc **lần lượt từng file**, vì SQLite chỉ cho một người ghi.

- File chờ đọc nằm trong `storage/raw/_queue/`, nên máy chủ khởi động lại sẽ đọc tiếp.
- Lỗi máy thử thêm một lần; lỗi do file (sai định dạng, không nhận ra nhà cung cấp) báo ngay.
- Danh sách tiến độ nằm trong bộ nhớ, khởi động lại thì mất các dòng đã xong.

Việc đọc nằm ở `IntakeService.processUpload` (`backend/src/modules/intake/intake.service.ts`). Hai lượt nạp cùng một nội dung cùng lúc dùng chung một lượt đọc.

1. **Nhận diện nhà cung cấp** theo tham số, tên file, rồi nội dung. Không nhận ra thì từ chối, không gộp vào mã chung.
2. **Chống nạp trùng** bằng SHA-256. File gốc lưu ở `storage/raw/` và không bao giờ sửa.
3. **Code đọc file** (`parser/strategies/excel-parser.strategy.ts` và thư mục `excel/`): giá cước, phụ phí, bảng quốc gia → vùng, ghi nhận ô số chưa đọc được. **Mọi con số giá đều do code đọc.**
4. **AI rà thêm** (nếu có khoá): hiểu cấu trúc sheet và ghi chú. Kết quả AI về PPXD/VAT chỉ được nhận khi câu trích dẫn thật sự có trong file (`verify-ai-quote.ts`). Phụ phí chỉ AI thấy được để ở `HOLD`, hiện là gợi ý, không cộng vào giá.
5. **Kiểm tra** (`parser/validators/rate-table.validator.ts`).
6. **Áp skill đại lý** đang `ACTIVE`: chỉ áp khi nội dung trong file trùng nguyên văn với cái đã duyệt.
7. **Ghi DB** trong một giao dịch (`writeParsed`, dùng chung cho nạp mới và đọc lại): batch, items, surcharge rules, country zones. Batch ở `INGESTING` cho tới khi bước 8 xong.
8. **Lập câu hỏi** (`skill/lib/clarification-sync.ts`). Danh sách việc bắt buộc do code lập, nên chạy lại cho kết quả giống nhau dù AI trả lời khác.

Những cách trình bày bộ đọc hiểu được, ngoài bảng cân–vùng thông thường:

- Dòng "từ N kg trở lên, giá trên kg" → đơn giá mỗi kg.
- Bảng "0,5kg đầu / mỗi 0,5kg tiếp theo" → đơn vị `PER_STEP` (`excel/step-table.ts`).
- Công thức quy đổi viết ra, ví dụ "D×R×C/4000" → hệ số chia.
- Khối "phụ thu chi HQ / an ninh" → phụ thu mặt hàng (`excel/commodity-block.ts`).

CSV đọc bằng code. **PDF và ảnh thì khác: AI đọc cả con số**, nên người duyệt phải soi kỹ hơn.

## 5. Điều kiện để duyệt

Trong `CandidateService.approveBatch`. Từ chối nếu còn bất kỳ điều nào:

- dòng giá lỗi (`ERROR`), hoặc batch không có dòng nào;
- mã vùng xa, phụ phí bắt buộc, hoặc quy tắc bắt buộc chưa tự tính được mà chưa "Duyệt" hoặc "HOLD" (xem khoản "duyệt khi cần" bên dưới);
- câu hỏi `BLOCKER` chưa trả lời;
- dòng chưa rõ PPXD hoặc VAT (trừ sheet đã được chọn "giữ lại" PPXD);
- cảnh báo bắt buộc xác nhận chưa được bấm "Đúng rồi", gồm cả **giá thay đổi so với bản trước**.

Mỗi sheet còn ô số hoặc câu có tiền chưa đọc sinh một câu hỏi `BLOCKER`. Người duyệt chọn được "không phải giá cần lấy" hoặc "có cần dùng": trường hợp sau lưu một khoản `HOLD` số tiền 0 để báo giá nhắc, không tự tính. Câu hỏi VAT/PPXD có thể trả lời gộp một câu cho nhiều sheet; hệ thống tách ra và cho xem trước (`skill/lib/tax-sentence.ts`). Câu từng trả lời cho cùng nhà cung cấp và sheet chỉ được gợi ý, không tự áp.

**Khoản "duyệt khi cần"** (`domain/rule-review.ts`): phụ thu mặt hàng, phụ phí nhập khẩu, điều khoản, miễn trừ, giới hạn và quy tắc chưa tự tính không thuộc cước bắt buộc. Chúng không chặn duyệt bảng, nhưng chưa ai duyệt thì tiền của chúng không được dùng: loại hàng vẫn hiện trong danh sách với nhãn "(chưa duyệt)" và chọn vào sẽ khóa báo giá. Có thể duyệt lần đầu cả khi bảng đã "Áp dụng"; đổi quyết định đã chốt thì phải tạo bản chỉnh sửa.

**Vùng xa đang giữ lại:** ZIP thuộc nhóm `HOLD` thì khóa báo giá, không kết luận là nội thành.

**Đại lý chưa gửi danh sách vùng xa:** vẫn ra giá kèm cảnh báo "chưa kiểm được vùng xa, giá có thể tăng" để nội bộ tham khảo, nhưng không in và không copy gửi khách được.

Duyệt chưa phải là dùng. Phải bấm "Áp dụng" (`activateBatch`); có ba cách (`candidate/replace-scope.ts`):

- `REPLACE_SAME` (mặc định): chỉ thay bảng cùng dịch vụ của đại lý, nhận biết bằng **trùng tên sheet giá**. File khác dịch vụ vẫn áp dụng. Nếu bản mới đổi hết tên sheet thì hệ thống coi là khác dịch vụ; màn hình liệt kê file ngừng dùng và file còn giữ để người duyệt kiểm.
- `REPLACE_ALL`: thay mọi bảng đang dùng của đại lý.
- `KEEP_OLD`: giữ tất cả.

## 6. Tính báo giá

`QuoteService.simulateQuote` chọn dữ liệu, `DomainPricingEngine` (`backend/src/domain/pricing-engine.service.ts`) tính.

1. Chỉ lấy batch `ACTIVE` còn hiệu lực ở ngày gửi.
   - Có ZIP đích thì vùng không phục vụ ZIP đó bị khóa, cả khi so sánh lẫn tính chi tiết (`domain/destination.ts`). Nhiều vùng cùng khớp thì đầu số dài nhất thắng.
2. Cân tính cước = max(cân thật, cân thể tích theo hệ số chia của dòng giá). Kích thước nhập cho **mỗi kiện**, nhân với số kiện.
   - Vượt giới hạn cân do code đọc từ file thì khoá giá; giới hạn do AI ghi chú, giới hạn cm, hoặc có phụ thu quá mức thì chỉ cảnh báo (`domain/file-limits.ts`).
3. Ba mức giá:
   - **Mức 1:** cước gốc trong file.
   - **Mức 2:** cộng PPXD.
   - **Mức 3:** cộng phụ phí và VAT, ra giá vốn đầy đủ. Markup (nếu có) cộng sau để ra giá bán.
4. Thiếu thứ bắt buộc (PPXD, tỷ giá, vùng, mã bưu chính không hợp lệ, dữ liệu chưa đọc...) thì trả **"không báo giá được" kèm lý do**, không trả số.
5. Mỗi lần tính lưu một `QuoteSnapshot` không sửa được.

**Gửi cho khách** (`frontend/src/lib/export-gate.ts`): phiếu nháp hoặc đang khoá thì không in được; thiếu nước nhận, mã bưu chính hoặc kích thước thì ghi "giá tạm tính". Đây là chặn ở giao diện, máy chủ chưa chặn.

**So sánh giá** hiện hai bảng top 4 đường bay và đường biển (`lib/top-options.ts`): mỗi dịch vụ một dòng, gom các vùng giá lại. Việc gom dựa trên chữ trong file nên đôi khi một dịch vụ vẫn tách hai dòng. Ô hỏi bằng câu tự nhiên chưa dùng cách gom này.

## 7. Quy tắc không được phá

1. `UNKNOWN` khác `0`. Không biết PPXD/VAT/tiền tệ thì không coi là không thu.
2. Số giá lấy từ code đọc file, không lấy từ câu trả lời của AI.
3. File gốc và quote snapshot không sửa.
4. Chỉ `ACTIVE` mới vào báo giá thật.
5. Chữ đưa cho khách không được lộ tên đại lý, giá vốn, biên lãi (`frontend/src/lib/public-quote.ts`, `backend/src/modules/quote/customer-view.ts`).
6. Không thêm `any`, `@ts-ignore`, `eslint-disable`, `it.skip`.
7. Đổi cách đọc file thì chạy `npm test` và đối chiếu giá với file mẫu.

## 8. Sửa ở đâu

| Việc | Chỗ |
|---|---|
| Nhà cung cấp mới đọc sai giá | `backend/src/modules/parser/strategies/excel/rate-tables.ts` |
| Đọc sót hoặc sai phụ phí | `excel/fee-sheets.ts`, `excel/footnote-surcharges.ts`, `parser/money-text.ts` |
| Bảng quốc gia → vùng | `excel/country-zones.ts` |
| Thêm câu hỏi cho người kiểm | `skill/lib/clarification-sync.ts` |
| Xử lý câu trả lời | `skill/lib/clarification-answer.ts` |
| Skill đại lý | `skill/lib/skill-generate.ts`, `skill-apply.ts`, `rule-memory.ts`, `answer-memory.ts` |
| Hàng đợi nạp file | `intake/upload-queue.service.ts`, `components/features/UploadJobList.tsx` |
| Sao lưu, khôi phục | `infrastructure/backup/db-backup.ts`, `scripts/restore-backup.js` |
| Công thức tính giá | `backend/src/domain/pricing-engine.service.ts` |
| Gọi AI, cache, chọn model | `backend/src/infrastructure/ai-gateway/` |
| Màn duyệt | `frontend/src/components/features/IntakeGateTab.tsx` và `intake-gate/` (state ở `useIntakeGate.tsx`) |
| Gọi API từ giao diện | `frontend/src/hooks/usePricingQueries.ts` |
| Cấu trúc DB | `backend/prisma/schema.prisma` |

Thêm một nhà cung cấp mới: thử tải file lên trước. Hiện tên và nhận diện nhà cung cấp quen nằm ngay trong `intake.service.ts`.

## 9. Hạn chế đã biết

- Chưa có đăng nhập, phân quyền. Tên người duyệt là tự khai.
- Bộ đọc Excel được chỉnh theo 6 file của 4 nhà cung cấp. File bố cục lạ có thể đọc sót hoặc hiểu sai. Đề xuất khắc phục: [THIET_KE_CAU_HINH_NCC.md](THIET_KE_CAU_HINH_NCC.md) (chờ duyệt).
- Nạp liền 6 file mẫu (không AI) mất khoảng 33 giây nhưng bộ nhớ lên tới khoảng 1,5 GB.
- Đọc file chạy chung tiến trình với API.
- Bảng vùng sâu vùng xa dạng dải mã bưu chính của một nhà cung cấp chưa tính được (cần thêm bảng dữ liệu).
- Nhiều file không ghi PPXD hoặc VAT nên phải hỏi nhà cung cấp mới báo giá được.
- `clarification-sync.ts` còn một hàm khoảng 1.000 dòng; `quote.service.ts`, `ai-gateway.service.ts`, `intake.service.ts` còn lớn.
- Test giao diện mới phủ khoá an toàn và chữ gửi khách.
- DB là SQLite một máy. `schema.prisma` **ghi cứng đường dẫn database thật**: test cần `db push` phải dùng bản schema tạm (xem `test/integration/db-backup.test.js`), đặt `DATABASE_URL` không có tác dụng.

## 10. Vận hành

- **Sao lưu:** lúc khởi động và mỗi 6 giờ khi dữ liệu đổi, vào `data/backups/`, giữ 10 bản.
- **Khôi phục:** tắt máy chủ, trong `backend` chạy `npm run db:restore -- <tên file>`. Không kèm tên thì liệt kê các bản.
- **Báo giá mẫu:** `npm run samples:make` tạo `data/bao-gia-mau/mau.csv`; người phụ trách đánh dấu ca đúng; `npm run samples:check` tính lại và báo ca lệch (chạy trên bản sao DB). Mới kiểm cân tính cước và cước gốc.

## 11. Việc tiếp theo

- Chờ file của nhà cung cấp mới để thử: nạp **trước khi sửa code**, rồi ghi lại đọc được gì, sót gì.
- Duyệt bản thiết kế cấu hình đọc theo nhà cung cấp.
- Duyệt ít nhất 2 bảng giá thật để chạy thử top 4; đánh dấu bộ báo giá mẫu.
