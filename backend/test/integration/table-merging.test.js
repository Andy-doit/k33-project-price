const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { repairRateItems } = require('../../src/modules/parser/strategies/excel/rate-repair');
const { extractCountryZonesFromSheet } = require('../../src/modules/parser/strategies/excel/country-zones');

const row = (rowIndex, weight, destZone, sectionChannel = null) => ({
  colIndex: 2, rowIndex, weightFrom: weight, weightTo: weight, destZone, sectionChannel,
  serviceCode: destZone, serviceName: destZone, regionCode: 'MULTI_ZONE', currency: 'VND',
  rateUnit: 'PER_SHIPMENT', baseRate: rowIndex * 1000, cellAddress: `B${rowIndex}`, rawValue: String(rowIndex * 1000),
});

test('bảng dưới có mức cân quay lại từ đầu không phải phần nối tiếp của bảng trên', () => {
  const items = [
    row(4, 0.5, 'Zone 1', 'Tài liệu'), row(5, 1, 'Zone 1', 'Tài liệu'), row(7, 2, 'Zone 1', 'Tài liệu'),
    row(10, 0.5, 'Cột B', 'Non-Document Rates:'), row(13, 2, 'Cột B', 'Non-Document Rates:'), row(14, 2.5, 'Cột B', 'Non-Document Rates:'),
  ];
  const out = repairRateItems({}, items).items;
  assert.deepEqual(out.filter((i) => i.rowIndex >= 10).map((i) => i.destZone), Array(3).fill('Non-Document Rates · Zone 1'));
});

test('bảng vùng nhúng chỉ lấy cột Zone, mỗi khối theo hãng ghi ở tiêu đề khối', () => {
  const cells = {
    3: { 12: 'Deliver by UPS Standard', 17: 'Deliver by DHL DE' },
    4: { 11: 'Item', 12: 'Countries', 13: 'Code', 14: 'Zone', 15: 'Phụ phí giao hàng', 16: 'Item', 17: 'Countries', 18: 'Code', 19: 'Zone' },
    6: { 11: 'EU', 12: 'Germany', 13: 'DE', 14: '2', 15: '9.5952', 16: 'EU', 17: 'Germany', 18: 'DE', 19: '1' },
  };
  const grid = Object.fromEntries(Object.entries(cells).map(([r, c]) => [r, Object.fromEntries(Object.entries(c).map(([k, val]) => [k, { val, ref: '' }]))]));
  const zones = extractCountryZonesFromSheet(grid, {}, 20, 'SEA EU', 'SEA EU', 'P');
  assert.deepEqual(zones.map((z) => [z.carrierCode, z.countryName, z.zoneCode, z.countryCode]), [
    ['UPS', 'Germany', 'Zone 2', 'DE'],
    ['DHL', 'Germany', 'Zone 1', 'DE'],
  ]);
});

test('nhãn cân "N kg trở lên" và khoảng gõ thừa dấu chấm vẫn là mức cân', () => {
  const { parseWeightToken } = require('../../src/modules/parser/strategies/excel/cells');
  assert.deepEqual(parseWeightToken('21kg trở lên'), { from: 21, to: 9999, unitHint: 'KG' });
  assert.deepEqual(parseWeightToken('11.-20'), { from: 11, to: 20, unitHint: 'KG' });
  assert.equal(parseWeightToken('Min 3kg'), null);
});

