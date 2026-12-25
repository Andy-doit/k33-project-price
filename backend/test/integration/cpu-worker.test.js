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

/** Chạy một việc đọc file trong tiến trình con có giới hạn riêng (giới hạn đọc lúc nạp module), trả mã lỗi */
function runWithLimits(env, script) {
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['-e', `
    require('tsconfig-paths').register({ baseUrl: ${JSON.stringify(path.join(root, 'dist'))}, paths: {
      '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'] } });
    require('reflect-metadata');
    const AdmZip = require('adm-zip');
    const { CpuWorkerService } = require(${JSON.stringify(path.join(root, 'dist/infrastructure/cpu-worker/cpu-worker.service'))});
    const cpu = new CpuWorkerService();
    // Worker không giữ tiến trình sống (unref), nên giữ bằng một nhịp hẹn giờ tới khi xong
    const keep = setInterval(() => {}, 1000);
    (async () => { ${script} })().finally(() => { clearInterval(keep); return cpu.onModuleDestroy(); });
  `], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 120_000 });
  return JSON.parse(out.trim().split('\n').pop());
}

test('F130 file giải nén ra quá nhiều (bom nén dưới ngưỡng 400 MB): worker dừng, báo rõ là file quá nặng, máy chủ vẫn chạy', () => {
  const r = runWithLimits({ K33_CPU_WORKER_HEAP_MB: '64' }, `
    const z = new AdmZip();
    z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="USA" r:id="rId1"/></sheets></workbook>'));
    z.addFile('xl/worksheets/sheet1.xml', Buffer.concat([Buffer.from('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row>'),
      Buffer.alloc(40 * 1024 * 1024, 0x20), Buffer.from('</sheetData></worksheet>')]));
    const bomb = z.toBuffer();
    const err = await cpu.run('parseWorkbook', bomb, 'TEST', 'TEST').catch((e) => e);
    // Worker mới sau khi worker cũ dừng vẫn đọc được file bình thường
    const ok = new AdmZip();
    ok.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="USA" r:id="rId1"/></sheets></workbook>'));
    ok.addFile('xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>USA</t></is></c></row><row r="2"><c r="A2"><v>0.5</v></c><c r="B2"><v>150000</v></c></row></sheetData></worksheet>'));
    const after = await cpu.run('parseWorkbook', ok.toBuffer(), 'TEST', 'TEST');
    console.log(JSON.stringify({ size: bomb.length, code: err && err.code, items: after.items.length }));
  `);
  assert.ok(r.size < 200 * 1024, `file giả nhỏ (${r.size} byte)`);
  assert.equal(r.code, 'ERR_WORKER_OUT_OF_MEMORY');
  assert.equal(r.items, 1);
});

test('F130 đọc quá giờ: lỗi mang mã CPU_TASK_TIMEOUT', () => {
  const r = runWithLimits({ K33_CPU_TASK_TIMEOUT_MS: '1' }, `
    const z = new AdmZip();
    z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="USA" r:id="rId1"/></sheets></workbook>'));
    let body = '';
    for (let i = 1; i <= 20000; i++) body += '<row r="' + i + '"><c r="A' + i + '"><v>' + i + '</v></c></row>';
    z.addFile('xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData>' + body + '</sheetData></worksheet>'));
    const err = await cpu.run('parseWorkbook', z.toBuffer(), 'TEST', 'TEST').catch((e) => e);
    console.log(JSON.stringify({ code: err && err.code, message: err && err.message }));
  `);
  assert.equal(r.code, 'CPU_TASK_TIMEOUT');
  assert.match(r.message, /quá 0 giây|quá \d+ giây/);
});

test('F130 lỗi "file quá nặng" thành câu báo sửa file (không phải "Hệ thống lỗi… nạp lại"), lỗi khác giữ nguyên', () => {
  const { heavyFileMessage } = require(path.join(root, 'dist/modules/intake/intake.service'));
  const oom = Object.assign(new Error('Worker terminated due to reaching memory limit: JS heap out of memory'), { code: 'ERR_WORKER_OUT_OF_MEMORY' });
  assert.match(heavyFileMessage(oom), /quá nặng để đọc.*xóa các sheet/);
  const slow = Object.assign(new Error('Đọc file quá 180 giây nên đã dừng. File có thể quá lớn hoặc bị hỏng.'), { code: 'CPU_TASK_TIMEOUT' });
  assert.match(heavyFileMessage(slow), /^Đọc file quá 180 giây.*lưu lại rồi nạp lại\.$/);
  assert.equal(heavyFileMessage(new Error('database is locked')), null);
  assert.equal(heavyFileMessage('chuỗi'), null);
});

test('F131 tra cứu file gốc: đọc chữ từng dòng qua worker ra đúng như đọc thẳng, luồng chính không bị chặn', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { IntakeService } = require(path.join(root, 'dist/modules/intake/intake.service'));
  // Bộ tra cứu tìm sheet qua xl/_rels/workbook.xml.rels như file Excel thật
  const zip = new AdmZip(workbook(6000));
  zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="USA" r:id="rId1"/></sheets></workbook>'));
  zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'));
  const file = zip.toBuffer();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-f131-'));
  const storageUri = path.join(dir, 'TEST.xlsx');
  fs.writeFileSync(storageUri, file);
  try {
    const calls = [];
    const spy = { run: (task, ...args) => { calls.push(task); return cpu.run(task, ...args); } };
    const svc = new IntakeService(null, null, null, null, spy);
    svc.getBatchSourceFile = async () => ({ storageUri, sourceFilename: 'TEST.xlsx' });
    let last = Date.now();
    let maxGap = 0;
    const timer = setInterval(() => { const now = Date.now(); maxGap = Math.max(maxGap, now - last); last = now; }, 5);
    const viaWorker = await svc.searchSource('b1', { q: '100' });
    clearInterval(timer);
    assert.deepEqual(calls, ['sourceSheets']);
    const inline = await new IntakeService(null, null, null, null, INLINE_CPU);
    inline.getBatchSourceFile = svc.getBatchSourceFile;
    assert.deepEqual(viaWorker, await inline.searchSource('b1', { q: '100' }));
    assert.ok(viaWorker.total > 0, 'tìm thấy dòng có "100"');
    // Lần sau dùng bản đã đọc, không đọc lại
    await svc.searchSource('b1', { q: '200' });
    assert.deepEqual(calls, ['sourceSheets']);
    assert.ok(maxGap < 100, `luồng chính bị chặn ${maxGap} ms`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('F173: hết việc thì bỏ worker (trả bộ nhớ đọc file lớn), đang còn việc thì giữ; lần sau tạo worker mới vẫn đọc đúng', async () => {
  const svc = new CpuWorkerService();
  const file = workbook(50);
  const both = Promise.all([svc.run('parseWorkbook', file, 'TEST', 'TEST'), svc.run('unreadObjects', file)]);
  const first = svc.worker;
  assert.ok(first);
  const [parsed] = await both;
  assert.ok(parsed.items.length > 0);
  // Hai việc của cùng một file dùng chung một worker; xong cả hai mới bỏ
  assert.equal(svc.worker, null);
  const again = await svc.run('parseWorkbook', file, 'TEST', 'TEST');
  assert.deepEqual(again, parsed);
  assert.equal(svc.worker, null);
  await svc.onModuleDestroy();
});
