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

## Đêm 24/12/2026 (nhánh overnight/2026-12-24, tạo từ main 66f93cf)
- Môi trường: chỉ máy này. BE 127.0.0.1:3014, DB `data/n1224/demo.db` (SQLite trong worktree, không phải DB thật `data/k33_pricing.db`); file nạp lưu ở `data/n1224/raw`. FE 127.0.0.1:3015.
- Build: `cd backend && npx nest build`; `cd frontend && BACKEND_URL=http://127.0.0.1:3014 NEXT_DIST_DIR=.next-n24 npx next build` rồi `git checkout frontend/next-env.d.ts frontend/tsconfig.json`.
- Chạy không AI: `cd backend && PORT=3014 node scripts/demo.js --dir=n1224`.
- Chạy có AI (chỉ khi nạp 2 file AI): `cd backend && PORT=3014 K33_ENV_FILE=D:/work/freelance/k33/mvp-v1/backend/.env node scripts/demo.js --dir=n1224 --ai`.
- FE: `cd frontend && NEXT_DIST_DIR=.next-n24 BACKEND_URL=http://127.0.0.1:3014 npx next start -H 127.0.0.1 -p 3015`.
- Snapshot trước khi nạp: `data/n1224-snap/` (demo.db tạo bằng `VACUUM INTO`, kiểm `integrity_check = ok`, kèm raw/).
- Khôi phục: dừng BE → `rm -rf data/n1224 && cp -r data/n1224-snap data/n1224` → chạy lại BE.
- Nạp + đối chiếu: script trong scratchpad của phiên (`n24/up.js`, `n24/verify.js`; bảng tên thật `n24/manifest-private.csv` để ngoài repo). Nạp qua `POST /api/v1/intake/uploads` (đúng đường giao diện dùng, qua proxy FE), đối chiếu đọc DB ở chế độ chỉ đọc và đọc thẳng XML file gốc.
- Dự án không có Playwright/UAT ghim sẵn → đi giao diện bằng Chrome DevTools MCP đã có; không cài trình duyệt.

