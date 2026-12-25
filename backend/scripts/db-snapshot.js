#!/usr/bin/env node
/**
 * Chụp một bản sao lưu nhất quán của DB (VACUUM INTO), chạy được cả khi máy chủ đang ghi.
 * Dùng trước khi cập nhật cấu trúc DB (bản Docker) và khi cần sao lưu tay.
 *
 *   node scripts/db-snapshot.js [tiền tố] [số bản giữ lại]
 *   vd. node scripts/db-snapshot.js k33_truoc_cap_nhat 10
 *
 * Chưa có DB thì bỏ qua (lần cài đầu). Chỉ xoá bản cũ cùng tiền tố, không đụng bản khác.
 */
const fs = require('fs');
const path = require('path');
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
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const target = path.join(backupDir, `${prefix}_${stamp}.db`);

const db = new DatabaseSync(dbFile);
try {
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
} finally {
  db.close();
}

const copy = new DatabaseSync(target, { readOnly: true });
const check = copy.prepare('PRAGMA integrity_check').get();
copy.close();
if (Object.values(check)[0] !== 'ok') {
  console.error(`Bản sao lưu ${path.basename(target)} bị hỏng, dừng lại.`);
  process.exit(1);
}

const mine = fs
  .readdirSync(backupDir)
  .filter((f) => f.startsWith(`${prefix}_`) && f.endsWith('.db'))
  .sort();
for (const old of mine.slice(0, -keep)) fs.unlinkSync(path.join(backupDir, old));

console.log(`Đã sao lưu DB: ${path.basename(target)}`);
