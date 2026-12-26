const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { backupDatabase, backupLiveDatabase } = require('../../dist/infrastructure/backup/db-backup');

/** Giải nén một bản sao lưu ra file .db cạnh nó để mở bằng SQLite */
function unpack(file) {
  const out = file.replace(/\.gz$/, '.mo-thu.db');
  fs.writeFileSync(out, zlib.gunzipSync(fs.readFileSync(file)));
  return out;
}

test('sao lưu khi DB đổi (bản nén), giữ đúng số bản kể cả bản cũ chưa nén, không đụng bản đặt tay', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-bak-'));
  const db = path.join(dir, 'k33.db');
  const out = path.join(dir, 'backups');
  assert.equal(await backupDatabase(db, out), null, 'chưa có DB thì không làm gì');

  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'giu_tay.db'), 'x');
  // Bản tự động cũ chưa nén (trước 26/12/2026) và file dở của lần sao lưu bị ngắt
  fs.writeFileSync(path.join(out, 'k33_auto_20251231-000000.db'), 'bản cũ');
  fs.utimesSync(path.join(out, 'k33_auto_20251231-000000.db'), new Date(Date.UTC(2025, 11, 31)), new Date(Date.UTC(2025, 11, 31)));
  fs.writeFileSync(path.join(out, 'k33_auto_20251231-120000.db.tmp'), 'dở');
  fs.writeFileSync(path.join(out, 'k33_auto_20251231-130000.db.gz.part'), 'dở');
  for (let i = 1; i <= 4; i++) {
    fs.writeFileSync(db, `bản ${i}`);
    // Mỗi bản DB sửa ở một ngày khác (đồng hồ file trên Windows thô, hai lần ghi liền nhau có thể cùng giờ)
    const at = new Date(Date.UTC(2026, 0, i, 8));
    fs.utimesSync(db, at, at);
    const file = await backupDatabase(db, out, 2, new Date(Date.UTC(2026, 0, i)));
    assert.ok(file && file.endsWith('.db.gz'));
    assert.equal(zlib.gunzipSync(fs.readFileSync(file)).toString(), `bản ${i}`, 'giải nén ra đúng nội dung DB');
  }
  assert.equal(await backupDatabase(db, out, 2, new Date(Date.UTC(2026, 0, 9))), null, 'không đổi thì không chép thêm');
  // Giờ file thật có phần lẻ dưới ms (đo trên DB 670 MB: bị chép thêm một bản dù không đổi)
  fs.writeFileSync(db, 'bản 5');
  fs.utimesSync(db, Date.UTC(2026, 0, 5, 8) / 1000 + 0.1234567, Date.UTC(2026, 0, 5, 8) / 1000 + 0.1234567);
  assert.ok(await backupDatabase(db, out, 2, new Date(Date.UTC(2026, 0, 5))));
  assert.equal(await backupDatabase(db, out, 2, new Date(Date.UTC(2026, 0, 10))), null, 'giờ lẻ dưới ms: vẫn nhận ra là không đổi');
  assert.deepEqual(fs.readdirSync(out).sort(), ['giu_tay.db', 'k33_auto_20260104-000000.db.gz', 'k33_auto_20260105-000000.db.gz']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('khôi phục lấy lại đúng dữ liệu (bản nén và bản .db cũ), file hỏng thì không đụng tới bản đang dùng', async () => {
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
  const backups = path.join(dir, 'backups');
  await backupDatabase(db, backups, 5, new Date(Date.UTC(2026, 0, 1)));
  // Bản cũ chưa nén vẫn khôi phục được
  fs.copyFileSync(db, path.join(backups, 'k33_auto_20251231-000000.db'));

  const restore = (name) => spawnSync(process.execPath, ['scripts/restore-backup.js', name],
    { cwd: root, env: { ...process.env, K33_DATA_DIR: dir, PORT: '1' }, encoding: 'utf8' });
  fs.writeFileSync(path.join(backups, 'hong.db'), 'không phải database');
  fs.writeFileSync(path.join(backups, 'hong.db.gz'), 'không phải file nén');
  fs.writeFileSync(path.join(backups, 'nen_sai.db.gz'), zlib.gzipSync('nén đúng nhưng không phải database'));
  fs.writeFileSync(db, 'dữ liệu đã hỏng');
  for (const bad of ['hong.db', 'hong.db.gz', 'nen_sai.db.gz']) {
    const r = restore(bad);
    assert.equal(r.status, 1, bad);
    assert.match(r.stderr, /hỏng hoặc không phải database/, bad);
    assert.equal(fs.readFileSync(db, 'utf8'), 'dữ liệu đã hỏng', `${bad}: không đụng bản đang dùng`);
  }

  const done = restore('k33_auto_20260101-000000.db.gz');
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /Đã khôi phục từ k33_auto_20260101-000000\.db\.gz: 0 bảng giá, 0 dòng cước/);
  assert(fs.readFileSync(db).equals(good));
  assert(fs.readdirSync(backups).some((f) => f.startsWith('k33_truoc_khi_khoi_phuc_')));
  assert(!fs.readdirSync(backups).some((f) => f.startsWith('.dang_khoi_phuc_')), 'không để lại file giải nén tạm');

  fs.writeFileSync(db, 'dữ liệu đã hỏng');
  const legacy = restore('k33_auto_20251231-000000.db');
  assert.equal(legacy.status, 0, legacy.stderr);
  assert(fs.readFileSync(db).equals(good));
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
  assert(first && first.endsWith('.db.gz') && fs.statSync(first).size > 0);
  assert.equal(await backupLiveDatabase(run, db, out), null);
  assert.deepEqual(fs.readdirSync(out), [path.basename(first)], 'không để lại file tạm chưa nén');
  const copy = new PrismaClient({ datasources: { db: { url: `file:${unpack(first).replace(/\\/g, '/')}` } } });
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
  assert.equal(await backupDatabase(db, out), null, 'không chép thẳng file .db khi còn phần ghi ở -wal');
  const second = await backupLiveDatabase(run, db, out, 10, new Date(Date.UTC(2026, 0, 2)));
  assert.ok(second, 'thay đổi ở -wal phải tính là có thay đổi');
  const copy = new PrismaClient({ datasources: { db: { url: `file:${unpack(second).replace(/\\/g, '/')}` } } });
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
    assert.equal(await backupDatabase(db, out), null);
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
  assert.ok(await backupDatabase(db, out));
  fs.rmSync(dir, { recursive: true, force: true });
});

