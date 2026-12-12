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
