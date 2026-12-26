#!/usr/bin/env node
/**
 * Chụp một bản sao lưu nhất quán của DB (VACUUM INTO), chạy được cả khi máy chủ đang ghi,
 * kiểm tra bản chụp rồi nén thành `<tiền tố>_<giờ>.db.gz` (DB 0,7 GB còn khoảng 80 MB).
 * Dùng trước khi cập nhật cấu trúc DB (bản Docker) và khi cần sao lưu tay.
 *
 *   node scripts/db-snapshot.js [tiền tố] [số bản giữ lại]
 *   vd. node scripts/db-snapshot.js k33_truoc_cap_nhat 10
 *
 * Chưa có DB thì bỏ qua (lần cài đầu). Chỉ xoá bản cũ cùng tiền tố (cả bản .db cũ chưa nén), không đụng bản khác.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.K33_DATA_DIR || path.resolve(__dirname, '../../data');
const dbFile = path.join(dataDir, 'k33_pricing.db');
const backupDir = path.join(dataDir, 'backups');
const prefix = (process.argv[2] || 'k33_tay').replace(/[^\w-]/g, '');
const keep = Math.max(1, Number(process.argv[3]) || 10);

if (!fs.existsSync(dbFile)) {
  console.log('Chưa có DB, không cần sao lưu.');
  process.exit(0);
}

fs.mkdirSync(backupDir, { recursive: true });
// File dở của lần trước bị ngắt giữa chừng (to bằng cỡ DB)
for (const f of fs.readdirSync(backupDir)) {
  if (f.startsWith(`${prefix}_`) && (f.endsWith('.db.tmp') || f.endsWith('.db.gz.part'))) fs.rmSync(path.join(backupDir, f), { force: true });
}

// Không đủ chỗ tạm cho bản chụp (bằng cỡ DB, trước khi nén) + phần chừa cho DB ghi tiếp thì dừng, không làm đầy ổ.
// Cùng quy tắc với sao lưu tự động của backend (src/infrastructure/backup/db-backup.ts).
const raw = process.env.K33_BACKUP_RESERVE_MB;
const reserve = (raw && /^\d+$/.test(raw) ? Number(raw) : 1024) * 1024 * 1024;
let free = Infinity;
try {
  const st = fs.statfsSync(backupDir);
  free = st.bavail * st.bsize;
} catch {
  /* không đọc được dung lượng ổ: vẫn sao lưu như trước */
}
const need = fs.statSync(dbFile).size + reserve;
if (free < need) {
  const gb = (n) => (n / 1024 ** 3).toFixed(1);
  console.error(
    `Ổ đĩa còn ${gb(free)} GB, cần ${gb(need)} GB để sao lưu an toàn (lúc sao lưu cần chỗ tạm bằng cỡ DB, chừa ${gb(reserve)} GB cho DB ghi tiếp). ` +
      'Chép bớt bản cũ trong data/backups ra ngoài hoặc xoá bớt rồi chạy lại.',
  );
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const temp = path.join(backupDir, `${prefix}_${stamp}.db.tmp`);
const target = path.join(backupDir, `${prefix}_${stamp}.db.gz`);

async function main() {
  try {
    const db = new DatabaseSync(dbFile);
    try {
      db.exec(`VACUUM INTO '${temp.replace(/'/g, "''")}'`);
    } finally {
      db.close();
    }

    const copy = new DatabaseSync(temp, { readOnly: true });
    const check = copy.prepare('PRAGMA integrity_check').get();
    copy.close();
    if (Object.values(check)[0] !== 'ok') {
      console.error(`Bản sao lưu ${path.basename(target)} bị hỏng, dừng lại.`);
      process.exitCode = 1;
      return;
    }

    // Ghi ra .part rồi mới đổi tên: không bao giờ có bản .gz dở
    const partial = `${target}.part`;
    try {
      await pipeline(fs.createReadStream(temp), zlib.createGzip({ level: zlib.constants.Z_BEST_SPEED }), fs.createWriteStream(partial));
      fs.renameSync(partial, target);
    } finally {
      fs.rmSync(partial, { force: true });
    }
  } finally {
    fs.rmSync(temp, { force: true });
  }

  const mine = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith(`${prefix}_`) && (f.endsWith('.db') || f.endsWith('.db.gz')))
    .sort();
  for (const old of mine.slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));

  console.log(`Đã sao lưu DB: ${path.basename(target)}`);
}

main().catch((error) => {
  console.error(`Sao lưu DB không thành công: ${error.message}`);
  process.exitCode = 1;
});
