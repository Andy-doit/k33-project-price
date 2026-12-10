const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { backupDatabase } = require('../../dist/infrastructure/backup/db-backup');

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
