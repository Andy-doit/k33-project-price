const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PrismaService } = require('../../dist/infrastructure/prisma/prisma.service');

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
