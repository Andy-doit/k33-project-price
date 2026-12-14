// So từng ô của mọi file gốc đã nạp với bảng sheet_rows:  npm run store:check   (cần npm run build trước)
// Chỉ đọc database. Mã thoát 1 nếu còn ô chưa được lưu đúng.
const fs = require('node:fs');
const { PrismaClient } = require('@prisma/client');
const { readSourceSheets } = require('../dist/modules/intake/source-workbook');

const PAGE = 20000;

async function storedRows(db, receiptId) {
  const stored = new Map();
  let cursor = 0;
  for (;;) {
    const page = await db.sheetRow.findMany({ where: { receiptId, id: { gt: cursor } }, orderBy: { id: 'asc' }, take: PAGE });
    if (page.length === 0) return stored;
    cursor = page[page.length - 1].id;
    for (const row of page) stored.set(`${row.sheetName}\u0000${row.rowIndex}`, JSON.parse(row.cellsJson));
  }
}

async function main() {
  const db = new PrismaClient();
  const total = { files: 0, cells: 0, missing: 0 };
  try {
    for (const artifact of await db.rawArtifact.findMany()) {
      if (!/\.xlsx$/i.test(artifact.storageUri) || !fs.existsSync(artifact.storageUri)) continue;
      const stored = await storedRows(db, artifact.receiptId);
      let missing = 0;
      for (const sheet of readSourceSheets(fs.readFileSync(artifact.storageUri))) {
        for (const row of sheet.rows) {
          const saved = stored.get(`${sheet.name}\u0000${row.row}`) ?? {};
          for (const cell of row.cells) {
            total.cells += 1;
            if (saved[cell.address.replace(/\d+$/, '')] !== cell.value) missing += 1;
          }
        }
      }
      total.files += 1;
      total.missing += missing;
      if (missing > 0) console.log(`Đợt ${artifact.receiptId}: thiếu ${missing} ô. Đọc lại hoặc nạp lại file này.`);
    }
  } finally {
    await db.$disconnect();
  }
  console.log(`Đã so ${total.files} file, ${total.cells} ô. Chưa lưu: ${total.missing}.`);
  process.exitCode = total.missing > 0 ? 1 : 0;
}

main().catch((error) => {
  console.error(error.message);
  process.exit(2);
});