// N25: sao lưu tay / trước cập nhật ra bản nén đã kiểm tra, giữ đúng số bản (tính cả bản .db cũ), dọn file dở
test('N25: db-snapshot ra bản .db.gz mở được, giữ đúng số bản, dọn file dở', () => {
  const { execFileSync, spawnSync } = require('node:child_process');
  const { DatabaseSync } = require('node:sqlite');
  const root = path.resolve(__dirname, '../..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k33-snap-'));
  const db = path.join(dir, 'k33_pricing.db');
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8').replace(/url\s*=\s*"[^"]*"/, `url = "file:${db.replace(/\\/g, '/')}"`);
  assert(!schema.includes('data/k33_pricing.db'));
  fs.writeFileSync(path.join(dir, 'schema.prisma'), schema);
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', path.join(dir, 'schema.prisma')], { cwd: root, stdio: 'ignore' });
  const live = new DatabaseSync(db);
  live.exec("INSERT INTO app_settings (key, value, updated_at) VALUES ('thu-snap', 'TEST', CURRENT_TIMESTAMP)");
  live.close();

  const out = path.join(dir, 'backups');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'k33_tay_20251231-000000.db'), 'bản tay cũ chưa nén');
  fs.writeFileSync(path.join(out, 'k33_tay_20251231-120000.db.tmp'), 'dở');
  fs.writeFileSync(path.join(out, 'k33_auto_20251231-000000.db'), 'bản khác tiền tố');
  const snap = () => spawnSync(process.execPath, [path.join(root, 'scripts/db-snapshot.js'), 'k33_tay', '2'], { env: { ...process.env, K33_DATA_DIR: dir }, encoding: 'utf8' });
  const made = [];
  for (let i = 0; i < 2; i++) {
    const r = snap();
    assert.equal(r.status, 0, r.stderr);
    const name = /Đã sao lưu DB: (\S+)/.exec(r.stdout)?.[1];
    assert.ok(name && name.endsWith('.db.gz'), r.stdout);
    made.push(name);
    if (i === 0) execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 1100)']); // tên file theo giây
  }
  const copy = new DatabaseSync(unpack(path.join(out, made[1])), { readOnly: true });
  assert.equal(copy.prepare("SELECT value FROM app_settings WHERE key = 'thu-snap'").get().value, 'TEST');
  assert.equal(Object.values(copy.prepare('PRAGMA integrity_check').get())[0], 'ok');
  copy.close();
  const left = fs.readdirSync(out).filter((f) => !f.endsWith('.mo-thu.db')).sort();
  assert.deepEqual(left, ['k33_auto_20251231-000000.db', ...made].sort(), 'giữ 2 bản tay mới nhất, bản tay cũ chưa nén bị xoay vòng, file dở bị dọn, bản khác tiền tố giữ nguyên');
  fs.rmSync(dir, { recursive: true, force: true });
});