test('vùng theo nước khớp đúng dịch vụ, đúng bảng giá và chỉ chiều gửi đi', () => {
  const { zonesForRate, namesCountry } = require('../../src/domain/country-zone-match');
  const ups = [
    { serviceName: 'Saver', zoneCode: 'Zone 6', sourceSheetName: 'BẢNG ZONE UPS FWD' },
    { serviceName: 'Expedited', zoneCode: 'Zone 7', sourceSheetName: 'BẢNG ZONE UPS FWD' },
  ];
  assert.deepEqual(zonesForRate(ups, { sheetName: 'UPS FWD CHƯA PHÍ BIẾN ĐỘNG', serviceName: 'Express Saver Rates (Zone 6)' }), ['ZONE 6']);
  assert.deepEqual(zonesForRate(ups, { sheetName: 'UPS FWD CHƯA PHÍ BIẾN ĐỘNG', serviceName: 'Expedited Rates (Zone 7)' }), ['ZONE 7']);
  assert.deepEqual(zonesForRate(ups, { sheetName: 'GIÁ SPOT UPS + 21kg', serviceName: 'UPS SAVER' }), []);
  const spt = [
    { serviceName: 'Chiều đi', zoneCode: 'Zone 9', sourceSheetName: 'UPS - Zone' },
    { serviceName: 'Chiếu đến', zoneCode: 'Zone 10', sourceSheetName: 'UPS - Zone' },
  ];
  assert.deepEqual(zonesForRate(spt, { sheetName: 'UPS', serviceName: 'x' }), ['ZONE 9']);
  assert.equal(namesCountry('Nigeria', 'Niger'), false);
  assert.equal(namesCountry('Aland Island (Finland)', 'Finland'), true);
});

test('bảng mã bưu chính chỉ áp cho đúng mã dịch vụ ghi trên cột vùng', () => {
  const { extractPostcodeZones } = require('../../src/modules/parser/strategies/excel/postcode-zones');
  const { zonedColumn } = require('../../src/domain/postcode-zone');
  const cells = { 2: ['PostCode', 'State', 'ZONE'], 3: ['Dịch vụ', '', 'AIR-AU, AIR-AUF', 'AIR-AU-DL'], 4: ['200', 'ACT', '2', '3'] };
  const grid = Object.fromEntries(Object.entries(cells).map(([r, row]) => [r, Object.fromEntries(row.map((val, i) => [i + 1, { val, ref: '' }]))]));
  const rules = extractPostcodeZones(grid, 'ZONE AUSPOST', 'P');
  assert.deepEqual(rules.map((r) => [r.zipcodePattern, r.zoneType, JSON.parse(r.tiersJson).services]), [
    ['0200', 'Zone 2', ['AIR-AU', 'AIR-AUF']],
    ['0200', 'Zone 3', ['AIR-AU-DL']],
  ]);
  assert.deepEqual(zonedColumn('Zone 1 · TRANSIT · AIR-AU-DL', 'AU'), { region: 'AU', zones: ['Zone 1'], codes: ['TRANSIT', 'AIR-AU-DL'] });
  assert.equal(zonedColumn('Zone 1,2,3 · AIR-AU', 'AU'), undefined);
  assert.deepEqual(zonedColumn('WLG + CHC · gửi từ TP.HCM', 'NZ').zones, ['WLG', 'CHC']);
  const nz = [['SuburbName', 'Postcode', 'Location', 'Zone Guide'], ['Abbey Caves', '0110', 'Whangarei', 'NIO'], ['Abbey', '0110', 'Whangarei', 'NIO']];
  const guide = extractPostcodeZones(Object.fromEntries(nz.map((row, r) => [r + 1, Object.fromEntries(row.map((val, i) => [i + 1, { val, ref: '' }]))])), 'ZONE NZL', 'P');
  assert.deepEqual(guide.map((r) => [r.targetRegion, r.zipcodePattern, r.zoneType]), [['NZ', '0110', 'NIO']]);
});

