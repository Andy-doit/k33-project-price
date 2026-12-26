// Khôi phục database từ một bản sao lưu:  npm run db:restore -- <tên file trong data/backups>
// Nhận bản nén .db.gz (từ 26/12/2026) và bản cũ .db. Phải tắt máy chủ trước. Bản đang dùng được giữ lại để có thể quay về.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { PrismaClient } = require('@prisma/client');

const dataDir = process.env.K33_DATA_DIR || path.resolve(__dirname, '../../data');
const dbFile = path.join(dataDir, 'k33_pricing.db');
const backupDir = path.join(dataDir, 'backups');
const PORT = process.env.PORT || 3001;

async function checkFile(file) {
  // Mở file không phải database sẽ ném lỗi, database hỏng thì integrity_check khác "ok"
  const db = new PrismaClient({ datasources: { db: { url: `file:${file.replace(/\\/g, '/')}` } } });
  try {
    const [row] = await db.$queryRawUnsafe('PRAGMA integrity_check');
    if (Object.values(row)[0] !== 'ok') throw new Error('integrity_check không đạt');
    return { batches: await db.candidateBatch.count(), prices: await db.candidateItem.count() };
  } finally {
    await db.$disconnect();
  }
}

const brokenFile = (name) => new Error(`File ${name} hỏng hoặc không phải database của hệ thống. Chưa thay đổi gì.`);

const serverIsRunning = () =>
  fetch(`http://127.0.0.1:${PORT}/api/v1/intake/uploads`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);

async function main() {
  const name = process.argv[2];
  const chosen = name && path.resolve(backupDir, name);
  if (!chosen || !fs.existsSync(chosen)) {
    const list = fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => /\.db(\.gz)?$/.test(f)).sort().reverse() : [];
    throw new Error(`Chọn một bản sao lưu:\n  ${list.join('\n  ') || '(chưa có bản nào)'}`);
  }
  if (await serverIsRunning()) throw new Error('Máy chủ đang chạy. Tắt máy chủ rồi khôi phục.');
  // Bản nén: giải ra file tạm cạnh đó, kiểm tra file tạm, xong thì xoá
  const unpacked = chosen.endsWith('.gz') ? path.join(backupDir, `.dang_khoi_phuc_${process.pid}.db`) : null;
  try {
    if (unpacked) await pipeline(fs.createReadStream(chosen), zlib.createGunzip(), fs.createWriteStream(unpacked)).catch(() => {
      throw brokenFile(name);
    });
    await replaceWith(unpacked || chosen, name);
  } finally {
    // Mở file tạm để kiểm tra có thể sinh -wal/-shm/-journal bên cạnh
    if (unpacked) for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(unpacked + suffix, { force: true });
  }
}

async function replaceWith(source, name) {
  const found = await checkFile(source).catch(() => {
    throw brokenFile(name);
  });

  if (fs.existsSync(dbFile)) {
    // Chế độ WAL: dồn phần ghi còn ở file -wal vào .db trước khi giữ lại bản đang dùng.
    // Bản đang dùng hỏng (lý do hay gặp nhất để khôi phục) thì không dồn được: chép kèm file -wal/-shm.
    const db = new PrismaClient({ datasources: { db: { url: `file:${dbFile.replace(/\\/g, '/')}` } } });
    await db.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE)').catch(() => undefined);
    await db.$disconnect().catch(() => undefined);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const keep = path.join(backupDir, `k33_truoc_khi_khoi_phuc_${stamp}.db`);
    fs.copyFileSync(dbFile, keep);
    for (const suffix of ['-wal', '-shm']) if (fs.existsSync(dbFile + suffix)) fs.copyFileSync(dbFile + suffix, keep + suffix);
  }
  // Nhật ký của bản cũ không được áp vào bản vừa khôi phục
  for (const suffix of ['-journal', '-wal', '-shm']) fs.rmSync(dbFile + suffix, { force: true });
  fs.copyFileSync(source, dbFile);
  console.log(`Đã khôi phục từ ${name}: ${found.batches} bảng giá, ${found.prices} dòng cước.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
