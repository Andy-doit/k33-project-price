// Báo giá mẫu: người thật xác nhận vài ca đúng, sau đó máy tự đối chiếu lại.
//   npm run samples:make    tạo data/bao-gia-mau/mau.csv để đánh dấu trong Excel
//   npm run samples:check   tính lại các ca đã đánh dấu, báo ca nào lệch
// Chạy trên BẢN SAO database nên không sinh thêm phiếu báo giá trong dữ liệu thật.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const backend = path.resolve(__dirname, '..');
const dataDir = path.resolve(backend, '../data');
const sheetPath = process.env.SAMPLES_FILE || path.join(dataDir, 'bao-gia-mau', 'mau.csv');
const { PrismaService } = require(path.join(backend, 'dist/infrastructure/prisma/prisma.service'));
const { QuoteService } = require(path.join(backend, 'dist/modules/quote/quote.service'));

const COLUMNS = [
  'STT', 'File', 'Sheet', 'Ô giá', 'Tuyến', 'Cân (kg)', 'Dài (cm)', 'Rộng (cm)', 'Cao (cm)', 'Số kiện',
  'Máy: cân tính cước', 'Máy: cước gốc', 'Tiền', 'ĐÚNG? (gõ x)', 'Cân đúng (nếu máy sai)', 'Cước đúng (nếu máy sai)',
  'Mã dịch vụ (đừng sửa)',
];
const SHEETS_PER_FILE = Number(process.env.SAMPLES_SHEETS) || 2;

async function openCopy() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-samples-'));
  const copy = path.join(temp, 'copy.db');
  fs.copyFileSync(path.join(dataDir, 'k33_pricing.db'), copy);
  const prisma = new PrismaService({ datasources: { db: { url: `file:${copy.replace(/\\/g, '/')}` } } });
  await prisma.$connect();
  const quote = new QuoteService(prisma, {});
  const close = async () => {
    await prisma.$disconnect();
    fs.rmSync(temp, { recursive: true, force: true });
  };
  return { prisma, quote, close };
}

/** Tính một ca trên bảng mới nhất có mã dịch vụ đó. */
async function run({ prisma, quote }, sample) {
  const item = await prisma.candidateItem.findFirst({
    where: { serviceCode: sample.serviceCode, batch: { batchStatus: { in: ['ACTIVE', 'PENDING_REVIEW'] } } },
    orderBy: { createdAt: 'desc' },
  });
  if (!item) return null;
  return quote.simulateQuote({
    serviceCode: sample.serviceCode, batchId: item.batchId, region: item.regionCode, requireVat: false,
    weightKg: sample.weightKg, lengthCm: sample.lengthCm, widthCm: sample.widthCm, heightCm: sample.heightCm,
    packageCount: sample.packageCount,
  });
}

function pickCases(items) {
  const bySheet = new Map();
  for (const item of items) {
    if (item.currency === 'UNKNOWN') continue;
    bySheet.set(item.sourceSheetName, [...(bySheet.get(item.sourceSheetName) || []), item]);
  }
  // Sheet nhiều dòng giá nhất là sheet hay dùng nhất
  const sheets = [...bySheet.values()].sort((a, b) => b.length - a.length).slice(0, SHEETS_PER_FILE);
  return sheets.flatMap((rows) => {
    const series = rows.filter((r) => r.serviceCode === rows[0].serviceCode).sort((a, b) => a.weightFrom - b.weightFrom);
    const flat = series.filter((r) => r.rateUnit === 'PER_SHIPMENT');
    const perKg = series.find((r) => r.rateUnit === 'PER_KG');
    const light = flat[Math.floor(flat.length / 3)] || series[0];
    return [
      { item: light, weightKg: light.weightFrom, cell: light.sourceCellAddress },
      ...(perKg ? [{ item: perKg, weightKg: perKg.weightFrom, cell: perKg.sourceCellAddress }] : []),
      { item: light, weightKg: 2, lengthCm: 50, widthCm: 40, heightCm: 30, cell: '' },
    ];
  });
}

