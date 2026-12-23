# RUNBOOK — chạy vòng kiểm đêm 23/12/2026

Worktree riêng: `D:\work\freelance\k33\mvp-v1-overnight`, nhánh `overnight/2026-12-23` (tạo từ fix/small-bugs; commit đầu `be240f7` chép nguyên phần chưa commit của fix/small-bugs, thư mục cũ không đụng).

Chuẩn bị (đã làm):
- `backend/node_modules` là junction tới `mvp-v1/backend/node_modules` (cùng lockfile).
- `frontend/node_modules`: `npm ci` (Turbopack không nhận junction).
- `tn/` là junction tới `mvp-v1/tn` (file mẫu thật, chỉ test đọc; không commit).

Build:
```bash
cd backend && npx nest build
cd frontend && BACKEND_URL=http://127.0.0.1:3014 npx next build   # sau đó: git checkout frontend/next-env.d.ts frontend/tsconfig.json
```

Chạy (dữ liệu riêng `data/overnight` trong worktree, không đụng DB thật):
```bash
cd backend && PORT=3014 K33_ENV_FILE=D:/work/freelance/k33/mvp-v1/backend/.env node scripts/demo.js --dir=overnight --ai
cd frontend && npx next start -H 127.0.0.1 -p 3015
```
`K33_ENV_FILE` cho app tự đọc khoá AI ở chỗ cũ; không mở/chép `.env`. Tài khoản thử: admin/ops/sale, mật khẩu trong `data/overnight/demo-logins.txt` (chỉ máy này).

Kiểm tra của dự án:
```bash
cd backend && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npm test
cd frontend && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && npx vitest run
```
Frontend không có script lint.

Đo tải nhiều bảng (bản sao DB, không mạng): `node <scratchpad>/scale.js 40`.
