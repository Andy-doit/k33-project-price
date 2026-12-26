// Chạy node:sqlite ở một tiến trình riêng cho test ingest-lock.
// Hai bản SQLite trong cùng một tiến trình (của Prisma và của Node) dùng chung một file DB thì trên Linux,
// khi một bên đóng file, khoá POSIX của bên kia cũng mất; hai bên ghi chồng nhau làm hỏng DB
// ("database disk image is malformed", xem sqlite.org/howtocorrupt.html mục 2.2). Windows khoá theo từng handle nên không bị.
// Cách dùng: fork(file, [dbFile, mode, ...args]); tin nhắn gửi về là { type, ... }.
const { DatabaseSync } = require('node:sqlite');

const [dbFile, mode, ...args] = process.argv.slice(2);
const send = (m) => process.send && process.send(m);

if (mode === 'probe') {
  // Thử lấy khoá ghi (không chờ) mỗi ~15 ms; báo lần đầu thấy bị giữ, cuối cùng trả các khoảng liền bị giữ (ms)
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 0');
  const spans = [];
  let heldSince = null;
  let told = false;
  const timer = setInterval(() => {
    const now = Date.now();
    try {
      db.exec('BEGIN IMMEDIATE');
      db.exec('ROLLBACK');
      if (heldSince !== null) spans.push(now - heldSince);
      heldSince = null;
    } catch (e) {
      if (!/locked|busy/i.test(e.message)) throw e;
      if (heldSince === null) heldSince = now;
      if (!told) {
        told = true;
        send({ type: 'held' });
      }
    }
  }, 15);
  process.on('message', (m) => {
    if (m !== 'stop') return;
    clearInterval(timer);
    if (heldSince !== null) spans.push(Date.now() - heldSince);
    db.close();
    send({ type: 'spans', spans });
    process.disconnect();
  });
  send({ type: 'ready' });
} else if (mode === 'insert-rows') {
  // Thêm dòng sheet TEST cho một phiếu nhận (như file thật có danh sách mã ZIP dài)
  const [receiptId, count] = args;
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 10000');
  db.exec('BEGIN');
  const ins = db.prepare('INSERT INTO sheet_rows (receipt_id, sheet_name, row_index, cells_json, country, low_code, high_code) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < Number(count); i++) ins.run(receiptId, 'TEST ZIP', i + 1, JSON.stringify(['TEST', String(10000 + i), i]), 'TEST', String(10000 + i), null);
  db.exec('COMMIT');
  db.close();
  send({ type: 'done' });
  process.disconnect();
} else if (mode === 'watch') {
  // Chờ bản chép mới của file xuất hiện; lần đầu thấy thì đếm phụ phí, dòng sheet, giá của bản đó
  const [filename, srcBatchId] = args;
  const reader = new DatabaseSync(dbFile, { readOnly: true });
  let stopped = false;
  const finish = (value) => {
    if (stopped) return;
    stopped = true;
    reader.close();
    send({ type: 'seen', value });
    process.disconnect();
  };
  process.on('message', (m) => m === 'stop' && finish(null));
  const tick = () => {
    if (stopped) return;
    const b = reader.prepare('SELECT b.id, b.receipt_id AS r FROM candidate_batches b JOIN source_receipts s ON s.id = b.receipt_id WHERE s.source_filename = ? AND b.id <> ?').get(filename, srcBatchId);
    if (b) {
      return finish({
        rules: reader.prepare('SELECT COUNT(*) AS n FROM surcharge_rules WHERE receipt_id = ?').get(b.r).n,
        rows: reader.prepare('SELECT COUNT(*) AS n FROM sheet_rows WHERE receipt_id = ?').get(b.r).n,
        items: reader.prepare('SELECT COUNT(*) AS n FROM candidate_items WHERE batch_id = ?').get(b.id).n,
      });
    }
    setTimeout(tick, 5);
  };
  send({ type: 'ready' });
  tick();
} else {
  throw new Error(`sqlite-child: không biết chế độ ${mode}`);
}
