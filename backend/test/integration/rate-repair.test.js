const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true });
const { repairRateItems } = require('../../src/modules/parser/strategies/excel/rate-repair');

const item = (cellAddress, rowIndex, colIndex, weightFrom, weightTo, destZone, extra = {}) => ({
  cellAddress, rowIndex, colIndex, weightFrom, weightTo, destZone,
  serviceCode: `S_${destZone}_${colIndex}`, serviceName: destZone, regionCode: 'AU', currency: 'VND', ...extra,
});
const gridOf = (rows) => Object.fromEntries(Object.entries(rows).map(([row, cells]) => [row,
  Object.fromEntries(Object.entries(cells).map(([col, val]) => [col, { val, ref: `R${row}C${col}` }]))]));

test('dòng phụ phí, ô tính thể tích, bảng phụ cạnh bên không thành giá cước; ghi chú ở xa không làm mất giá', () => {
  const grid = gridOf({
    4: { 0: 'Phụ phí giao hàng', 1: '8', 2: '12' },
    5: { 1: 'Gross Weight (Kg):', 2: '10', 5: '2' },
    6: { 0: 'Phụ phí phát sinh, xem thêm bên dưới', 7: '75', 8: '58242' },
  });
  const { items, rejected } = repairRateItems(grid, [
    item('C4', 4, 2, 8, 8, 'Austria'),
    item('F5', 5, 5, 10, 10, 'Zone'),
    item('I6', 6, 8, 75, 75, 'Ireland'),
    item('I7', 7, 8, 21, 44, 'METRO 187.000 VND/kg'),
  ]);
  assert.deepEqual(items.map((i) => i.cellAddress), ['I6']);
  assert.deepEqual(rejected.sort(), ['C4', 'F5', 'I7']);
});

test('mức nặng nối tiếp không có tiêu đề dùng lại tên tuyến phía trên; ô số lạc bị loại', () => {
  const { items, rejected } = repairRateItems({}, [
    item('B43', 43, 1, 20, 20, 'Zone 1'),
    item('B45', 45, 1, 21, 9999, 'Cột B · gửi từ TP.HCM'),
    item('B49', 45, 2, 21, 99999, 'CƯỚC 1KG'),
    item('C43', 43, 2, 20, 20, 'Saver'),
    item('R18', 18, 17, 1, 1, 'Cột R'),
  ]);
  const b45 = items.find((i) => i.cellAddress === 'B45');
  assert.equal(b45.destZone, 'Zone 1');
  assert.equal(b45.serviceCode, 'S_Zone 1_1');
  assert.equal(items.find((i) => i.cellAddress === 'B49').destZone, 'Saver');
  assert.deepEqual(rejected, ['R18']);
});

test('dòng "100" ngay dưới "45 - 100" với số cỡ giá mỗi kg là mức từ 100kg theo kg', () => {
  const { items } = repairRateItems({}, [
    item('B51', 51, 1, 45, 100, 'Zone', { rateUnit: 'PER_KG', baseRate: 208000 }),
    item('B52', 52, 1, 100, 100, 'Zone', { rateUnit: 'PER_SHIPMENT', baseRate: 206000 }),
    item('B60', 60, 1, 120, 120, 'Zone', { rateUnit: 'PER_SHIPMENT', baseRate: 9000000 }),
  ]);
  const b52 = items.find((i) => i.cellAddress === 'B52');
  assert.equal(b52.rateUnit, 'PER_KG');
  assert.equal(b52.weightTo, 99999);
  assert.equal(items.find((i) => i.cellAddress === 'B60').rateUnit, 'PER_SHIPMENT');
});

