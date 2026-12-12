const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
const { extractHorizontalBands } = require('../../src/modules/parser/strategies/excel/horizontal-bands');

const gridOf = (rows) => Object.fromEntries(Object.entries(rows).map(([row, cells]) => [row,
  Object.fromEntries(Object.entries(cells).map(([col, val]) => [col, { val, ref: `R${row}C${col}` }]))]));
const read = (rows) => extractHorizontalBands(gridOf(rows), 'SEA', 0, 'P', 'P');
const brief = (items) => items.map((i) => [i.cellAddress, i.weightFrom, i.weightTo, i.rateUnit, i.baseRate, i.currency, i.destZone]);

test('bảng ngang có đơn vị ở ô bên trái, tiêu đề gộp ô', () => {
  const items = read({
    1: { 2: 'SEA Priority' },
    2: { 2: 'KG', 3: '+20kg', 4: '+50kg', 7: '+100kg' },
    3: { 2: 'VND/KG', 3: '40,000', 4: '33000', 7: '30,000' },
  });
  assert.deepEqual(brief(items), [
    ['R3C3', 20, 49.99, 'PER_KG', 40000, 'VND', 'ALL'],
    ['R3C4', 50, 99.99, 'PER_KG', 33000, 'VND', 'ALL'],
    ['R3C7', 100, 9999, 'PER_KG', 30000, 'VND', 'ALL'],
  ]);
  assert.match(items[0].serviceName, /SEA Priority/);
});

test('hàng giá ngay dưới tiêu đề không có tên zone nhưng ô giá ghi /KG', () => {
  const items = read({
    1: { 2: 'Đơn giá VND / Kg' },
    2: { 2: '21KG-99KG', 3: '100KG-299KG', 4: '500KG++' },
    3: { 2: '78,000/KG', 3: '71,000/KG', 4: '66,000/KG' },
  });
  assert.deepEqual(brief(items).map((r) => [r[1], r[2], r[4]]), [[21, 99, 78000], [100, 299, 71000], [500, 9999, 66000]]);
});

test('cước theo khối', () => {
  const items = read({
    1: { 2: '1 - 2.9 Khối', 5: '3 - 4.9 Khối', 8: '>10 khối' },
    2: { 1: 'USD', 2: '165.00USD/Khối', 5: '165.00USD/Khối', 8: '145.00USD/Khối' },
  });
  assert.deepEqual(brief(items).map((r) => [r[1], r[3], r[4], r[5]]), [[1, 'PER_CBM', 165, 'USD'], [3, 'PER_CBM', 165, 'USD'], [10, 'PER_CBM', 145, 'USD']]);
});

test('bảng không ghi đơn vị theo kg thì không đoán', () => {
  assert.equal(read({ 1: { 2: '21KG-99KG', 3: '100KG+' }, 2: { 1: 'Zone 1', 2: '500000', 3: '700000' } }).length, 0);
});

test('bảng trucking đứng cạnh bảng dọc: mức cân lấy từ tiêu đề ngang, nhãn có ghi chú "Min"', () => {
  const items = read({
    1: { 9: 'CƯỚC VẬN CHUYỂN - ĐƠN GIÁ /KG' },
    2: { 1: 'WEIGHT', 9: '100-299KgMin 100kg, Vd : Pallet 80kg vẫn tính 100kg', 10: '300-2000KG', 11: 'Dưới 250KG' },
    3: { 1: '21-44', 8: 'Trên toàn lãnh thổ Vancouver (Main area): Vancouver, Delta, Richmond, Surrey, Burnaby', 9: '65000', 10: '60000', 11: '250 C$' },
  });
  assert.deepEqual(brief(items).map((r) => [r[0], r[1], r[2], r[4]]), [['R3C9', 100, 299, 65000], ['R3C10', 300, 2000, 60000]]);
});

test('mức cân ghi theo gam', () => {
  const { parseWeightToken } = require('../../src/modules/parser/strategies/excel/cells');
  const range = (v) => { const w = parseWeightToken(v); return w && [w.from, w.to]; };
  assert.deepEqual(range('0-500g'), [0.01, 0.5]);
  assert.deepEqual(range('501g-1kg'), [0.501, 1]);
  assert.deepEqual(range('1.01-3kg'), [1.01, 3]);
});