## Đêm 24→25/12/2026 (nhánh overnight/2026-12-25, tạo từ main d48927e)
- Môi trường: chỉ máy này. BE 127.0.0.1:3014, DB `data/n1225/demo.db` (worktree, không phải DB thật); FE 127.0.0.1:3015 bản build `.next-n25`.
- Build: `cd backend && node node_modules/@nestjs/cli/bin/nest.js build`; `cd frontend && BACKEND_URL=http://127.0.0.1:3014 NEXT_DIST_DIR=.next-n25 npx next build` rồi `git checkout next-env.d.ts tsconfig.json` (trong frontend/).
- Chạy không AI: `cd backend && PORT=3014 node scripts/demo.js --dir=n1225` (sẵn sàng khi log có "RUNNING on"). Có AI (chỉ 2 file AI#1/AI#2): thêm `K33_ENV_FILE=D:/work/freelance/k33/mvp-v1/backend/.env … --ai`.
- FE: `cd frontend && NEXT_DIST_DIR=.next-n25 BACKEND_URL=http://127.0.0.1:3014 npx next start -H 127.0.0.1 -p 3015`.
- Snapshot rỗng: `data/n1225-snap/`. Khôi phục (đã làm mỗi vòng nạp, vòng 11–34): dừng BE → `rm -rf data/n1225 && cp -r data/n1225-snap data/n1225` → chạy lại BE → đăng nhập lại trên trình duyệt (phiên cũ mất).
- Kiểm của dự án: BE `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` + `npm test` (**đêm nay luôn dừng BE trước khi chạy**); FE `npx tsc --noEmit -p tsconfig.json` + `npx vitest run`.
- Test lẻ: upload-safety / http-hardening / priority-fixes chạy từ src (`node --require ./test/support/isolate-env.js --test --test-name-pattern=<tên> test/integration/<file>`); cpu-worker / reader-layouts dùng dist → `nest build` trước.
- Script của phiên (scratchpad `n24/`, ngoài repo): `up.js excel` và `up.js F03,F04,F15,F16,F17,F18` (nạp lần lượt), `up-par.js` (nạp đồng thời), `verify.js` (**phải đặt `DATA=<đường dẫn data/n1225>`**), `idem.js <alias>` (idempotency), `q.js "<sql>"` (đọc DB chỉ đọc), `upfile.js <file> <tên> [NCC]` (nạp 1 file giả), `blockpost.js` (đo so sánh giá + độ chặn luồng chính).
- Script thêm (scratchpad `n25/`, ngoài repo): `iter.sh <log> <tag> <vòng trước> <alias idem>` (chờ BE → nạp 18 Excel + F22 + 6 ảnh → verify → so vòng trước → idempotency); `n24/idem2.js` với `FNAME=dup.jpg` cho ảnh (`idem.js` đặt tên dup.xlsx, chỉ dùng cho Excel); `n24/f22-noai.js` (so F22 có AI với bộ đọc Excel không AI, từng ô); `n25/r46.js` (vùng của giá so với tiêu đề cột gốc, chỉ in số đếm). File TEST tổng hợp: `n25/mkbig.js`, `mkthou.js`, các CSV TEST.
- Vòng AI (17, 22, 32, 34): khôi phục → nạp không AI → dừng BE → bật lại với `--ai` → nạp mới F22 rồi F03 (mỗi file 1 lần gọi) → dừng BE → bật lại không AI rồi mới kiểm/idempotency.

## Đêm 25→26/12/2026 (nhánh overnight/2026-12-26, tạo từ main 5a4bad0)
- **Không gộp main**: push main là VPS tự deploy. Chỉ push nhánh overnight/2026-12-26 (không force).
- Môi trường: chỉ máy này. BE 127.0.0.1:3014, DB `data/n1227/demo.db` (worktree, không phải DB thật); FE 127.0.0.1:3015 bản build `.next-n27`.
- Build: `cd backend && node node_modules/@nestjs/cli/bin/nest.js build`; `cd frontend && BACKEND_URL=http://127.0.0.1:3014 NEXT_DIST_DIR=.next-n27 npx next build` rồi `git checkout next-env.d.ts tsconfig.json`.
- Chạy không AI: `cd backend && PORT=3014 node scripts/demo.js --dir=n1227`. Có AI (chỉ AI#1/AI#2): thêm `K33_ENV_FILE=D:/work/freelance/k33/mvp-v1/backend/.env … --ai`.
- FE: `cd frontend && NEXT_DIST_DIR=.next-n27 BACKEND_URL=http://127.0.0.1:3014 npx next start -H 127.0.0.1 -p 3015`.
- Snapshot rỗng: `data/n1227-snap/` (chép từ n1226-snap, 3 tài khoản). Khôi phục: dừng BE → `rm -rf data/n1227 && cp -r data/n1227-snap data/n1227` → chạy lại BE.
- Vòng nạp: `bash <scratchpad>/n27/iter27.sh <log BE> <tag> <tag vòng trước> <alias idem>` (giống iter26.sh, đổi DATA sang n1227). Mốc so sánh đầu đêm: `verify-n25-n26a.jsonl` (25/12 17:05).
- Đo màn "Bảng giá đang dùng" (D12): bản sao DB 25 file ở `<scratchpad>/d12/demo.db`, mọi bảng coi là đang dùng (chỉ trên bản sao); `node --expose-gc <scratchpad>/d12-measure.js <db> no page`, so cách lọc cũ/mới: `node <scratchpad>/d12-parity.js <db>`.

## Đêm 26→27/12/2026 (nhánh overnight/2026-12-27, tạo từ main 6a69de2)
**Cơ chế deploy production (đọc từ .github/workflows, docker-compose.yml, deploy/docker/k33.sh):**
- Push thường lên `main` → chạy `CI` (ci.yml: kiểu, test, build BE+FE) và `Docker` (docker.yml: build image). Khi Docker xong và xanh, `Deploy` (deploy.yml, `workflow_run`) chờ CI của đúng commit đó xanh (tối đa 30 phút), rồi SSH vào VPS chạy `deploy <sha>`. Không có bước duyệt tay (môi trường `production` chỉ giữ secret). Nếu main đã có commit mới hơn thì bỏ qua commit cũ.
- Cấu trúc DB: dịch vụ `migrate` trong compose chạy `db-snapshot.js k33_truoc_cap_nhat 2` (sao lưu trước) rồi `prisma db push --skip-generate` (không `--accept-data-loss`: lệnh dừng nếu đổi làm mất dữ liệu). Không có thư mục migration riêng (R59).
- Bản mới không sẵn sàng → k33.sh tự quay về image trước (`rollback_images`). Kiểm ngoài: Deploy gọi `${APP_URL}/api/v1/health/readiness`.
- **Hoàn tác từ phía mình (không SSH):** `git revert --no-edit <cũ>..<mới>` rồi push thường lên main, để CI/CD deploy lại mã cũ (DB không đổi vì đêm nay không đổi schema). Chủ dự án có thể chạy trên VPS: `sudo bash deploy/docker/k33.sh rollback` (quay image trước, không đổi DB).
- Kiểm nhanh production chỉ đọc, không đăng nhập: `curl -s -o /dev/null -w '%{http_code}' https://banggia.k33.com.vn/` và `…/api/v1/health/readiness`, mở trang đăng nhập (GET).

**Môi trường local:** BE 127.0.0.1:3014, FE 127.0.0.1:3015 bản build `.next-r27`.
- Dữ liệu thật (theo yêu cầu "chạy dữ liệu thật"): DB `data/r1227/demo.db`, chép từ `data/n1227-snap` (rỗng, 3 tài khoản). File thật trong `tn/` (junction, không commit). Báo cáo chỉ ghi số đếm/mã băm.
- Dữ liệu mẫu cho ảnh tài liệu: `data/guide-mau` (tài khoản TEST, đại lý mẫu Alpha/Beta), snapshot `data/guide-mau-snap`.
- Build: `cd backend && node node_modules/@nestjs/cli/bin/nest.js build`; `cd frontend && BACKEND_URL=http://127.0.0.1:3014 NEXT_DIST_DIR=.next-r27 npx next build` rồi `git checkout next-env.d.ts tsconfig.json`.
- Chạy: `cd backend && PORT=3014 node scripts/demo.js --dir=r1227` (hoặc `--dir=guide-mau` với `K33_DEMO_PASSWORD=<mật khẩu TEST>`); `cd frontend && NEXT_DIST_DIR=.next-r27 BACKEND_URL=http://127.0.0.1:3014 npx next start -H 127.0.0.1 -p 3015`.
- Khôi phục: dừng BE → `rm -rf data/r1227 && cp -r data/n1227-snap data/r1227`.
- Vòng nạp thật: `bash <scratchpad>/r27/iter.sh <log BE> <tag> <tag trước> <alias idem>`; mốc so sánh: `verify-n25-n27o.jsonl` (vòng cuối đêm trước).
