const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { distinguishColumns } = require('../../src/modules/parser/strategies/excel/column-labels');
const { extractHorizontalBands } = require('../../src/modules/parser/strategies/excel/horizontal-bands');

const gridOf = (rows) =>
  Object.fromEntries(
    Object.entries(rows).map(([row, cells]) => [row, Object.fromEntries(Object.entries(cells).map(([col, val]) => [col, { val, ref: `${col}:${row}` }]))]),
  );
const item = (colIndex, rowIndex, baseRate, destZone = 'TOLL · 2') => ({
  sheetName: 'S', destZone, colIndex, rowIndex, baseRate, weightFrom: rowIndex, weightTo: rowIndex, rateUnit: 'PER_KG',
});

test('hai cột trùng tên được đặt theo chỗ tiêu đề khác nhau, kể cả dòng xa tiêu đề', () => {
  const grid = gridOf({ 6: { 2: 'Giao bằng Toll (Hàng nộp tại VP HCM)', 3: 'Giao bằng Toll (Hàng nộp tại VP HAN)' } });
  const items = [item(2, 7, 100), item(3, 7, 90), { ...item(2, 30, 80), sectionChannel: 'B' }, { ...item(3, 30, 70), sectionChannel: 'B' }];
  distinguishColumns(grid, {}, items);
  assert.deepEqual(items.map((i) => i.destZone), ['VP HCM · TOLL · 2', 'VP HAN · TOLL · 2', 'VP HCM · TOLL · 2', 'VP HAN · TOLL · 2'].map((z) => `tại ${z}`));
});

test('không có tiêu đề nào phân biệt thì ghi chữ cột', () => {
  const items = [item(2, 7, 100), item(3, 7, 90)];
  distinguishColumns({}, {}, items);
  assert.deepEqual(items.map((i) => i.destZone), ['Cột B · TOLL · 2', 'Cột C · TOLL · 2']);
});

test('hai bảng ngang cạnh nhau không dùng chung tên zone', () => {
  const grid = gridOf({
    1: { 2: 'Giá mỗi KG - hàng thường', 5: 'Giá mỗi KG - hàng khó' },
    2: { 2: '100KG-499KG', 3: '50KG-99KG', 5: '100KG-499KG', 6: '50KG-99KG' },
    3: { 1: 'Zone 2', 2: '76000', 3: '78000', 5: '94000', 6: '96000' },
  });
  const zones = new Set(extractHorizontalBands(grid, 'S', 0, 'P', 'Đại lý').map((i) => i.destZone));
  assert.equal(zones.size, 2);
  assert.ok([...zones].every((z) => z.startsWith('Zone 2 · ')), [...zones].join(' | '));
});

test('đầu thư (tên công ty, địa chỉ, hotline) không phải tiêu đề cột', () => {
  const { isLetterhead } = require('../../src/modules/parser/strategies/excel/cells');
  for (const text of ['CÔNG TY TNHH CYL EXPRESS & LOGISTICS', 'ĐC: 25/29A Cửu Long', 'Hotline: (+84) 90909 2170']) assert.equal(isLetterhead(text), true, text);
  for (const text of ['AUCKLAND (5-7 Days)', 'GIÁ UPS US DIM :5500', 'Vùng 1', 'VP HCM và HN']) assert.equal(isLetterhead(text), false, text);
});