async function make() {
  if (fs.existsSync(sheetPath)) {
    throw new Error(`Đã có ${sheetPath}. Đổi tên file cũ trước nếu muốn tạo lại, để không mất phần bạn đã đánh dấu.`);
  }
  const db = await openCopy();
  const rows = [];
  try {
    const batches = await db.prisma.candidateBatch.findMany({
      where: { batchStatus: { in: ['ACTIVE', 'PENDING_REVIEW'] } },
      include: { receipt: true },
    });
    for (const batch of batches) {
      const items = await db.prisma.candidateItem.findMany({ where: { batchId: batch.id } });
      for (const c of pickCases(items)) {
        const sample = { ...c, serviceCode: c.item.serviceCode };
        const result = await run(db, sample);
        // Cân vượt bảng giá thì không có gì để đối chiếu
        if (!result.level1_raw_rate) continue;
        rows.push([
          rows.length + 1, batch.receipt.sourceFilename, c.item.sourceSheetName, c.cell, c.item.regionCode,
          c.weightKg, c.lengthCm ?? '', c.widthCm ?? '', c.heightCm ?? '', 1,
          result.chargeable_weight_kg, result.level1_raw_rate, result.currency, '', '', '', c.item.serviceCode,
        ]);
      }
    }
  } finally {
    await db.close();
  }
  // UTF-16 phân cách bằng tab: Excel mở đúng cột và đúng tiếng Việt ở mọi cấu hình máy
  const text = [COLUMNS, ...rows].map((r) => r.map((v) => String(v).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n');
  fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
  fs.writeFileSync(sheetPath, `﻿${text}\r\n`, 'utf16le');
  console.log(`Đã tạo ${rows.length} ca ở ${sheetPath}`);
}

function readSheet() {
  const raw = fs.readFileSync(sheetPath);
  const text = (raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8')).replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const separator = ['\t', ';', ','].find((s) => lines[0].includes(s));
  const header = lines[0].split(separator).map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cells = line.split(separator).map((v) => v.trim().replace(/^"|"$/g, ''));
    return Object.fromEntries(header.map((h, i) => [h, cells[i] ?? '']));
  });
}

const decimal = (v) => (v === '' ? undefined : Number(String(v).replace(',', '.')));
/** "5.586.000 đ" → 5586000; ngoại tệ giữ phần thập phân. */
const money = (v, currency) =>
  currency === 'VND' ? Number(v.replace(/[^\d]/g, '')) : Number(v.replace(/[^\d.,]/g, '').replace(',', '.'));

async function check() {
  const rows = readSheet().filter((r) => r['ĐÚNG? (gõ x)'] || r['Cước đúng (nếu máy sai)'] || r['Cân đúng (nếu máy sai)']);
  if (rows.length === 0) {
    console.log(`Chưa có ca nào được đánh dấu trong ${sheetPath}`);
    return;
  }
  const db = await openCopy();
  const wrong = [];
  try {
    for (const row of rows) {
      const currency = row['Tiền'];
      const expectedWeight = decimal(row['Cân đúng (nếu máy sai)'] || row['Máy: cân tính cước']);
      const expectedPrice = row['Cước đúng (nếu máy sai)']
        ? money(row['Cước đúng (nếu máy sai)'], currency)
        : decimal(row['Máy: cước gốc']);
      const result = await run(db, {
        serviceCode: row['Mã dịch vụ (đừng sửa)'],
        weightKg: decimal(row['Cân (kg)']), lengthCm: decimal(row['Dài (cm)']), widthCm: decimal(row['Rộng (cm)']),
        heightCm: decimal(row['Cao (cm)']), packageCount: decimal(row['Số kiện']),
      });
      const got = result ? [result.chargeable_weight_kg, result.level1_raw_rate] : null;
      if (!got || got[0] !== expectedWeight || Math.abs(got[1] - expectedPrice) > 0.011) {
        wrong.push(`Ca ${row.STT} · ${row.File} · ${row.Sheet}: đúng là ${expectedWeight}kg / ${expectedPrice}, máy tính ${got ? `${got[0]}kg / ${got[1]}` : 'không còn dịch vụ này'}`);
      }
    }
  } finally {
    await db.close();
  }
  console.log(`Đã đối chiếu ${rows.length} ca: ${rows.length - wrong.length} khớp, ${wrong.length} lệch.`);
  for (const line of wrong) console.log(`  ${line}`);
  if (wrong.length) process.exitCode = 1;
}

const task = { make, check }[process.argv[2]];
if (!task) throw new Error('Dùng: node scripts/sample-quotes.js make | check');
task().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
