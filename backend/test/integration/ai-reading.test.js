// Phần gửi cho AI: ghi chú dài phải gửi nguyên văn, chỗ hệ thống bỏ bớt phải đánh dấu, sheet dài chia phần không bỏ dòng.
// Chạy trên bản build (dist), không gọi mạng ngoài. Nội dung ô là chữ giả.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'],
} });
require('reflect-metadata');
const dist = (p) => require(path.join(root, 'dist', p));
const { buildSheetDigest, buildCompactZoneMetaDigest, TEXT_CELL_CAP } = dist('modules/parser/strategies/excel/sheet-digest');
const { splitDigest, mergeSheetInsights } = dist('infrastructure/ai-gateway/ai-gateway.service');
const { coverageText, aiReadFully } = dist('modules/skill/lib/qa-log');

const col = (i) => String.fromCharCode(65 + i);
function grid(rows) {
  const g = {};
  rows.forEach((cells, r) => {
    g[r + 1] = {};
    cells.forEach((val, c) => { if (val !== null) g[r + 1][c] = { val: String(val), ref: `${col(c)}${r + 1}` }; });
  });
  return g;
}

// Ghi chú 230 ký tự: số tiền nằm ở cuối, sau ký tự 190 (trước đây bị cắt mất)
const LONG_NOTE = `${'Đơn hàng giao không thành công phải hoàn về kho vì địa chỉ sai, người nhận từ chối nhận hàng hoặc không liên lạc được, '.repeat(2)}thu thêm phí hoàn về kho là 450.000 VND /1 kiện`;

test('sheet giá: ghi chú dài gửi nguyên văn, mọi dòng có chữ đều gửi, dòng chỉ có số thì gửi đầu cuối và nói rõ đã bỏ', () => {
  const rows = [['ZONE', 'KG', 'GIÁ']];
  for (let i = 0; i < 100; i++) rows.push(['Z1', 0.5 * (i + 1), 100000 + i]);
  rows.push([LONG_NOTE]);
  rows.push(['Lưu ý: giá chưa gồm VAT']);
  const d = buildSheetDigest(grid(rows), 0, 'AIR X', 100, 0, true);
  const text = d.sampleRowsText.join('\n');
  assert.ok(text.includes('450.000 VND /1 kiện'), 'số tiền cuối ghi chú phải tới được AI');
  assert.ok(text.includes('chưa gồm VAT'));
  assert.match(text, /hệ thống rút gọn: không gửi \d+ dòng chỉ có số/);
  assert.match(text, /KHÔNG phải file bị cắt/);
  assert.equal(d.coverage.noteRowsSent, d.coverage.noteRowsTotal);
  assert.equal(d.coverage.cutCells, 0);
  assert.equal(d.coverage.rowsTotal, 103);
  assert.ok(d.coverage.rowsSent < 40, 'không gửi cả 100 dòng số');
  assert.equal(aiReadFully({ ...d.coverage, sheet: 'AIR X', compacted: false, failed: false }), true);
});

test('ô chữ quá dài: rút gọn có đánh dấu, và báo là AI đọc chưa đủ', () => {
  const huge = 'chính sách '.repeat(400);
  const d = buildSheetDigest(grid([['Điều khoản'], [huge]]), 0, 'CHÍNH SÁCH', 0, 0, true);
  assert.match(d.sampleRowsText.join('\n'), /hệ thống rút gọn ô này, còn \d+ ký tự — không phải file bị cắt/);
  assert.ok(huge.trim().length > TEXT_CELL_CAP);
  assert.equal(d.coverage.cutCells, 1);
  const c = { ...d.coverage, sheet: 'CHÍNH SÁCH', compacted: false, failed: false };
  assert.equal(aiReadFully(c), false);
  assert.match(coverageText(c), /1 ô chữ quá dài bị rút gọn/);
});

test('sheet chính sách: gửi đủ mọi dòng, không chọn mẫu', () => {
  const rows = Array.from({ length: 150 }, (_, i) => [`${i + 1}. Điều khoản số ${i + 1}`]);
  const d = buildSheetDigest(grid(rows), 0, 'CHÍNH SÁCH', 0, 0, true);
  assert.equal(d.coverage.rowsSent, 150);
  assert.ok(d.sampleRowsText.join('\n').includes('150. Điều khoản số 150'));
});