test('bảng "ZONE …" không ghi mã dịch vụ là bảng vùng của sheet giá cùng tên, không phải vùng xa', () => {
  const { extractPostcodeZones } = require('../../src/modules/parser/strategies/excel/postcode-zones');
  const { zonedColumn, zoneTableServesSheet } = require('../../src/domain/postcode-zone');
  const toGrid = (cells) => Object.fromEntries(Object.entries(cells).map(([r, row]) => [r, Object.fromEntries(row.map((val, i) => [i + 1, { val, ref: '' }]).filter(([, c]) => c.val !== ''))]));
  const mel = toGrid({ 1: ['Postcode', 'Khu vực / Bang', 'Zone', 'Postcode', 'Khu vực / Bang', 'Zone'], 2: ['200', 'ANU (ACT)', 'Zone 4', '3000', 'MELBOURNE (VIC)', 'Zone 1'], 3: ['3000', 'Melbourne', 'Zone 1', 'abc', '', 'Zone 9x'] });
  assert.deepEqual(extractPostcodeZones(mel, 'ZONE ÚC MEL', 'P').map((r) => [r.zipcodePattern, r.zoneType, JSON.parse(r.tiersJson).table]), [
    ['0200', 'Zone 4', 'ÚC MEL'],
    ['3000', 'Zone 1', 'ÚC MEL'],
  ]);
  const sea = toGrid({ 1: ['ZONE', '', '', 'ZONE CHECK POSTCODE+ TOWN'], 2: ['POST CODE', 'ZONE', '', 'Town', 'Postcode', 'State', 'Deed RF', 'ZONE'], 3: ['3000', 'METRO 1', '', 'LEURA', '2780', 'NSW', 'SYD', 'METRO 2'] });
  assert.deepEqual(extractPostcodeZones(sea, 'ZONE AUS', 'P').map((r) => [r.zipcodePattern, r.zoneType]), [['3000', 'METRO 1'], ['2780', 'METRO 2']]);
  assert.deepEqual(extractPostcodeZones(mel, 'VÙNG XA ÚC', 'P'), []);
  assert.deepEqual(extractPostcodeZones(mel, 'ZONE UK', 'P'), []);
  assert.equal(zoneTableServesSheet('ZONE ÚC MEL', 'CT ÚC MEL'), true);
  assert.equal(zoneTableServesSheet('ZONE AUS', 'SEA AUS'), true);
  assert.equal(zoneTableServesSheet('ZONE AUS', 'AIR AUSTRIA'), false);
  assert.equal(zoneTableServesSheet('ZONE ÚC MEL', 'CT ÚC SYD'), false);
  assert.deepEqual(zonedColumn('BAY THẲNG VN -MEL · Zone 1', 'AU'), { region: 'AU', zones: ['Zone 1'], codes: [] });
  assert.deepEqual(zonedColumn('20-35 Days · METRO 1', 'AU'), { region: 'AU', zones: ['METRO 1'], codes: [] });
  assert.equal(zonedColumn('20-35 Days', 'AU'), undefined);
});

test('tuyến châu Âu: cột ghi tên nước phải đúng nước, cột ghi vùng theo bảng vùng cùng sheet', () => {
  const { europeanColumnServes, europeanNames } = require('../../src/domain/europe');
  const de = europeanNames('Đức');
  assert.equal(europeanColumnServes('Germany (DE) · AIR-EU-DHL-PRIORITY', de, []), true);
  assert.equal(europeanColumnServes('Austria ( AT )', de, []), false);
  assert.equal(europeanColumnServes('EP-EU-DHL · ZONE 1', de, [{ zoneCode: 'Zone 1' }]), true);
  assert.equal(europeanColumnServes('EP-EU-DHL · ZONE 2', de, [{ zoneCode: 'Zone 1' }]), false);
  assert.equal(europeanColumnServes('EUROPE - DELIVER BY DHL DE', de, []), undefined);
  assert.equal(europeanNames('Japan'), undefined);
  assert.equal(europeanColumnServes('HÀNG THỰC PHẨM, QUẦN ÁO', europeanNames('Áo'), []), undefined);
  const { continueZoneRun } = require('../../src/modules/parser/strategies/excel/rate-repair');
  const columns = ['ZONE 1 · AIR-EU-UPS', 'ZONE 2', 'ZONE 3'].map((destZone, i) => ({ rowIndex: 7, colIndex: 30 + i, destZone }));
  columns.push({ rowIndex: 7, colIndex: 40, destZone: 'ZONE 4' }, { rowIndex: 9, colIndex: 1, destZone: 'Zone 4 · NEPAL' }, { rowIndex: 9, colIndex: 2, destZone: 'Zone 5' });
  continueZoneRun(columns);
  assert.deepEqual(columns.map((c) => c.destZone), ['ZONE 1 · AIR-EU-UPS', 'ZONE 2 · AIR-EU-UPS', 'ZONE 3 · AIR-EU-UPS', 'ZONE 4', 'Zone 4 · NEPAL', 'Zone 5']);
});

