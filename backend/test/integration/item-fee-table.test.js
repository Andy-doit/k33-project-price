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
  assert.equal(by['Nước hoa'].surchargeUnit, 'PER_PACKAGE');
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

test('N65: phí Excel ghi "/kiện" hay cột đơn vị "KIỆN" nhân ô Số kiện, không hỏi số món', () => {
  const { extractCommodityBlock } = require('../../src/modules/parser/strategies/excel/commodity-block');
  const { extractFeeScheduleSheet } = require('../../src/modules/parser/strategies/excel/fee-sheets');
  const { detectSurchargeUnit } = require('../../src/modules/parser/strategies/excel/money-detect');
  // Bảng mặt hàng có cột đơn vị tính
  const table = extractItemFeeTable(gridOf({
    1: ['LOẠI HÀNG HÓA', 'PHỤ THU HẢI QUAN', 'LIÊN HỆ', 'ĐƠN VỊ TÍNH'],
    2: ['Hàng cồng kềnh', '200000', '', 'KIỆN'],
    3: ['Đồng hồ', '50000', '', 'Cái'],
  }), 'Phụ Thu HQ', 'P');
  assert.deepEqual(table.map((r) => [r.commodityNameVi, r.surchargeUnit]), [
    ['Hàng cồng kềnh', 'PER_PACKAGE'],
    ['Đồng hồ', 'PER_ITEM'],
  ]);
  // Khối "Phụ thu chi HQ:" dưới bảng giá
  const block = extractCommodityBlock(gridOf({
    1: ['* Phụ thu chi HQ:'],
    2: ['Hàng gỗ', '150,000 VND/kiện'],
    3: ['Tượng nhỏ', '100,000 VND/ tượng'],
    4: ['Yến thô', '300,000 VND/kg'],
  }), 'Nhật', 'P');
  assert.deepEqual(block.map((r) => [r.commodityNameVi, r.surchargeUnit]), [
    ['Hàng gỗ', 'PER_PACKAGE'],
    ['Tượng nhỏ', 'PER_ITEM'],
    ['Yến thô', 'PER_KG'],
  ]);
  // Bảng "TÊN MẶT HÀNG / ĐƠN GIÁ PHỤ THU", có và không có cột đơn vị
  const withUnit = extractFeeScheduleSheet(gridOf({
    1: ['TÊN MẶT HÀNG', 'ĐƠN GIÁ PHỤ THU', 'ĐƠN VỊ'],
    2: ['Hàng cồng kềnh', '200.000', 'KIỆN'],
    3: ['Hàng khai báo', '300.000', 'LÔ'],
  }), 'PHỤ THU', 'P');
  assert.deepEqual(withUnit.map((r) => r.surchargeUnit), ['PER_PACKAGE', 'PER_SHIPMENT']);
  const inCell = extractFeeScheduleSheet(gridOf({
    1: ['TÊN MẶT HÀNG', 'ĐƠN GIÁ PHỤ THU'],
    2: ['Hàng cồng kềnh', '200.000/kiện'],
  }), 'PHỤ THU', 'P');
  assert.deepEqual(inCell.map((r) => r.surchargeUnit), ['PER_PACKAGE']);
  // Câu ghi chú trong bảng giá
  assert.equal(detectSurchargeUnit('Hàng cồng kềnh phụ thu 200.000/kiện'), 'PER_PACKAGE');
  assert.equal(detectSurchargeUnit('Charge 50$ / Kiện'), 'PER_PACKAGE');
  assert.equal(detectSurchargeUnit('30.000/kg/kiện'), 'PER_KG');
  assert.equal(detectSurchargeUnit('Hàng Loa phụ thu 1,500,000/1cái'), 'PER_ITEM');
  assert.equal(detectSurchargeUnit('Phí chứng từ 50.000/lô'), 'PER_SHIPMENT');
});
