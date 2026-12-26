import * as fs from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import { constants, createGzip } from 'zlib';

/** Bản tự động: `.db.gz` (nén) từ 26/12/2026, `.db` là bản cũ chưa nén — vẫn tính vào số bản giữ để xoay vòng dần */
const AUTO_NAME = /^k33_auto_\d{8}-\d{6}\.db(\.gz)?$/;
/** File dở do lần sao lưu trước bị ngắt (tắt máy giữa chừng): to bằng cỡ DB, phải dọn */
const AUTO_LEFTOVER = /^k33_auto_\d{8}-\d{6}\.db(\.tmp|\.gz\.part)$/;

const stampOf = (now: Date) => now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

/**
 * Nén một file SQLite sang .gz theo luồng (không đọc cả file vào RAM), mức nhanh:
 * DB 0,7 GB còn khoảng 80 MB. Ghi ra `.part` rồi mới đổi tên, nên không bao giờ có bản `.gz` dở.
 */
export async function gzipFile(source: string, target: string): Promise<void> {
  const partial = `${target}.part`;
  try {
    await pipeline(fs.createReadStream(source), createGzip({ level: constants.Z_BEST_SPEED }), fs.createWriteStream(partial));
    fs.renameSync(partial, target);
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

function autoBackups(backupDir: string): string[] {
  return fs.readdirSync(backupDir).filter((f) => AUTO_NAME.test(f)).sort();
}

function removeLeftovers(backupDir: string): void {
  for (const f of fs.readdirSync(backupDir)) if (AUTO_LEFTOVER.test(f)) fs.rmSync(path.join(backupDir, f), { force: true });
}

function prune(backupDir: string, keep: number): void {
  for (const old of autoBackups(backupDir).slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));
}

/**
 * Sao lưu DB lúc khởi động (trước khi app mở DB, không ai ghi) thành bản nén, chỉ giữ `keep` bản tự động gần nhất.
 * DB không đổi từ bản trước thì không làm thêm. Chỉ xoá file do chính hàm này đặt tên,
 * bản sao lưu đặt tay không bị đụng tới.
 */
export async function backupDatabase(dbFile: string, backupDir: string, keep = 7, now = new Date()): Promise<string | null> {
  if (!fs.existsSync(dbFile)) return null;
  // Còn ghi chưa dồn vào .db (lần trước tắt đột ngột): chép riêng file .db sẽ thiếu dữ liệu.
  // Để bản sao lưu lúc chạy (VACUUM INTO) làm ngay sau khi kết nối.
  if (pendingWal(dbFile)) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  removeLeftovers(backupDir);

  // File -wal rỗng nên chỉ xét file .db. Bản chép lúc khởi động mang đúng giờ sửa của DB lúc chép (xem dưới),
  // nên DB không mới hơn bản gần nhất nghĩa là chưa đổi — không phụ thuộc đồng hồ file thô hay mịn.
  const dbStat = fs.statSync(dbFile);
  const latest = autoBackups(backupDir).pop();
  // So theo ms: đặt giờ cho file chỉ giữ tới ms, còn giờ thật của file có phần lẻ dưới ms
  if (latest && Math.floor(fs.statSync(path.join(backupDir, latest)).mtimeMs) >= Math.floor(dbStat.mtimeMs)) return null;
  // Thiếu chỗ: bỏ qua ở đây, bước sao lưu bằng SQLite ngay sau khởi động sẽ ghi lý do vào log
  if (backupSpaceProblem(dbFile, backupDir)) return null;

  const target = path.join(backupDir, `k33_auto_${stampOf(now)}.db.gz`);
  await gzipFile(dbFile, target);
  fs.utimesSync(target, new Date(), dbStat.mtime);
  prune(backupDir, keep);
  return target;
}

/**
 * Ổ đĩa không đủ chỗ cho chỗ tạm lúc sao lưu (bằng cỡ DB, trước khi nén) mà vẫn chừa phần cho DB ghi tiếp thì không sao lưu:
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
  return `Ổ đĩa còn ${gb(free)} GB, cần ${gb(need)} GB để sao lưu an toàn (lúc sao lưu cần chỗ tạm bằng cỡ DB, chừa ${gb(reserve)} GB cho DB ghi tiếp). Chép bớt bản cũ trong data/backups ra ngoài hoặc xoá bớt.`;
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
 * nên để SQLite tự xuất bản nhất quán ra file tạm, rồi nén. DB chưa đổi từ lần trước thì bỏ qua.
 */
export async function backupLiveDatabase(
  runSql: (sql: string) => Promise<unknown>,
  dbFile: string,
  backupDir: string,
  keep = 7,
  now = new Date(),
): Promise<string | null> {
  if (!fs.existsSync(dbFile)) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  removeLeftovers(backupDir);

  const latest = autoBackups(backupDir).pop();
  if (latest && fs.statSync(path.join(backupDir, latest)).mtimeMs >= lastWriteMs(dbFile)) return null;
  const problem = backupSpaceProblem(dbFile, backupDir);
  if (problem) throw new Error(problem);

  const stamp = stampOf(now);
  const temp = path.join(backupDir, `k33_auto_${stamp}.db.tmp`);
  const target = path.join(backupDir, `k33_auto_${stamp}.db.gz`);
  try {
    await runSql(`VACUUM INTO '${temp.replace(/'/g, "''")}'`);
    await gzipFile(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  prune(backupDir, keep);
  return target;
}