test('dòng mã bưu chính là thông tin tra cứu, không phải phụ phí chờ duyệt', () => {
  const { isInfoOnlyRule, blocksApproval } = require('../../dist/domain/rule-review');
  const zip = { ruleCategory: 'ZIP_ZONE_MAP', surchargeAmount: 0, tiersJson: '{"services":["AIR-AU"]}', ruleStatus: 'PENDING_REVIEW', verifiedBy: null, chargeScope: 'SHIPMENT_CONDITIONAL' };
  assert.equal(isInfoOnlyRule(zip), true);
  assert.equal(blocksApproval(zip), false);
  assert.equal(isInfoOnlyRule({ ...zip, ruleCategory: 'CONDITION_NOTE' }), false);
});

test('mã dịch vụ đảo hai đuôi cuối vẫn là một mã', () => {
  const { codeSpellings } = require('../../dist/domain/postcode-zone');
  assert.deepEqual(codeSpellings('AIR-AU-DL-BH-TOLL'), ['AIR-AU-DL-BH-TOLL', 'AIR-AU-DL-TOLL-BH']);
  assert.deepEqual(codeSpellings('AIR-AU-TOLL'), ['AIR-AU-TOLL']);
});

test('bảng phí biến động theo nước: lưu đủ mọi nước và nêu đúng nước nhận', () => {
  const { extractFluctuationNotes } = require('../../dist/modules/parser/strategies/excel/fluctuation-notes');
  const { countryFeesOf, countryFeeNote } = require('../../dist/domain/country-fees');
  const cell = (val, ref) => ({ val, ref });
  const grid = { 2: { 2: cell('Tên nước', 'B2'), 3: cell('Phí ++ (VNĐ/kg)', 'C2'), 4: cell('Phí ALL IN (VNĐ/kg)', 'D2') } };
  ['Afghanistan', 'Algeria', 'Angola', 'Austria', 'Niger', 'Nigeria'].forEach((name, i) => {
    grid[i + 3] = { 2: cell(name, 'B' + (i + 3)), 3: cell('28200', 'C' + (i + 3)), 4: cell('46293.12', 'D' + (i + 3)) };
  });
  const [rule] = extractFluctuationNotes(grid, 'PHỤ PHÍ', 'P');
  assert.equal(countryFeesOf(rule.tiersJson).length, 6);
  assert.equal(countryFeeNote(rule.tiersJson, 'Niger'), ' File ghi Niger: 28.200/kg (ALL IN 46.293/kg) ở ô C7.');
  assert.equal(countryFeeNote(rule.tiersJson, 'Japan'), '');
});

test('tra cứu file gốc: tìm không dấu, xem từng dòng, không bỏ dòng nào', () => {
  const { searchSheets } = require('../../dist/modules/intake/source-workbook');
  const row = (n, ...values) => ({ row: n, cells: values.map((value, i) => ({ address: 'ABC'[i] + n, value })) });
  const sheets = [{ name: 'PHÍ PHÁT', rows: [row(1, 'Phí phát Đảo', '500'), row(2, 'NCR', '42874')] }, { name: 'SEA', rows: [row(5, "20'DC", '11500')] }];
  assert.deepEqual(searchSheets(sheets, { q: 'phi phat dao' }).results.map((r) => r.row), [1]);
  assert.deepEqual(searchSheets(sheets, { q: '11500' }).results.map((r) => r.sheet), ['SEA']);
  assert.equal(searchSheets(sheets, {}).total, 2);
  assert.deepEqual(searchSheets(sheets, { sheet: 'PHÍ PHÁT', offset: 1 }).results.map((r) => r.row), [2]);
});

