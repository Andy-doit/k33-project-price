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
  // Còn ghi chưa dồn vào .db (lần trước tắt đột ngột): chép riêng file .db sẽ thiếu dữ liệu.
  // Để bản sao lưu lúc chạy (VACUUM INTO) làm ngay sau khi kết nối.
  if (pendingWal(dbFile)) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  const existing = () => fs.readdirSync(backupDir).filter((f) => AUTO_NAME.test(f)).sort();

  const latest = existing().pop();
  if (latest && fs.readFileSync(path.join(backupDir, latest)).equals(fs.readFileSync(dbFile))) return null;
  // Thiếu chỗ: bỏ qua ở đây, bước sao lưu bằng SQLite ngay sau khởi động sẽ ghi lý do vào log
  if (backupSpaceProblem(dbFile, backupDir)) return null;

  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const target = path.join(backupDir, `k33_auto_${stamp}.db`);
  fs.copyFileSync(dbFile, target);
  for (const old of existing().slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));
  return target;
}

/**
 * Ổ đĩa không đủ chỗ cho một bản sao (bằng cỡ DB) mà vẫn chừa phần cho DB ghi tiếp thì không sao lưu:
 * sao lưu làm đầy ổ thì chính DB không ghi được và app ngừng. Chừa mặc định 1 GB, đổi bằng K33_BACKUP_RESERVE_MB.
 * Trả câu báo lỗi, hoặc null khi đủ chỗ (hay không đọc được dung lượng ổ).
 */
export function backupSpaceProblem(dbFile: string, backupDir: string): string | null {
  const raw = process.env.K33_BACKUP_RESERVE_MB;
  const reserve = (raw && /^\d+$/.test(raw) ? Number(raw) : 1024) * 1024 * 1024;
  let free: number;
  try {
    const st = fs.statfsSync(backupDir);
    free = st.bavail * st.bsize;
  } catch {
    return null;
  }
  const need = fs.statSync(dbFile).size + reserve;
  if (free >= need) return null;
  const gb = (n: number) => (n / 1024 ** 3).toFixed(1);
  return `Ổ đĩa còn ${gb(free)} GB, cần ${gb(need)} GB để sao lưu an toàn (bản sao bằng cỡ DB, chừa ${gb(reserve)} GB cho DB ghi tiếp). Chép bớt bản cũ trong data/backups ra ngoài hoặc xoá bớt.`;
}

/** Chế độ WAL: thay đổi mới nằm ở file -wal, file .db chỉ đổi khi SQLite dồn vào */
function pendingWal(dbFile: string): boolean {
  const wal = `${dbFile}-wal`;
  return fs.existsSync(wal) && fs.statSync(wal).size > 0;
}

/** Lần ghi gần nhất, tính cả file -wal */
export function lastWriteMs(dbFile: string): number {
  const wal = `${dbFile}-wal`;
  const db = fs.statSync(dbFile).mtimeMs;
  return fs.existsSync(wal) ? Math.max(db, fs.statSync(wal).mtimeMs) : db;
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
  if (latest && fs.statSync(path.join(backupDir, latest)).mtimeMs >= lastWriteMs(dbFile)) return null;
  const problem = backupSpaceProblem(dbFile, backupDir);
  if (problem) throw new Error(problem);

  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const target = path.join(backupDir, `k33_auto_${stamp}.db`);
  await runSql(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  for (const old of existing().slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));
  return target;
}
