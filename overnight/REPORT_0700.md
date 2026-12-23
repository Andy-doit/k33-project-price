# Báo cáo chạy đêm 23/12/2026 (đến 07:00)

Nhánh `overnight/2026-12-23` (worktree `D:\work\freelance\k33\mvp-v1-overnight`), tách từ `main` 4180d6d. **Chưa push, chưa merge, chưa deploy.**

## 1. Tóm tắt

| Mục | Kết quả |
|---|---|
| Số vòng (rà → sửa → upload thử) | 7 vòng xong |
| Lỗi tìm thấy (FINDINGS.md) | 31: sửa 29, không cần sửa 1 (F2), hoãn 1 (F6) |
| Upload thử theo luồng chính | 14 đạt / 0 hỏng (file A qua AI ×7, file B không AI ×7) |
| Thử thêm | 9 file biên (rỗng, zip hỏng, zip bomb, XXE, CSV 100k dòng…), 1 lần tắt server giữa chừng, 1 luồng cổng khách hàng, 1 ảnh khi AI tắt |
| Kiểm tra | BE: typecheck sạch, test 197/12/102/105 + golden đều qua. FE: typecheck sạch, vitest 35 file / 131 test qua, `next build` qua. Lighthouse a11y 100 mọi tab |
| Chi phí AI | Mỗi lần đọc file A khoảng $0,015; không gặp lỗi quota hay rate-limit |

## 2. Commit, cách xem và cách gỡ

- Xem: `git log --oneline main..overnight/2026-12-23` (30 commit). Từng commit: `git show <sha>`.
- `be240f7` là **bản nền**: gom phần việc fix/small-bugs chưa commit của tối 22/12 để chạy đêm. Không phải sửa mới của đêm nay.
- Lỗi đã sửa:
  - F1 `6981e55`: so giá nhanh hơn. **Có thêm index vào schema**, kèm file `prisma/sql/2026-12-23_add_surcharge_rules_lookup_indexes.sql`. Chỉ cộng thêm, gỡ được bằng `DROP INDEX`.
  - F3–F31: các commit còn lại, mỗi commit ghi mã lỗi và rule (fe-ux, fe-a11y, fe-i18n, BE-*). Bảng đầy đủ nằm ở `overnight/FINDINGS.md`.
  - Các mục nặng nhất:
    - F28: file Excel nén hỏng trước báo lỗi 500, nay báo "file hỏng" (400).
    - F18: giá gõ dạng chữ "400.000" trước bị đọc thành 400.
    - F19: ô công thức hỏng trong bảng giá trước bị bỏ qua, nay được báo ra.
    - F14: hai người đóng cùng một yêu cầu báo giá thì chỉ đóng một lần.
    - F17: server vẫn khởi động được khi một bản ghi hàng đợi bị ghi dở.
    - F16: admin đặt lại mật khẩu thì tài khoản được mở khoá.
- Gỡ: gỡ một mục thì dùng `git revert <sha>`. Bỏ cả đêm thì chỉ cần không merge nhánh, vì `main` không bị đụng tới.
- Thư mục `overnight/` (tài liệu, bằng chứng, log) **chưa commit**. Bằng chứng chỉ ghi số liệu TEST, không có giá thật hay tên NCC thật.

## 3. Không làm được / cần bạn quyết

1. **Push:** em không push. Repo đang public và lịch sử cũ còn tên NCC thật. Bạn quyết có push nhánh này không.
2. **Kiểm quyền bằng API thật bị chặn:** em định dùng tài khoản Sales gọi thử duyệt, kích hoạt, tạo user. Công cụ an toàn chặn việc này nên em không thử lại. Thay vào đó em đọc code: mọi route ghi dữ liệu đều có `@Roles`, mặc định chỉ admin. Kết luận này mới dựa trên đọc code.
3. Các việc chạm API, auth hoặc kiến trúc nên em không tự làm (chi tiết ở `NOTES_FOR_OWNER.md`):
   - F6: thỉnh thoảng có lỗi ECONNRESET (nghi do `keepAliveTimeout`), chưa tái hiện được.
   - File CSV lớn mất khoảng 47 giây.
   - `ai-runs.jsonl` nằm ngoài thư mục dữ liệu.
   - Sales xem được key AI đã che (maskedKey).
   - Hàng đợi bỏ trùng theo sha mà không xét NCC.
   - Đổi mật khẩu của chính mình chưa có khoá riêng khi sai nhiều lần.
   - Thu hồi phiên lần hai ghi đè lần trước.
   - Công tắc AI trong app ghi thẳng vào `.env`.
   - Màn so giá / mô phỏng chưa có giới hạn cân nặng tối đa và độ dài vùng.

## 4. Chứng minh còn yếu

- **F6:** chưa tái hiện, chưa sửa.
- **F23** (lỗi a11y): mới kiểm bằng Lighthouse và đọc cây a11y, chưa thử bằng trình đọc màn hình thật.
- **F31** (sau khi AI đọc lại, câu hỏi cũ vẫn hiện): có test và đã kiểm DB đúng. Chưa bấm lại trên UI vì làm vậy tốn thêm một lần gọi AI.
- **Quyền:** chỉ đọc code (xem mục 3.2).
- **Bấm upload hai lần liên tiếp:** chưa tái hiện được. Chỉ có test cho nút duyệt (F7).
- **F19:** ngưỡng "3 ô hỏng" do em chọn, cần bạn xem có hợp nghiệp vụ không.
- **Chế độ tắt AI khi chạy demo** là bản giả. Nó khác "AI tắt" thật một chút, ví dụ vẫn liệt kê model.

## 5. Lệnh chạy lại

```bash
cd D:/work/freelance/k33/mvp-v1-overnight/backend
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npm test
cd ../frontend
npx tsc --noEmit -p tsconfig.json && npx vitest run
rm -rf .next && BACKEND_URL=http://127.0.0.1:3014 npx next build
git checkout next-env.d.ts tsconfig.json

# Chạy app local (không AI). Thêm K33_ENV_FILE=<.env> và --ai để bật AI:
cd ../backend && PORT=3014 node scripts/demo.js --dir=overnight --reset
cd ../frontend && npx next start -H 127.0.0.1 -p 3015
# Mật khẩu: dòng 2 của data/overnight/demo-logins.txt (đổi sau mỗi lần --reset)
```

Muốn upload thử lại thì làm theo `overnight/RUNBOOK.md`: file B là CSV, không qua AI; file A là ảnh, qua AI.
