// Đọc Excel trên worker thread: kết quả phải giống hệt đọc thẳng; file hỏng thì báo lỗi, worker vẫn dùng tiếp được;
// trong lúc worker đọc, luồng chính vẫn rảnh để trả lời giao diện.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const AdmZip = require('adm-zip');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'],
} });
require('reflect-metadata');
const { CpuWorkerService } = require(path.join(root, 'dist/infrastructure/cpu-worker/cpu-worker.service'));
const { INLINE_CPU } = require(path.join(root, 'dist/infrastructure/cpu-worker/cpu-tasks'));

const cpu = new CpuWorkerService();
after(() => cpu.onModuleDestroy());

/** File Excel nhỏ: một sheet giá, nhiều dòng để worker có việc thật */
function workbook(rows = 400) {
  const z = new AdmZip();
  z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="USA" r:id="rId1"/></sheets></workbook>'));
  let body = '<row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>USA</t></is></c></row>';
  for (let i = 2; i <= rows; i++) body += `<row r="${i}"><c r="A${i}"><v>${(i - 1) * 0.5}</v></c><c r="B${i}"><v>${100000 + i * 1000}</v></c></row>`;
  z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${body}</sheetData></worksheet>`));
  return z.toBuffer();
}

test('đọc qua worker ra đúng như đọc thẳng (giá, dòng gốc, ảnh/khung chữ)', async () => {
  const file = workbook();
  const [viaWorker, inline] = await Promise.all([
    cpu.run('parseWorkbook', file, 'TEST', 'TEST'),
    INLINE_CPU.run('parseWorkbook', file, 'TEST', 'TEST'),
  ]);
  assert.ok(viaWorker.items.length > 100);
  assert.deepEqual(viaWorker, inline);
  assert.deepEqual(await cpu.run('rowRecords', file, 'r1'), await INLINE_CPU.run('rowRecords', file, 'r1'));
  assert.deepEqual(await cpu.run('unreadObjects', file), await INLINE_CPU.run('unreadObjects', file));
});

test('file hỏng: báo lỗi cho đúng lần đọc đó, lần sau worker vẫn đọc được', async () => {
  await assert.rejects(cpu.run('parseWorkbook', Buffer.from('không phải file zip'), 'TEST', 'TEST'));
  const ok = await cpu.run('parseWorkbook', workbook(20), 'TEST', 'TEST');
  assert.ok(ok.items.length > 0);
});

test('lỗi từ worker giữ nguyên mã lỗi (để biết là file hỏng, không thử lại vô ích)', async () => {
  const b = workbook(20);
  // Khai sai kích thước giải nén của sheet1 (nhỏ hơn thật): zlib dừng với ERR_BUFFER_TOO_LARGE
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  for (let o = 0; (o = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), o)) >= 0; o += 4) {
    if (b.subarray(o + 46, o + 46 + b.readUInt16LE(o + 28)).equals(name)) b.writeUInt32LE(10, o + 24);
  }
  for (let o = 0; (o = b.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), o)) >= 0; o += 4) {
    if (b.subarray(o + 30, o + 30 + b.readUInt16LE(o + 26)).equals(name)) b.writeUInt32LE(10, o + 22);
  }
  const inline = await INLINE_CPU.run('parseWorkbook', b, 'TEST', 'TEST').catch((e) => e);
  const viaWorker = await cpu.run('parseWorkbook', b, 'TEST', 'TEST').catch((e) => e);
  assert.equal(inline.code, 'ERR_BUFFER_TOO_LARGE');
  assert.equal(viaWorker.code, inline.code);
  assert.equal(viaWorker.message, inline.message);
});

test('trong lúc worker đọc file, luồng chính vẫn chạy (không bị chặn)', async () => {
  const file = workbook(6000);
  // Đo khoảng hở lớn nhất giữa hai nhịp hẹn giờ: luồng chính bị chặn thì khoảng hở bằng cả thời gian đọc
  let last = Date.now();
  let maxGap = 0;
  const timer = setInterval(() => { const now = Date.now(); maxGap = Math.max(maxGap, now - last); last = now; }, 5);
  const started = Date.now();
  await cpu.run('parseWorkbook', file, 'TEST', 'TEST');
  const elapsed = Date.now() - started;
  clearInterval(timer);
  const blocked = Date.now();
  INLINE_CPU.run('parseWorkbook', file, 'TEST', 'TEST');
  const inlineMs = Date.now() - blocked;
  assert.ok(maxGap < 100, `luồng chính bị chặn ${maxGap} ms (đọc mất ${elapsed} ms, đọc thẳng chặn ${inlineMs} ms)`);
  assert.ok(inlineMs > maxGap, 'đọc thẳng phải chặn lâu hơn khoảng hở khi dùng worker');
});

test('K33_CPU_WORKER=off: chạy thẳng trên luồng chính, cùng kết quả', async () => {
  process.env.K33_CPU_WORKER = 'off';
  try {
    const off = new CpuWorkerService();
    const file = workbook(50);
    assert.deepEqual(await off.run('parseWorkbook', file, 'TEST', 'TEST'), await INLINE_CPU.run('parseWorkbook', file, 'TEST', 'TEST'));
  } finally {
    delete process.env.K33_CPU_WORKER;
  }
});