test('sheet vùng nhỏ (53 dòng) gửi đủ; sheet ZIP lớn gửi mẫu và nói rõ', () => {
  const small = buildCompactZoneMetaDigest(grid(Array.from({ length: 53 }, (_, i) => [`Nước ${i + 1}`, `Zone ${i % 5}`])), 0, 'Zone', 0);
  assert.deepEqual([small.coverage.rowsSent, small.coverage.rowsTotal], [53, 53]);
  const big = buildCompactZoneMetaDigest(grid(Array.from({ length: 3000 }, (_, i) => [String(10000 + i), 'REMOTE'])), 0, 'Remote US', 3);
  assert.equal(big.coverage.rowsTotal, 3000);
  assert.ok(big.coverage.rowsSent < 60);
  assert.match(big.sampleRowsText.at(-1), /chỉ gửi \d+ dòng .* KHÔNG phải file bị cắt/);
  assert.match(coverageText({ ...big.coverage, sheet: 'Remote US', compacted: false, failed: false }), /dòng mẫu/);
});

test('sheet dài chia nhiều phần: không mất dòng nào, mỗi phần ghi rõ là phần mấy', () => {
  const rows = Array.from({ length: 300 }, (_, i) => `R${i + 1} | A${i + 1}:Ghi chú số ${i + 1} ${'x'.repeat(80)}`);
  const parts = splitDigest({ sheetIndex: 0, sheetName: 'DÀI', extractedItemsCount: 0, extractedRulesCount: 0, sampleRowsText: rows }, 9000);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.sampleRowsText.join('\n').length <= 9000 + 300);
  assert.match(parts[0].sampleRowsText[0], new RegExp(`Phần 1/${parts.length} .*Không phải file bị cắt`));
  const back = parts.flatMap((p) => p.sampleRowsText.slice(1));
  assert.deepEqual(back, rows);
});

test('gộp kết quả các phần của một sheet: lấy giá trị đã biết, nối quy tắc, không lặp', () => {
  const base = { sheet_name: 'DÀI', sheet_role: 'GUIDE_OR_META', carrier_detected: 'UNKNOWN', direction: 'UNKNOWN', fuel_status: 'UNKNOWN', vat_status: 'UNKNOWN', vat_percent: null, dim_divisor_hint: null, effective_date_hint: null, missed_table_alert: null, extracted_rules: [], ai_notes: '' };
  const rule = (name) => ({ rule_category: 'CONDITION_NOTE', charge_scope: 'SHIPMENT_CONDITIONAL', name_vi: name, amount: 450000, unit: 'PER_SHIPMENT', currency: 'VND', target_region: 'ALL', source_cell_or_row: 'A9', condition_summary: '' });
  const [m] = mergeSheetInsights([
    { ...base, ai_notes: 'phần 1', extracted_rules: [rule('Phí hoàn kho')] },
    { ...base, sheet_name: 'dài ', vat_status: 'EXCL', vat_percent: 8, ai_notes: 'phần 2', extracted_rules: [rule('Phí hoàn kho'), rule('Phí đổi địa chỉ')] },
  ]);
  assert.equal(m.vat_status, 'EXCL');
  assert.equal(m.vat_percent, 8);
  assert.deepEqual(m.extracted_rules.map((r) => r.name_vi), ['Phí hoàn kho', 'Phí đổi địa chỉ']);
  assert.equal(m.ai_notes, 'phần 1 · phần 2');
});

test('lần thử lại chỉ gửi bản rút gọn: nói thẳng là AI đọc chưa đủ', () => {
  const c = { sheet: 'X', rowsTotal: 50, rowsSent: 50, noteRowsTotal: 40, noteRowsSent: 40, cutCells: 0, compacted: true, failed: false };
  assert.equal(aiReadFully(c), false);
  assert.match(coverageText(c), /CHƯA ĐỦ/);
});
