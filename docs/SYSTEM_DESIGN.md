# Thiết kế hệ thống

Sơ đồ viết bằng Mermaid, GitHub hiển thị trực tiếp. Giải thích nghiệp vụ ở [SYSTEM_OVERVIEW.md](SYSTEM_OVERVIEW.md).

## 1. Kiến trúc

```mermaid
flowchart LR
  user([Người nhập giá / Người bán])

  subgraph FE["Frontend — Next.js 14 :3000"]
    ui["Màn duyệt, báo giá, skill, danh mục"]
    q["TanStack Query"]
    ui --> q
  end

  subgraph BE["Backend — NestJS :3001"]
    intake["intake: nhận file"]
    parser["parser: đọc và kiểm"]
    skill["skill: câu hỏi, ghi nhớ"]
    guide["guidance: tài liệu hướng dẫn"]
    cand["candidate: sửa, duyệt, áp dụng"]
    quote["quote: báo giá"]
    cat["catalog, rates: tra cứu"]
    engine["domain: công thức tính giá"]
    ai["ai-gateway"]
  end

  db[("SQLite<br/>data/k33_pricing.db")]
  raw[("File gốc<br/>storage/raw")]
  cache[("Cache AI<br/>data/ai-cache")]
  llm["Gemini / OpenAI / Anthropic / Groq"]

  user --> ui
  q -- "/api/v1 (Next proxy)" --> BE
  intake --> parser
  intake --> skill
  intake --> guide
  parser --> ai
  skill --> ai
  quote --> engine
  ai --> cache
  ai --> llm
  intake --> raw
  BE --> db
```

Chỉ `ai-gateway` được gọi ra ngoài. Nội dung file chỉ gửi đi khi có dùng AI.

## 2. Trình tự nạp file Excel

```mermaid
sequenceDiagram
  actor U as Người nhập giá
  participant FE as Frontend
  participant Q as UploadQueue
  participant I as IntakeService
  participant P as ParserDispatcher
  participant AI as AI gateway
  participant S as SkillService
  participant DB

  U->>FE: Chọn file, nhà cung cấp, model
  FE->>Q: POST /api/v1/intake/uploads
  Q-->>FE: Mã việc (FE hỏi tiến độ qua GET uploads)
  Q->>I: processUpload, mỗi lúc một file
  I->>I: Nhận diện nhà cung cấp, tính SHA-256
  alt File đã nạp
    I-->>Q: Trả batch cũ (isDuplicate)
  else File mới
    I->>I: Lưu file gốc
    I->>P: parseFileWithMetadata
    P->>P: Code đọc giá, phụ phí, vùng
    P->>AI: Rà cấu trúc và ghi chú (nếu có khoá)
    AI-->>P: Gợi ý theo sheet
    P->>P: Chỉ nhận câu trích có thật trong file, rồi kiểm tra
    P-->>I: items, surcharges, findings
    I->>S: Áp skill đại lý đang ACTIVE
    I->>DB: Một giao dịch: batch INGESTING, giá, phụ phí, vùng
    I->>S: Lập câu hỏi
    I->>DB: Chuyển PENDING_REVIEW
    I->>S: Phát lại câu đã trả lời
    I-->>Q: batchId
  end
```

## 3. Vòng đời batch

```mermaid
stateDiagram-v2
  [*] --> INGESTING: bắt đầu ghi
  INGESTING --> PENDING_REVIEW: đã có câu hỏi
  INGESTING --> AI_UNAVAILABLE: PDF/ảnh không có AI
  INGESTING --> INGESTING: bị đứt, đọc lại
  AI_UNAVAILABLE --> PENDING_REVIEW: đọc lại
  AI_UNAVAILABLE --> REJECTED
  PENDING_REVIEW --> APPROVED: approve (qua mọi điều kiện)
  PENDING_REVIEW --> REJECTED
  APPROVED --> ACTIVE: activate
  APPROVED --> SCHEDULED: ngày hiệu lực ở tương lai
  SCHEDULED --> ACTIVE
  ACTIVE --> SUPERSEDED: bản mới thay thế
```

