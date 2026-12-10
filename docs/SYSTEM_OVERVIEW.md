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
Tải file → PENDING_REVIEW → (trả lời câu hỏi, duyệt phụ phí) → APPROVED → (áp dụng) → ACTIVE
```

| Trạng thái | Ý nghĩa | Dùng để báo giá? |
|---|---|---|
| `AI_UNAVAILABLE` | PDF hoặc ảnh mà không gọi được AI | Không |
| `PENDING_REVIEW` | Đang chờ người kiểm, còn sửa được | Chỉ khi người dùng chủ động chọn, báo giá mang mã `NHAP-` |
| `APPROVED` / `SCHEDULED` | Đã chốt, khoá sửa, chưa dùng | Không |
| `ACTIVE` | Đang áp dụng | Có |
| `SUPERSEDED` | Bị bản mới thay | Không |
| `REJECTED` | Bị huỷ | Không |

Bảng đã khoá muốn sửa thì "Tạo bản chỉnh sửa" (clone sang batch mới), không sửa trực tiếp.

## 4. Chuyện gì xảy ra khi tải một file Excel

Điểm vào: `IntakeService.processUpload` (`backend/src/modules/intake/intake.service.ts`).

1. **Nhận diện nhà cung cấp** theo tham số, tên file, rồi nội dung. Không nhận ra thì từ chối, không gộp vào mã chung.
2. **Chống nạp trùng** bằng SHA-256. File gốc lưu ở `storage/raw/` và không bao giờ sửa.
3. **Code đọc file** (`parser/strategies/excel-parser.strategy.ts` và thư mục `excel/`): giá cước, phụ phí, bảng quốc gia → vùng, ghi nhận ô số chưa đọc được. **Mọi con số giá đều do code đọc.**
4. **AI rà thêm** (nếu có khoá): hiểu cấu trúc sheet và ghi chú. Kết quả AI về PPXD/VAT chỉ được nhận khi câu trích dẫn thật sự có trong file (`verify-ai-quote.ts`). Phụ phí chỉ AI thấy được để ở `HOLD`, hiện là gợi ý, không cộng vào giá.
5. **Kiểm tra** (`parser/validators/rate-table.validator.ts`).
6. **Áp skill đại lý** đang `ACTIVE`: chỉ áp khi nội dung trong file trùng nguyên văn với cái đã duyệt.
7. **Ghi DB**: batch, items, surcharge rules, country zones.
8. **Lập câu hỏi** (`skill/lib/clarification-sync.ts`). Danh sách việc bắt buộc do code lập, nên chạy lại cho kết quả giống nhau dù AI trả lời khác.

CSV đọc bằng code. **PDF và ảnh thì khác: AI đọc cả con số**, nên người duyệt phải soi kỹ hơn.

## 5. Điều kiện để duyệt

Trong `CandidateService.approveBatch`. Từ chối nếu còn bất kỳ điều nào:

- dòng giá lỗi (`ERROR`), hoặc batch không có dòng nào;
- mã vùng xa hoặc phụ phí chưa được "Duyệt" hoặc "HOLD";
- câu hỏi `BLOCKER` chưa trả lời;
- dòng chưa rõ PPXD hoặc VAT (trừ sheet đã được chọn "giữ lại" PPXD);
- cảnh báo bắt buộc xác nhận chưa được bấm "Đúng rồi", gồm cả **giá thay đổi so với bản trước**.

Duyệt chưa phải là dùng. Phải bấm "Áp dụng" (`activateBatch`); chế độ `REPLACE_ALL` sẽ thay bảng đang dùng của cùng nhà cung cấp.

## 6. Tính báo giá

`QuoteService.simulateQuote` chọn dữ liệu, `DomainPricingEngine` (`backend/src/domain/pricing-engine.service.ts`) tính.

1. Chỉ lấy batch `ACTIVE` còn hiệu lực ở ngày gửi.
2. Cân tính cước = max(cân thật, cân thể tích theo hệ số chia của dòng giá).
3. Ba mức giá:
   - **Mức 1:** cước gốc trong file.
   - **Mức 2:** cộng PPXD.
   - **Mức 3:** cộng phụ phí và VAT, ra giá vốn đầy đủ. Markup (nếu có) cộng sau để ra giá bán.
4. Thiếu thứ bắt buộc (PPXD, tỷ giá, vùng, mã bưu chính không hợp lệ, dữ liệu chưa đọc...) thì trả **"không báo giá được" kèm lý do**, không trả số.
5. Mỗi lần tính lưu một `QuoteSnapshot` không sửa được.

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
| Công thức tính giá | `backend/src/domain/pricing-engine.service.ts` |
| Gọi AI, cache, chọn model | `backend/src/infrastructure/ai-gateway/` |
| Màn duyệt | `frontend/src/components/features/IntakeGateTab.tsx` và `intake-gate/` (state ở `useIntakeGate.tsx`) |
| Gọi API từ giao diện | `frontend/src/hooks/usePricingQueries.ts` |
| Cấu trúc DB | `backend/prisma/schema.prisma` |

Thêm một nhà cung cấp mới: thử tải file lên trước. Hiện tên và nhận diện nhà cung cấp quen nằm ngay trong `intake.service.ts`.

## 9. Hạn chế đã biết

- Chưa có đăng nhập, phân quyền. Tên người duyệt là tự khai.
- Bộ đọc Excel được chỉnh theo 4 file mẫu. File bố cục lạ có thể đọc sót.
- Bảng vùng sâu vùng xa dạng dải mã bưu chính của một nhà cung cấp chưa tính được (cần thêm bảng dữ liệu).
- Nhiều file không ghi PPXD hoặc VAT nên phải hỏi nhà cung cấp mới báo giá được.
- `clarification-sync.ts` còn một hàm khoảng 1.000 dòng; `quote.service.ts`, `ai-gateway.service.ts`, `intake.service.ts` còn lớn.
- Test giao diện mới phủ khoá an toàn và chữ gửi khách.
- DB là SQLite một máy. Backend tự sao lưu lúc khởi động vào `data/backups/` (10 bản).
