const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PrismaService } = require('../../dist/infrastructure/prisma/prisma.service');
const { isDbBusy } = require('../../dist/common/filters/all-exceptions.filter');

// BE-6 / be-persist: hai thao tác ghi cùng lúc phải chờ nhau (tới 10 giây) trên MỌI kết nối của pool,
// không chỉ kết nối nhận lệnh PRAGMA lúc khởi động (đo thật: pool mặc định có kết nối chỉ chờ 5 giây).
test('mọi kết nối SQLite trong pool chờ khoá 10 giây, theo URL của bản chạy thật', async () => {
  const root = path.resolve(__dirname, '../..');
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const url = schema.match(/url\s*=\s*"([^"]*)"/)[1];
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
  assert.match(query, /socket_timeout=10\b/, 'URL DB trong schema.prisma phải có socket_timeout=10');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-pool-'));
  fs.writeFileSync(path.join(dir, 'schema.prisma'), schema.replace(/url\s*=\s*"[^"]*"/, `url = "file:./t.db${query}"`));
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(dir, 'schema.prisma')], { stdio: 'pipe' });
  assert.ok(fs.existsSync(path.join(dir, 't.db')), 'tham số kết nối không lọt vào tên file DB');

  const prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(dir, 't.db').replace(/\\/g, '/')}${query}` } } });
  await prisma.onModuleInit();
  try {
    const rows = await Promise.all(Array.from({ length: 40 }, () => prisma.$queryRawUnsafe('PRAGMA busy_timeout')));
    const values = new Set(rows.map((r) => Number(Object.values(r[0])[0])));
    assert.deepEqual([...values], [10000]);
    const mode = await prisma.$queryRawUnsafe('PRAGMA journal_mode');
    assert.equal(String(Object.values(mode[0])[0]).toLowerCase(), 'wal');
  } finally {
    await prisma.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Ranh giới thật: một lượt nạp file lớn giữ khoá ghi (đo được tới ~21 s). Lệnh ghi khác qua model chờ quá busy_timeout
// thì Prisma trả P1008 ("Operations timed out"), không có chữ "locked" → phải được nhận là "DB bận" (503 thử lại), không phải 500.
test('ghi qua model khi DB đang bị giữ khoá: lỗi Prisma thật được nhận là DB bận', async () => {
  const root = path.resolve(__dirname, '../..');
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-busy-'));
  fs.writeFileSync(path.join(dir, 'schema.prisma'), schema.replace(/url\s*=\s*"[^"]*"/, 'url = "file:./t.db"'));
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(dir, 'schema.prisma')], { stdio: 'pipe' });
  // Chờ khoá 1 giây cho test nhanh; bản chạy thật chờ 10 giây, cùng loại lỗi
  const prisma = new PrismaService({ datasources: { db: { url: `file:${path.join(dir, 't.db').replace(/\\/g, '/')}?socket_timeout=1` } } });
  await prisma.onModuleInit();
  try {
    const hold = prisma.$transaction(async (tx) => {
      await tx.appSetting.create({ data: { key: 'TEST-hold', value: '1' } });
      await new Promise((r) => setTimeout(r, 2500));
    }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    const err = await prisma.auditLog.create({ data: { id: 'TEST-a', username: 'TEST', action: 'TEST' } }).then(() => null, (e) => e);
    await hold;
    assert.ok(err, 'lệnh ghi thứ hai phải chờ rồi lỗi vì khoá đang bị giữ');
    assert.equal(isDbBusy(err), true, `lỗi ${err.code}: ${String(err.message).split('\n').filter(Boolean).pop()}`);
  } finally {
    await prisma.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

