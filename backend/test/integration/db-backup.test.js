const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { backupDatabase, backupLiveDatabase } = require('../../dist/infrastructure/backup/db-backup');

test('sao lưu khi DB đổi, giữ đúng số bản, không đụng bản đặt tay', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-bak-'));
  const db = path.join(dir, 'k33.db');
  const out = path.join(dir, 'backups');
  assert.equal(backupDatabase(db, out), null, 'chưa có DB thì không làm gì');

  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'giu_tay.db'), 'x');
  for (let i = 1; i <= 4; i++) {
    fs.writeFileSync(db, `bản ${i}`);
    assert.ok(backupDatabase(db, out, 2, new Date(Date.UTC(2026, 0, i))));
  }
  assert.equal(backupDatabase(db, out, 2, new Date(Date.UTC(2026, 0, 9))), null, 'không đổi thì không chép thêm');
  assert.deepEqual(fs.readdirSync(out).sort(), ['giu_tay.db', 'k33_auto_20260103-000000.db', 'k33_auto_20260104-000000.db']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('khôi phục lấy lại đúng dữ liệu, file hỏng thì không đụng tới bản đang dùng', () => {
  const { execFileSync, spawnSync } = require('node:child_process');
  const root = path.resolve(__dirname, '../..');
  // Mọi thứ nằm trong thư mục tạm: script được trỏ sang đó bằng K33_DATA_DIR
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-restore-'));
  const db = path.join(dir, 'k33_pricing.db');
  // schema.prisma ghi cứng đường dẫn database thật: phải dùng bản sao trỏ vào thư mục tạm
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8')
    .replace(/url\s*=\s*"[^"]*"/, `url = "file:${db.replace(/\\/g, '/')}"`);
  assert(!schema.includes('data/k33_pricing.db'));
  const schemaPath = path.join(dir, 'schema.prisma');
  fs.writeFileSync(schemaPath, schema);
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath],
    { cwd: root, stdio: 'ignore' });
  const good = fs.readFileSync(db);
  backupDatabase(db, path.join(dir, 'backups'), 5, new Date(Date.UTC(2026, 0, 1)));

  const restore = (name) => spawnSync(process.execPath, ['scripts/restore-backup.js', name],
    { cwd: root, env: { ...process.env, K33_DATA_DIR: dir, PORT: '1' }, encoding: 'utf8' });
  fs.writeFileSync(path.join(dir, 'backups', 'hong.db'), 'không phải database');
  fs.writeFileSync(db, 'dữ liệu đã hỏng');
  assert.equal(restore('hong.db').status, 1);
  assert.equal(fs.readFileSync(db, 'utf8'), 'dữ liệu đã hỏng');

  const done = restore('k33_auto_20260101-000000.db');
  assert.equal(done.status, 0, done.stderr);
  assert(fs.readFileSync(db).equals(good));
  assert(fs.readdirSync(path.join(dir, 'backups')).some((f) => f.startsWith('k33_truoc_khi_khoi_phuc_')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sao lưu khi đang mở database: ra bản dùng được, chưa đổi thì không chép thêm', async () => {
  const { execFileSync } = require('node:child_process');
  const { PrismaClient } = require('@prisma/client');
  const root = path.resolve(__dirname, '../..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-live-'));
  const db = path.join(dir, 'k33_pricing.db');
  const url = `file:${db.replace(/\\/g, '/')}`;
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace(/url\s*=\s*"[^"]*"/, `url = "${url}"`);
  assert(!schema.includes('data/k33_pricing.db'), 'phải trỏ sang database tạm trước khi db push');
  fs.writeFileSync(path.join(dir, 'schema.prisma'), schema);
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(dir, 'schema.prisma')],
    { cwd: root, stdio: 'ignore' });

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const run = (sql) => prisma.$executeRawUnsafe(sql);
  const out = path.join(dir, 'backups');
  const first = await backupLiveDatabase(run, db, out);
  assert(first && fs.statSync(first).size > 0);
  assert.equal(await backupLiveDatabase(run, db, out), null);
  const copy = new PrismaClient({ datasources: { db: { url: `file:${first.replace(/\\/g, '/')}` } } });
  assert.equal(await copy.candidateBatch.count(), 0);
  await copy.$disconnect();
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('chế độ WAL: thay đổi còn ở file -wal vẫn được sao lưu, không chép thiếu file .db', async () => {
  const { execFileSync } = require('node:child_process');
  const { PrismaClient } = require('@prisma/client');
  const root = path.resolve(__dirname, '../..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-wal-'));
  const db = path.join(dir, 'k33_pricing.db');
  const url = `file:${db.replace(/\\/g, '/')}`;
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace(/url\s*=\s*"[^"]*"/, `url = "${url}"`);
  fs.writeFileSync(path.join(dir, 'schema.prisma'), schema);
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(dir, 'schema.prisma')], { cwd: root, stdio: 'ignore' });

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  const run = (sql) => prisma.$executeRawUnsafe(sql);
  const out = path.join(dir, 'backups');
  assert.ok(await backupLiveDatabase(run, db, out, 10, new Date(Date.UTC(2026, 0, 1))));
  await new Promise((r) => setTimeout(r, 50));
  await prisma.appSetting.create({ data: { key: 'thu-wal', value: '1' } });
  assert.ok(fs.statSync(`${db}-wal`).size > 0, 'ghi mới nằm ở file -wal');
  assert.equal(backupDatabase(db, out), null, 'không chép thẳng file .db khi còn phần ghi ở -wal');
  const second = await backupLiveDatabase(run, db, out, 10, new Date(Date.UTC(2026, 0, 2)));
  assert.ok(second, 'thay đổi ở -wal phải tính là có thay đổi');
  const copy = new PrismaClient({ datasources: { db: { url: `file:${second.replace(/\\/g, '/')}` } } });
  assert.equal((await copy.appSetting.findUnique({ where: { key: 'thu-wal' } }))?.value, '1');
  await copy.$disconnect();
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

// F185: mỗi bản sao lưu bằng cỡ cả DB; ổ đĩa đầy thì chính DB không ghi được. Thiếu chỗ thì không sao lưu, báo lý do.
test('F185: ổ đĩa không đủ chỗ thì không sao lưu, báo lý do, không tạo file', async () => {
  const { spawnSync } = require('node:child_process');
  const root = path.resolve(__dirname, '../..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-full-'));
  const db = path.join(dir, 'k33_pricing.db');
  fs.writeFileSync(db, 'bản TEST');
  const out = path.join(dir, 'backups');
  const old = process.env.K33_BACKUP_RESERVE_MB;
  process.env.K33_BACKUP_RESERVE_MB = String(1024 ** 3); // chừa 1 PB: ổ nào cũng thiếu
  try {
    assert.equal(backupDatabase(db, out), null);
    await assert.rejects(
      backupLiveDatabase(async () => { throw new Error('không được gọi tới SQLite'); }, db, out),
      /Ổ đĩa còn .* GB, cần .* GB/,
    );
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/db-snapshot.js'), 'k33_tay', '5'], {
      env: { ...process.env, K33_DATA_DIR: dir },
      encoding: 'utf8',
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Ổ đĩa còn .* GB/);
    assert.deepEqual(fs.readdirSync(out), [], 'không để lại bản sao dở');
  } finally {
    if (old === undefined) delete process.env.K33_BACKUP_RESERVE_MB;
    else process.env.K33_BACKUP_RESERVE_MB = old;
  }
  // Đủ chỗ (mặc định chừa 1 GB) thì sao lưu như cũ
  assert.ok(backupDatabase(db, out));
  fs.rmSync(dir, { recursive: true, force: true });
});
