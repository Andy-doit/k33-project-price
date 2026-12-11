import * as fs from 'fs';
import * as path from 'path';

const AUTO_NAME = /^k33_auto_\d{8}-\d{6}\.db$/;

/**
 * Sao lưu DB lúc khởi động và chỉ giữ `keep` bản tự động gần nhất.
 * Không đổi gì so với bản trước thì không chép thêm. Chỉ xoá file do chính hàm này đặt tên,
 * bản sao lưu đặt tay không bị đụng tới.
 */
export function backupDatabase(dbFile: string, backupDir: string, keep = 10, now = new Date()): string | null {
  if (!fs.existsSync(dbFile)) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  const existing = () => fs.readdirSync(backupDir).filter((f) => AUTO_NAME.test(f)).sort();

  const latest = existing().pop();
  if (latest && fs.readFileSync(path.join(backupDir, latest)).equals(fs.readFileSync(dbFile))) return null;

  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const target = path.join(backupDir, `k33_auto_${stamp}.db`);
  fs.copyFileSync(dbFile, target);
  for (const old of existing().slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));
  return target;
}

/**
 * Sao lưu khi máy chủ đang chạy. Chép file thẳng lúc đang ghi có thể ra bản hỏng,
 * nên để SQLite tự xuất bản nhất quán. DB chưa đổi từ lần trước thì bỏ qua.
 */
export async function backupLiveDatabase(
  runSql: (sql: string) => Promise<unknown>,
  dbFile: string,
  backupDir: string,
  keep = 10,
  now = new Date(),
): Promise<string | null> {
  if (!fs.existsSync(dbFile)) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  const existing = () => fs.readdirSync(backupDir).filter((f) => AUTO_NAME.test(f)).sort();

  const latest = existing().pop();
  if (latest && fs.statSync(path.join(backupDir, latest)).mtimeMs >= fs.statSync(dbFile).mtimeMs) return null;

  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const target = path.join(backupDir, `k33_auto_${stamp}.db`);
  await runSql(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  for (const old of existing().slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));
  return target;
}