## 4. Tính báo giá

```mermaid
flowchart TD
  req["Yêu cầu: dịch vụ, nơi đến, cân, kích thước, số kiện, mặt hàng, ngày"] --> sel{"Có batch ACTIVE<br/>còn hiệu lực?"}
  sel -- không --> nf["Báo không có bảng đang áp dụng"]
  sel -- có --> w["Cân tính cước"]
  w --> l1["Mức 1: cước gốc theo vùng và mức cân"]
  l1 --> l2["Mức 2: + PPXD"]
  l2 --> l3["Mức 3: + phụ phí, vùng xa, VAT, quy đổi tiền"]
  l3 --> chk{"Thiếu dữ liệu<br/>bắt buộc?"}
  chk -- có --> lock["Không báo giá, nêu lý do"]
  chk -- không --> sell["+ markup = giá bán"]
  lock --> snap[("QuoteSnapshot")]
  sell --> snap
```

## 5. Dữ liệu

```mermaid
erDiagram
  SourceReceipt ||--o{ RawArtifact : "file gốc"
  SourceReceipt ||--o{ CandidateBatch : "các phiên bản"
  SourceReceipt ||--o{ SurchargeRule : "phụ phí"
  SourceReceipt ||--o{ CountryZoneMapping : "quốc gia sang vùng"
  CandidateBatch ||--o{ CandidateItem : "dòng giá"
  CandidateItem ||--o{ CandidateEditLog : "lịch sử sửa"
  CandidateBatch ||--o{ ClarificationQuestion : "câu hỏi"
  CandidateBatch ||--o{ FindingReview : "cảnh báo đã xác nhận"
```

Đứng riêng: `PartnerSkill` (theo nhà cung cấp), `GuidanceDocument`, `FxRateConfig`, `QuoteSnapshot`. Quan hệ của `ClarificationQuestion` và `FindingReview` với batch chỉ theo `batchId`, không khai báo khoá ngoại.

## 6. API chính

Danh sách đầy đủ ở `http://127.0.0.1:3001/api/docs` (chỉ khi chạy ở máy).

| Nhóm | Đường dẫn |
|---|---|
| Nạp và xem | `/api/v1/intake/uploads` (nạp nền, tiến độ), `/intake/upload` (nạp chờ kết quả), `/intake/batches/...` |
| Sửa, duyệt | `/intake/items/:id`, `/intake/batches/:id/approve`, `activate`, `reject`, `clone-revision` |
| Câu hỏi, skill | `/intake/batches/:id/clarifications`, `/api/v1/skills` |
| Báo giá | `/api/v1/quotes/simulate`, `smart-query`, `compare`, `snapshots`. `compare` và `snapshots` trả `export_block_reason`; bị chặn thì không kèm nội dung gửi khách |
| Tra cứu | `/api/v1/rates`, `/api/v1/catalog/...` |
| Cấu hình AI | `/api/v1/system/ai-config` |

## 7. Quyết định đáng nhớ

| Quyết định | Lý do |
|---|---|
| Máy chủ quyết định giá nào được gửi khách | Giao diện chỉ hiển thị, không tự dựng nội dung gửi cho giá bị chặn |
| Code đọc số, AI chỉ gợi ý | Giá phải lặp lại được và truy được về ô nguồn |
| Danh sách việc bắt buộc do code lập | AI mỗi lần trả lời một khác |
| Cache câu trả lời AI theo nội dung | Chạy lại không tốn tiền, kết quả giống |
| Skill chỉ áp khi nguyên văn trùng | File đổi một chữ cũng phải được hỏi lại |
| Duyệt và áp dụng tách hai bước | Chốt dữ liệu không đồng nghĩa đem bán |
| Một đường ghi, trong một giao dịch | Bảng ghi dở có thể thiếu phụ phí và làm báo giá thấp |
| Đọc file tuần tự qua hàng đợi | SQLite chỉ cho một người ghi |