test('đơn vị giá: trọn lô đứng trên mức "/kg", mức mỗi kg vô lý bị giữ, dòng cuối cỡ giá một kg', () => {
  const kg = (cell, row, from, to, rate, raw, unit = 'PER_KG', zone = 'Z') =>
    item(cell, row, 1, from, to, zone, { rateUnit: unit, baseRate: rate, rawValue: raw });
  const written = repairRateItems({}, [
    kg('B8', 8, 3.1, 4, 900000, '900.000đ'),
    kg('B9', 9, 5, 10, 150000, '150.000đ/kg'),
  ]).items;
  assert.equal(written[0].rateUnit, 'PER_SHIPMENT');

  const unclear = repairRateItems({}, [
    kg('B11', 11, 4, 10, 1000000, '1000000'),
    kg('B12', 12, 11, 20, 120000, '120000'),
  ]);
  assert.deepEqual(unclear.rejected, ['B11']);

  const last = repairRateItems({}, [
    kg('C47', 47, 20, 20, 1800000, '1800000', 'PER_SHIPMENT'),
    kg('C48', 48, 21, 21, 106000, '106000', 'PER_SHIPMENT'),
  ]).items;
  assert.equal(last[1].rateUnit, 'PER_KG');
  assert.equal(last[1].weightTo, 99999);
});

test('bảng phí giao lại dưới tiêu đề "Phụ phí giao hàng lại" không thành giá cước', () => {
  const grid = gridOf({ 113: { 0: '* Phụ phí giao hàng lại , Return của Australia Post' }, 118: { 1: '0,5-5Kg', 2: 'AUD 8' } });
  const { items, rejected } = repairRateItems(grid, [item('C118', 118, 2, 0.5, 5, 'Zone 1')]);
  assert.equal(items.length, 0);
  assert.deepEqual(rejected, ['C118']);
});

test('bậc "< N kg" với số tiền tăng dần là phí trọn gói, không nhân theo kg', () => {
  const grid = gridOf({ 1: { 4: '< 250Kg', 5: '590' }, 2: { 4: '< 500Kg', 5: '1090' }, 3: { 4: '< 750Kg', 5: '1590' } });
  const tier = (cell, row, rate) => item(cell, row, 5, 0.1, 250, 'Zone', { baseRate: rate, rateUnit: 'PER_KG' });
  const { items } = repairRateItems(grid, [tier('F1', 1, 590), tier('F2', 2, 1090), tier('F3', 3, 1590)]);
  assert.deepEqual(items.map((i) => i.rateUnit), ['PER_SHIPMENT', 'PER_SHIPMENT', 'PER_SHIPMENT']);
});

test('mức "dưới 3kg" trọn lô không lọt thành giá mỗi kg khi ô nặng hơn ngay sau cũng đã bị giữ', () => {
  const kg = (cell, row, from, to, rate) => item(cell, row, 1, from, to, 'Z', { rateUnit: 'PER_KG', baseRate: rate, rawValue: String(rate) });
  const { items, rejected } = repairRateItems({}, [
    kg('B10', 10, 0.1, 3, 850000),
    kg('B11', 11, 4, 10, 1000000),
    kg('B12', 12, 11, 20, 120000),
  ]);
  assert.deepEqual(items.map((i) => i.cellAddress), ['B12']);
  assert.deepEqual(rejected.sort(), ['B10', 'B11']);
});

test('cột giá ghi điều kiện cân mỗi kiện chỉ báo giá cho kiện đúng mức đó', () => {
  const { packageConditionBlock } = require('../../src/domain/file-limits');
  const pallet = 'Hàng Pallet nặng >90.0kg/ kiện';
  assert.ok(packageConditionBlock(pallet, 60));
  assert.ok(packageConditionBlock(pallet, 90));
  assert.ok(packageConditionBlock(pallet, 200, 4));
  assert.equal(packageConditionBlock(pallet, 120), null);
  assert.equal(packageConditionBlock(pallet, 200, 2), null);
  assert.ok(packageConditionBlock('TOLL · 21-30kg /Kiện - Delivery by Toll', 100, 2));
  assert.equal(packageConditionBlock('TOLL · 21-30kg /Kiện - Delivery by Toll', 100, 4), null);
  assert.equal(packageConditionBlock('FREIGHT (>70KG/KIỆN)', 71), null);
  assert.equal(packageConditionBlock('Zone 1 · Hàng thường', 5), null);
});