test('lưu mọi dòng của file; danh sách dải mã bưu chính tách được nước, mã từ, mã đến', () => {
  const { sheetRowRecords } = require('../../dist/modules/intake/sheet-rows');
  const row = (n, cells) => ({ row: n, cells: Object.entries(cells).map(([c, value]) => ({ address: c + n, value })) });
  const records = sheetRowRecords([{ name: 'EAS', rows: [
    row(1, { A: 'Danh sách vùng xa' }),
    row(2, { A: 'Country', C: 'Low', D: 'High' }),
    row(3, { A: 'Angola', C: '000000', D: '999999' }),
    row(4, { A: 'Argentina', C: '1917' }),
  ] }], 'R');
  assert.equal(records.length, 4);
  assert.deepEqual(records.map((r) => [r.country, r.lowCode, r.highCode]), [[null, null, null], [null, null, null], ['Angola', '000000', '999999'], ['Argentina', '1917', '1917']]);
  assert.equal(JSON.parse(records[2].cellsJson).C, '000000');
});

test('ô chưa đọc ở dòng "< 3KG", "4 - 10KG": ghi kèm mức cân để người duyệt xác nhận giá trọn gói; dạng khác không đoán', () => {
  const { findUnreadPriceCells, weightBand } = require('../../src/modules/parser/unread-cells');
  assert.deepEqual(weightBand('< 3KG'), { from: 0, to: 3 });
  assert.deepEqual(weightBand('4 - 10KG'), { from: 4, to: 10 });
  assert.equal(weightBand('>1000KG'), null);
  assert.equal(weightBand('Giá từ 3kg'), null);
  assert.equal(weightBand('10 - 4KG'), null);
  const cell = (val, ref) => ({ val, ref });
  const grid = {
    9: { 1: cell('TRỌNG LƯỢNG', 'A9'), 2: cell('HÀNG THƯỜNG (VNĐ / KG)', 'B9') },
    10: { 1: cell('< 3KG', 'A10'), 2: cell('850000', 'B10') },
    11: { 1: cell('4 - 10KG', 'A11'), 2: cell('1.000.000', 'B11') },
    12: { 1: cell('11 - 20KG', 'A12'), 2: cell('120000', 'B12') },
    13: { 1: cell('21 - 50KG', 'A13'), 2: cell('110000', 'B13') },
    14: { 1: cell('51 - 100KG', 'A14'), 2: cell('100000', 'B14') },
    15: { 1: cell('Ghi chú', 'A15'), 2: cell('950000', 'B15') },
  };
  const out = findUnreadPriceCells({ sheetName: 'MM', grid, usedCells: new Set(['B12', 'B13', 'B14']), usedRows: new Set() });
  assert.deepEqual(out.sample.map((c) => [c.cellAddress, c.band && [c.band.from, c.band.to, c.band.amount, c.band.col]]), [
    ['B10', [0, 3, 850000, 2]],
    ['B11', [4, 10, 1000000, 2]],
    ['B15', undefined],
  ]);
});

test('ngày trên tên file: nhận khi đủ ngày tháng năm và chỉ một ngày, còn lại không đoán', () => {
  const { filenameDate } = require('../../dist/domain/filename-date');
  assert.equal(filenameDate('PARCEL D2D SERVICE - NCC NOV 30 2026.xlsx'), '2026-11-30');
  assert.equal(filenameDate('NCC AIR-SEA SERVICES APPLY 07 DEC 2026 (1).xlsx'), '2026-12-07');
  assert.equal(filenameDate('BẢNG GIÁ FWD 14.12.2026.xlsx'), '2026-12-14');
  assert.equal(filenameDate('BẢNG GIÁ ÁP DỤNG TỪ NGÀY 07-12-26 .xlsx'), '2026-12-07');
  assert.equal(filenameDate('NCC_BGDL_19.10.xlsx'), null);
  assert.equal(filenameDate('NCC 31.02.2026.xlsx'), null);
  assert.equal(filenameDate('NCC 01.12.2026 - 15.12.2026.xlsx'), null);
  assert.equal(filenameDate('BẢNG GIÁ - MỚI 2026.xlsx'), null);
});
