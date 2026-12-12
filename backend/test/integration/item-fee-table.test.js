const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
require('tsconfig-paths').register({ baseUrl: root, paths: {
  '@domain/*': ['src/domain/*'], '@modules/*': ['src/modules/*'], '@infrastructure/*': ['src/infrastructure/*'],
} });
const { extractItemFeeTable } = require('../../src/modules/parser/strategies/excel/item-fee-table');

/** rows: { 3: ['STT', 'MẶT HÀNG PHỤ THU', ...] } — cột 0 là A. */
function gridOf(rows) {
  const grid = {};
  for (const [row, cells] of Object.entries(rows)) {
    grid[row] = {};
    cells.forEach((val, col) => {
      if (val !== '') grid[row][col] = { val, ref: `${String.fromCharCode(65 + col)}${row}` };
    });
  }
  return grid;
}

const HEADER = ['STT', 'MẶT HÀNG PHỤ THU', 'PHỤ THU AN NINH', 'PHỤ THU HẢI QUAN', 'NOTE'];

test('bảng mặt hàng: chỉ lấy số khi đúng một mức rõ ràng, còn lại giữ HOLD kèm nguyên văn', () => {
  const rules = extractItemFeeTable(gridOf({
    3: HEADER,
    4: ['C1', 'C2', 'C3', 'C4', 'C5'],
    5: ['1', 'Nước hoa', '500.000 VND/Kiện', '', ''],
    6: ['2', 'Sơn móng', '300 - 700.000 VND/Kiện', '', ''],
    7: ['3', 'Yến', '350.000 VND/Kiện', '10.000 VND/KG', ''],
    8: ['4', 'Loa', 'Check case by case', '', ''],
    9: ['5', 'Gỗ', '', '', ''],
    10: ['6', 'Máy ảnh', '', '200.000 VND/Máy', 'Có pin phụ thu 500.000VND'],
    11: ['Lưu ý: hàng đóng kiện gỗ phụ thu an ninh 200K/kiện'],
  }), 'BẢNG PHỤ THU', 'P');
  const by = Object.fromEntries(rules.map((r) => [r.commodityNameVi, r]));
  assert.equal(rules.length, 7);
  assert.equal(by['Nước hoa'].surchargeAmount, 500000);
  assert.equal(by['Nước hoa'].surchargeUnit, 'PER_ITEM');
  assert.equal(by['Nước hoa'].ruleStatusOverride, 'NEED_REVIEW');
  for (const name of ['Sơn móng', 'Yến', 'Loa', 'Gỗ', 'Máy ảnh', 'Lưu ý phụ thu cuối bảng']) {
    assert.equal(by[name].ruleStatusOverride, 'HOLD', name);
    assert.equal(by[name].surchargeAmount, 0, name);
  }
  assert.match(by['Yến'].notes, /350\.000.*10\.000/);
});

test('cột đơn vị riêng và số trần; bảng đường biển được gắn nhãn', () => {
  const rules = extractItemFeeTable(gridOf({
    1: ['LOẠI HÀNG HÓA', 'PHỤ THU HẢI QUAN', 'LIÊN HỆ', 'ĐƠN VỊ TÍNH'],
    2: ['Phụ Phí HQ đường bay', '', '', ''],
    3: ['Quần áo fake', '30000', '', 'Kg'],
    4: ['Thuốc tàu', '', 'LIÊN HỆ', 'Kg'],
    5: ['Phụ Phí HQ Đường Biển - SEA'],
    6: ['Tên mặt hàng', 'Đơn giá phụ thu'],
    7: ['Sách', '5.000/kg'],
    8: ['Yến thô', '300k/100gram'],
  }), 'Phụ Thu HQ', 'P');
  assert.deepEqual(rules.map((r) => [r.commodityNameVi, r.surchargeAmount, r.surchargeUnit]), [
    ['Quần áo fake', 30000, 'PER_KG'],
    ['Thuốc tàu', 0, 'MANUAL_CHECK_CASE'],
    ['Sách (đường biển)', 5000, 'PER_KG'],
    ['Yến thô (đường biển)', 0, 'MANUAL_CHECK_CASE'],
  ]);
});

test('sheet không có dạng bảng phụ thu thì không đụng tới', () => {
  assert.deepEqual(extractItemFeeTable(gridOf({ 1: ['KG', 'ZONE 1'], 2: ['0.5', '100000'] }), 'BẢNG GIÁ', 'P'), []);
  assert.deepEqual(extractItemFeeTable(gridOf({ 1: ['Phí A', '10.000/kg'] }), 'PHỤ THU', 'P'), []);
});

test('số nhỏ không kèm đơn vị tiền trong câu ghi chú không được thành mức phí', () => {
  const { reviewIfUncertain } = require('../../src/modules/parser/strategies/excel/money-detect');
  const rule = { surchargeAmount: 31.1, surchargeUnit: 'PER_SHIPMENT', currency: 'VND', notes: 'x' };
  const held = reviewIfUncertain(rule, 'Hàng trên 30kg được làm tròn theo từng kg. VD: 31.1kg sẽ tính thành 32kg');
  assert.equal(held.surchargeAmount, 0);
  assert.equal(held.ruleStatusOverride, 'HOLD');
});
