const assert = require('node:assert/strict');
const test = require('node:test');
const AdmZip = require('adm-zip');
const { ExcelParserStrategy } = require('../../dist/modules/parser/strategies/excel-parser.strategy');
const { uploadedName } = require('../../dist/modules/intake/intake.controller');

/** rows: [số dòng, { A: 'chữ' | số }] */
function read(sheetName, rows) {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from(`<workbook xmlns:r="r"><sheets><sheet name="${sheetName}" r:id="rId1"/></sheets></workbook>`));
  const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></is></c>`);
  const xml = rows.map(([n, cells]) => `<row r="${n}">${Object.entries(cells).map(([col, v]) => cell(col + n, v)).join('')}</row>`).join('');
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${xml}</sheetData></worksheet>`));
  return new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST').items;
}
const prices = (items) => items.map((i) => i.cellAddress).sort();
const table = [[1, { A: 'Weight', B: 'ZONE 1' }], [2, { A: '21-44', B: 55000 }], [3, { A: '45-99', B: 50000 }]];

test('bảng tra mã bưu chính theo số vùng không bị đọc thành giá cước', () => {
  const lookup = Array.from({ length: 40 }, (_, i) => [5 + i, { E: `AB${i}`, F: (i % 3) + 1, G: 108 }]);
  assert.deepEqual(prices(read('SEA UK', [...table, ...lookup])), ['B2', 'B3']);
});

test('bảng phụ thu nằm dưới không làm mất bảng cước, bảng phụ sau ghi chú không thành cước', () => {
  const items = read('SEA AUS', [...table,
    [5, { A: 'GHI CHÚ' }],
    [7, { B: 'Weight', C: 'Zone 1' }], [8, { B: '0,5-10Kg', C: 'AUD 20' }], [9, { B: '>10Kg', C: 'AUD 25' }],
    [12, { B: 'Tên mặt hàng', C: 'Đơn giá phụ thu' }], [13, { B: 'Pin sạc', C: '50.000/kg' }]]);
  assert.deepEqual(prices(items), ['B2', 'B3']);
});

test('giá cỡ tiền Việt không bị gắn ngoại tệ vì tên dịch vụ', () => {
  const items = read('SEA EU', [[1, { A: 'Weight', B: 'WL-SEA-EUR-UPS' }], [2, { A: '21-44', B: 91500 }], [3, { A: '45-99', B: 91500 }]]);
  assert.deepEqual([...new Set(items.map((i) => i.currency))], ['VND']);
});

test('tên file tiếng Việt gửi lên được giải mã đúng', () => {
  const name = 'BẢNG GIÁ FWD NAM ĐẾ.xlsx';
  assert.equal(uploadedName(Buffer.from(name, 'utf8').toString('latin1')), name);
  assert.equal(uploadedName(name), name);
  assert.equal(uploadedName('café.xlsx'), 'café.xlsx');
});

const { originOf, serviceCodeWithOrigin } = require('../../dist/domain/origin');

test('nơi gửi lấy từ tên file, không đoán khi không ghi hoặc ghi cả hai', () => {
  assert.equal(originOf('HAN-FWD-KANGO AIR-SEA SERVICES.xlsx'), 'HAN');
  assert.equal(originOf('BẢNG GIÁ FWD HCM NAM ĐẾ AIR.xlsx'), 'HCM');
  assert.equal(originOf('SPT_BGDL_HÃNG_19.10.xlsx'), null);
  assert.equal(originOf('THAILAND - HANDCARRY.xlsx'), null);
  assert.equal(originOf('HN-HCM bảng chung.xlsx'), null);
  assert.equal(serviceCodeWithOrigin('KANGO_USA_AIR_US_C', 'KANGO', 'HCM'), 'KANGO_HCM_USA_AIR_US_C');
});

test('cột phụ phí và dòng đánh số vùng không bị đọc thành giá cước', () => {
  const items = read('SEA EU', [
    [1, { A: 'Weight', B: 'KSN-SEA-EU', C: 'Phí VSVX (VND/kiện)' }],
    [2, { A: 'Zone Giao Hàng', B: 1, C: 2, D: 3 }],
    [3, { A: '21-44', B: 98000, C: 150000 }],
    [4, { A: '45-99', B: 93000, C: 150000 }]]);
  assert.deepEqual(prices(items), ['B3', 'B4']);
});

test('sheet phí vùng xa không thành bảng cước', () => {
  assert.deepEqual(prices(read('VÙNG XA - CT USA', table)), []);
});

const { isConditionalNote } = require('../../dist/domain/rule-review');

test('chỉ ghi chú tùy chọn hoặc yêu cầu pallet quá khổ mới không khoá báo giá', () => {
  assert.equal(isConditionalNote('Bảo hiểm (KHÔNG BẮT BUỘC) gói 5% giá trị hàng'), true);
  assert.equal(isConditionalNote('Kiện hàng dài vượt trên 50kg/0.5m³ bắt buộc phải đóng chân pallet'), true);
  assert.equal(isConditionalNote('Giá trên chưa bao gồm phí môi trường 6.000vnđ/kg'), false);
  assert.equal(isConditionalNote('Bảo hiểm không bắt buộc. Giá chưa bao gồm phí phát'), false);
  assert.equal(isConditionalNote('Phí an ninh bắt buộc cho mọi lô hàng'), false);
});

test('bảng phụ "Zone → phí giao" cạnh bảng cước không thành giá', () => {
  const zones = [1, 2, 2, 3].map((zone, i) => [i + 2, { E: `Nước ${i}`, F: zone, G: 9.5 }]);
  const rows = [[1, { A: 'Weight', B: 'ZONE 1', F: 'Zone', G: 'Giao hàng' }], ...zones.map(([n, cells]) => [n, { A: `${n * 10}-${n * 10 + 9}`, B: 50000, ...cells }])];
  assert.deepEqual(prices(read('SEA EU', rows)), ['B2', 'B3', 'B4', 'B5']);
});

test('cột mức cân đặt tiêu đề "ZONE" vẫn đọc đủ giá', () => {
  const rows = [[1, { A: 'ZONE', B: 'Metro' }], [2, { A: '21 - 99Kg', B: 49000 }], [3, { A: '100 - 300Kg', B: 47000 }]];
  assert.deepEqual(prices(read('SEA ÚC', rows)), ['B2', 'B3']);
});

test('bảng phí giao hàng đặt lệch một cột ở dưới không làm mất bảng cước và không thành giá cước', () => {
  const items = read('AUS', [
    [1, { A: 'Weight(Kgs)', B: 'AIR-AU' }],
    [2, { A: 0.5, B: 337000 }],
    [3, { A: '300KGS+', B: 144000 }],
    [6, { A: '* Phụ phí giao hàng đối với dịch vụ AIR-AU' }],
    [9, { B: 'Weight', C: 'Zone 1', D: 'Zone 2' }],
    [10, { B: '0,5-10Kg', C: 'AUD 20', D: 'AUD 40' }],
    [11, { B: '>10Kg', C: 'AUD 25', D: 'AUD 55' }]]);
  assert.deepEqual(prices(items), ['B2', 'B3']);
});

test('hai cột cuối của dòng đánh số vùng không bị hiểu là cột mức cân', () => {
  const items = read('UPS', [
    [1, { A: 'Weight', B: 'Zones' }],
    [2, { B: 8, C: 9, D: 10, E: '01- Hong Kong' }],
    [3, { A: 0.5, B: 573000, C: 641000, D: 698000, E: 700000 }],
    [5, { A: 'Weight', B: 'Zones' }],
    [6, { B: 8, C: 9, D: 10, E: '01- Hong Kong' }],
    [7, { A: 0.5, B: 609000, C: 689000, D: 698700, E: 700500 }]]);
  assert.deepEqual(prices(items), ['B3', 'B7', 'C3', 'C7', 'D3', 'D7', 'E3', 'E7']);
});

test('mốc cân viết "+22-30", "300.1-1.000" và "COMBO 5KG" vẫn là dòng cước', () => {
  const items = read('USA', [
    [1, { A: 'Weight', B: 'ZONE 1' }],
    [2, { A: 'COMBO 5KG', B: 1000000 }],
    [3, { A: '+22-30', B: 270000 }],
    [4, { A: '300.1-1.000', B: 113000 }]]);
  assert.deepEqual(items.map((i) => [i.weightFrom, i.weightTo]), [[5, 5], [22, 30], [300.1, 1000]]);
});

test('hai bảng xếp chồng trong một cột có giá khác nhau là hai dịch vụ; bảng nối tiếp thì không', () => {
  const stacked = read('UPS', [
    [1, { A: 'Weight', B: 'ZONE 1' }], [2, { A: 0.5, B: 573000 }], [3, { A: 1, B: 638000 }],
    [5, { A: 'Weight', B: 'ZONE 1' }], [6, { A: 0.5, B: 609000 }], [7, { A: 1, B: 679000 }]]);
  assert.equal(new Set(stacked.map((i) => i.serviceCode)).size, 2);
  const continued = read('UPS', [
    [1, { A: 'Weight', B: 'ZONE 1' }], [2, { A: 0.5, B: 573000 }], [3, { A: 1, B: 638000 }],
    [5, { A: 'Weight', B: 'ZONE 1' }], [6, { A: '21-44', B: 98000 }]]);
  assert.equal(new Set(continued.map((i) => i.serviceCode)).size, 1);
});

test('tên sheet dài bị cắt không làm hai sheet thành một dịch vụ', () => {
  const zip = new AdmZip();
  const names = ['DHL SINGAPORE VIP 2026 DICH VU', 'DHL SINGAPORE VIP 2026 DICH VU ALLIN'];
  zip.addFile('xl/workbook.xml', Buffer.from(`<workbook xmlns:r="r"><sheets>${names.map((n, i) => `<sheet name="${n}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`));
  names.forEach((_, i) => zip.addFile(`xl/worksheets/sheet${i + 1}.xml`, Buffer.from(
    `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>ZONE 1</t></is></c></row>`
    + `<row r="2"><c r="A2" t="inlineStr"><is><t>21-44</t></is></c><c r="B2"><v>${100000 + i * 5000}</v></c></row></sheetData></worksheet>`)));
  const items = new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'LONGPARTNERNAME', 'X').items;
  assert.equal(items.length, 2);
  assert.notEqual(items[0].serviceCode, items[1].serviceCode);
});

test('ô chưa đọc được nhóm theo cột có tiêu đề và có tỷ lệ đã đọc', () => {
  const { findUnreadPriceCells } = require('../../dist/modules/parser/unread-cells');
  const cell = (ref, val) => ({ ref, val });
  const grid = {
    1: { 1: cell('A1', 'Weight'), 2: cell('B1', 'ZONE 1'), 3: cell('C1', 'Phí biến động') },
    2: { 1: cell('A2', '21-44'), 2: cell('B2', '98000'), 3: cell('C2', '28200') },
    3: { 1: cell('A3', '45-99'), 2: cell('B3', '93000'), 3: cell('C3', '21900') },
  };
  const found = findUnreadPriceCells({ sheetName: 'S', grid, usedCells: new Set(['B2', 'B3']), usedRows: new Set() });
  assert.equal(found.count, 2);
  assert.equal(found.readCount, 2);
  assert.deepEqual(found.groups.map((g) => [g.column, g.header, g.count, g.min, g.max]), [['C', 'Phí biến động', 2, 21900, 28200]]);
});

test('ô chưa đọc ghi bằng chữ ("AUD $20") không thành khoảng giá 0–0', () => {
  const { findUnreadPriceCells } = require('../../dist/modules/parser/unread-cells');
  const { unreadGroupRange } = require('../../dist/modules/skill/lib/clarification-sync');
  const cell = (ref, val) => ({ ref, val });
  const grid = {
    1: { 1: cell('A1', 'Weight'), 2: cell('B1', 'Zone 1') },
    2: { 1: cell('A2', '1'), 2: cell('B2', '98000') },
    5: { 1: cell('A5', 'Remote'), 2: cell('B5', 'AUD $20') },
    6: { 1: cell('A6', 'Remote 2'), 2: cell('B6', 'AUD $25') },
  };
  const found = findUnreadPriceCells({ sheetName: 'S', grid, usedCells: new Set(['B2']), usedRows: new Set(), suspectCells: new Set(['B5', 'B6']) });
  const [g] = found.groups;
  assert.equal(g.count, 2);
  assert.equal(g.numericCount, 0);
  assert.equal(unreadGroupRange(g), '2 ô, ghi bằng chữ, vd. "AUD $20"');
  assert.equal(unreadGroupRange({ count: 3, min: 850000, max: 1000000 }), '3 ô, từ 850.000 đến 1.000.000');
  assert.equal(unreadGroupRange({ count: 2, min: 682500, max: 682500, numericCount: 2 }), '2 ô, đều là 682.500');
  assert.equal(unreadGroupRange({ count: 3, min: 5, max: 9, numericCount: 2, textExample: 'AUD $20' }), '3 ô, từ 5 đến 9, có ô ghi bằng chữ, vd. "AUD $20"');
});

test('"1 KG" rồi "+1KG TIẾP THEO" thành giá kg đầu cộng giá mỗi kg tiếp theo, chỉ khi biết điểm dừng', () => {
  const rows = (withNext) => [
    [9, { A: 'TRỌNG LƯỢNG', B: 'KHO - KHO', C: 'BANGKOK' }],
    [10, { A: '1 KG', B: 250000, C: 300000 }],
    [11, { A: '+1KG TIẾP THEO', B: 45000, C: 55000 }],
    ...(withNext ? [[13, { A: '31 - 100 KG', B: 48000, C: 53000 }]] : []),
  ];
  const items = read('THAILAND - TRUCK', rows(true));
  const step = items.find((i) => i.cellAddress === 'B11');
  assert.equal(step.rateUnit, 'PER_STEP');
  assert.equal(step.weightStep, 1);
  assert.deepEqual([step.weightFrom, step.weightTo, step.baseRate], [2, 30, 45000]);
  assert.equal(items.find((i) => i.cellAddress === 'B10').rateUnit, 'PER_SHIPMENT');
  assert.ok(items.some((i) => i.cellAddress === 'C11'));
  assert.ok(!read('THAILAND - TRUCK', rows(false)).some((i) => i.rateUnit === 'PER_STEP'));
});

test('"1 KG TIẾP THEO" không có dấu cộng, sau mốc 5kg và trước tiêu đề "HÀNG NẶNG TRÊN 30KG": vẫn thành giá mỗi kg tiếp theo tới 30kg', () => {
  const items = read('Campuchia', [
    [1, { A: 'TRỌNG LƯỢNG', B: 'THÀNH PHỐ', C: 'TỈNH KHÁC' }],
    [2, { A: '1KG', B: 100000, C: 110000 }],
    [3, { A: '2KG', B: 150000, C: 160000 }],
    [4, { A: '5KG', B: 300000, C: 310000 }],
    [5, { A: '1 KG TIẾP THEO', B: 20000, C: 30000 }],
    [6, { A: 'HÀNG NẶNG TRÊN 30KG' }],
    [7, { A: '31 - 100KG', B: 25000, C: 32000 }],
  ]);
  const step = items.find((i) => i.cellAddress === 'C5');
  assert.equal(step.rateUnit, 'PER_STEP');
  assert.deepEqual([step.weightFrom, step.weightTo, step.weightStep, step.baseRate], [6, 30, 1, 30000]);
  assert.equal(items.find((i) => i.cellAddress === 'C4').rateUnit, 'PER_SHIPMENT');
  assert.ok(items.some((i) => i.cellAddress === 'B5' && i.rateUnit === 'PER_STEP'));
});

test('sheet bị ẩn mà có giá được báo ra để người duyệt chọn, sheet hiện thì không', () => {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="SEA US" r:id="rId1"/><sheet name="BANG CU" state="hidden" r:id="rId2"/></sheets></workbook>'));
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Weight</t></is></c><c r="B1" t="inlineStr"><is><t>ZONE 1</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>21-44</t></is></c><c r="B2"><v>55000</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>45-99</t></is></c><c r="B3"><v>50000</v></c></row></sheetData></worksheet>';
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(sheet));
  zip.addFile('xl/worksheets/sheet2.xml', Buffer.from(sheet));
  zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'));
  const result = new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST');
  assert.deepEqual(result.hiddenSheets, [{ sheetName: 'BANG CU', priceCount: 2 }]);
});

test('dãy "< 250Kg", "< 500Kg", "< 750Kg" là mốc trên cộng dồn: các mức nối tiếp nhau, không chồng lên nhau', () => {
  const items = read('SEA US', [
    [1, { A: 'PHÍ GIAO NỘI ĐỊA US / TRUCKING' }],
    [2, { A: 'Weight', B: 'Zipcode 0 , 1 , 2' }],
    [3, { A: '< 250Kg', B: 590 }], [4, { A: '< 500Kg', B: 1090 }], [5, { A: '< 750Kg', B: 1590 }],
  ]);
  const bands = items.map((i) => [i.weightFrom, i.weightTo, i.baseRate]);
  assert.deepEqual(bands, [[0.1, 249.99, 590], [250, 499.99, 1090], [500, 749.99, 1590]]);
  assert.equal(items.length, 3);
});

test('một dòng "< 5Kg" đứng một mình vẫn là từ 0,1 đến 5', () => {
  const items = read('AIR EU', [[1, { A: 'Weight', B: 'ZONE 1' }], [2, { A: '< 5Kg', B: 90000 }], [3, { A: '5-10Kg', B: 80000 }]]);
  const first = items.find((i) => i.cellAddress === 'B2');
  assert.deepEqual([first.weightFrom, first.weightTo], [0.1, 5]);
});

test('bảng "PHỤ THU HÀNG KHÓ" nằm dưới bảng cước (phụ thu theo kiện) không thành dòng cước, bảng cước vẫn đọc', () => {
  const items = read('CHINA', [
    [1, { A: 'Weight', B: 'ZONE 1' }], [2, { A: '21-44', B: 55000 }], [3, { A: '45-99', B: 50000 }],
    [10, { A: 'PHỤ THU HÀNG KHÓ, HÀNG ĐẶC BIỆT, GIÁ TRỊ CAO, NGUY HIỂM' }],
    [11, { C: 'TRỌNG LƯỢNG', D: 'PHỤ THU (VND)/KIỆN', E: 'CHÍNH SÁCH MẶT HÀNG' }],
    [12, { C: '2KG - 20KG', D: 300000, E: 'Thực phẩm khô' }], [13, { C: '1KG - 20KG', D: 300000, E: 'Hàng linh kiện' }],
    [14, { C: '5KG - 20KG', D: 500000, E: 'Hàng đông lạnh' }],
  ]);
  assert.deepEqual(prices(items), ['B2', 'B3']);
});

test('bảng mức cân nằm ngang: "+N KG" kéo tới mức lớn hơn kế tiếp, mỗi hàng zone là một dịch vụ, ghi rõ theo kg mới đọc', () => {
  const rows = (unit) => [
    [10, { A: 'BẢNG GIÁ CƯỚC SEA HCM - USA' }],
    [11, { A: 'Các Post code tương ứng', B: unit }],
    [12, { B: '500KG-2000KG', C: '+100KG', D: '+70KG' }],
    [13, { A: 'Zone 002', B: 60000, C: 62000, D: 65000 }],
    [14, { A: 'Zone 003', B: 65000, C: 68000, D: 'CHECK' }],
  ];
  const items = read('SEA HCM-US', rows('Bảng giá áp dụng (VND/KG)'));
  const band = (cell) => { const i = items.find((x) => x.cellAddress === cell); return [i.destZone, i.weightFrom, i.weightTo, i.baseRate, i.currency]; };
  assert.deepEqual(band('B13'), ['Zone 002', 500, 2000, 60000, 'VND']);
  assert.deepEqual(band('C13'), ['Zone 002', 100, 499.99, 62000, 'VND']);
  assert.deepEqual(band('D13'), ['Zone 002', 70, 99.99, 65000, 'VND']);
  assert.equal(items.some((x) => x.cellAddress === 'D14'), false, 'ô CHECK không thành giá');
  assert.notEqual(items.find((x) => x.cellAddress === 'B13').serviceCode, items.find((x) => x.cellAddress === 'B14').serviceCode);
  assert.equal(read('SEA HCM-US', rows('Bảng giá áp dụng')).some((x) => x.cellAddress === 'B13'), false, 'không ghi theo kg thì không tự đọc');
});

test('ô đơn giá /kg gộp dọc qua nhiều mức cân thành một khoảng cân; ô gộp ghi tổng tiền thì không tự trải', () => {
  const build = (price) => {
    const zip = new AdmZip();
    zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR CA" r:id="rId1"/></sheets></workbook>'));
    const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
    const rows = [[1, { A: 'Weight', B: 'Zone 1' }], [2, { A: '5', B: 1000000 }], [3, { A: '5,5', B: price }], [4, { A: '6' }], [5, { A: '6,5' }],
      [6, { A: '21Kg+', B: 99000 }]];
    const xml = rows.map(([n, cells]) => `<row r="${n}">${Object.entries(cells).map(([col, v]) => cell(col + n, v)).join('')}</row>`).join('');
    zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${xml}</sheetData><mergeCells count="1"><mergeCell ref="B3:B5"/></mergeCells></worksheet>`));
    return new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST');
  };
  const perKg = build('123.000/Kg');
  const band = perKg.items.find((i) => i.cellAddress === 'B3');
  assert.deepEqual([band.weightFrom, band.weightTo, band.rateUnit], [5.5, 6.5, 'PER_KG']);
  assert.equal(perKg.mergedEmptyCells?.includes('B4') ?? false, false);
  const total = build(1500000).items.find((i) => i.cellAddress === 'B3');
  assert.equal(total.weightTo, 5.5);
});

test('F52: dòng ghi chú "giá đã gồm VAT…" ngay trên bảng không bị lấy làm tên dịch vụ, nhưng vẫn được đọc là đã gồm VAT/PPXD', () => {
  const items = read('AIR TEST', [
    [1, { A: 'Giá đã bao gồm VAT và phụ phí xăng dầu' }],
    [2, { A: 'Weight (kg)', B: 'USA' }], [3, { A: 1, B: 210000 }], [4, { A: 2, B: 320000 }],
  ]);
  assert.deepEqual([...new Set(items.map((i) => i.serviceName))], ['TEST · AIR TEST (USA)']);
  assert.deepEqual([...new Set(items.map((i) => `${i.vatStatus}/${i.fuelStatus}`))], ['INCLUDED/INCLUDED']);
  // Tiêu đề thật của bảng con thì vẫn giữ làm tên dịch vụ
  const titled = read('SEA US', [[1, { A: 'SEA UST' }], [2, { A: 'Weight', B: 'USA' }], [3, { A: '21-44', B: 55000 }]]);
  assert.match(titled[0].serviceName, /SEA UST/);
});

test('F53: VAT/PPXD của bảng đọc đúng ghi chú, không lấy VAT của một khoản phí riêng', () => {
  const tax = (items) => [...new Set(items.map((i) => `${i.vatStatus}${i.vatRatePercent != null ? ' ' + i.vatRatePercent : ''}/${i.fuelStatus}`))];
  const base = [[1, { A: 'Weight', B: 'USA' }], [2, { A: 1, B: 210000 }], [3, { A: 2, B: 320000 }]];
  // Bảng đã gồm VAT; dòng phí Hải quan nằm dưới ghi "chưa bao gồm VAT" là VAT của phí đó
  assert.deepEqual(tax(read('DHL VAT', [...base,
    [6, { A: 'Khách lấy hay không lấy hóa đơn đều tính VAT, Bảng giá đã bao gồm VAT phí Go Green, chưa bao gồm phí nhu cầu' }],
    [7, { A: 'Áp dụng phí Hải quan từ ngày 12/10/2025, mức thu 10,000VNĐ/ tờ khai ( chưa bao gồm VAT)' }],
    [8, { A: '- Phụ phí vùng sâu vùng xa: 15,000++ đồng/kg (chưa bao gồm PPXD và VAT)' }]])), ['INCLUDED/UNKNOWN']);
  // Chữ có dấu rời ("a" + dấu ngã riêng) và "chưa bao gồm 8% VAT" sau dấu gạch
  assert.deepEqual(tax(read('DHL USA', [...base,
    [6, { A: 'Bảng giá đ\u0061\u0303 bao gồm PPXD và phí mùa cao điểm - chưa bao gồm 8% VAT' }]])), ['EXCL 8/INCLUDED']);
  // Liệt kê: "Giá trên chưa gồm phụ phí xăng dầu…, 8% thuế GTGT…" và "…, FSC & VAT"
  assert.deepEqual(tax(read('DHL LIST', [...base,
    [6, { A: '- Giá trên chưa gồm phụ phí xăng dầu (thay đổi từng tháng), phụ phí mùa cao điểm, 8% thuế GTGT và các phụ phí phát sinh khác' }]])), ['EXCL 8/EXCL']);
  assert.deepEqual(tax(read('DHL FSC', [...base,
    [6, { A: '- Giá trên chưa bao gồm phí môi trường 6.000vnđ/kg và phí nhu cầu (bảng đính kèm), FSC & VAT' }]])), ['EXCL/EXCL']);
});

test('F54/F55: bảng mức cân ngang cũng đọc ghi chú PPXD/VAT của sheet; câu không có dấu phẩy ngăn vẫn tách đúng; "Mức 21kg (đã gồm FSC)" không áp cả sheet', () => {
  const tax = (items) => [...new Set(items.map((i) => `${i.vatStatus}${i.vatRatePercent != null ? ' ' + i.vatRatePercent : ''}/${i.fuelStatus}`))];
  const sea = (note) => read('SEA HCM-US', [
    [10, { A: 'BẢNG GIÁ CƯỚC SEA HCM - USA' }],
    [11, { A: 'Các Post code tương ứng', B: 'Bảng giá áp dụng (VND/KG)' }],
    [12, { B: '500KG-2000KG', C: '+100KG' }],
    [13, { A: 'Zone 002', B: 60000, C: 62000 }],
    [15, { A: note }],
  ]);
  assert.deepEqual(tax(sea('Giá trên đã bao gồm phụ phí xăng dầu, chưa bao gồm VAT 8%')), ['EXCL 8/INCLUDED']);
  const base = [[1, { A: 'Weight', B: 'USA' }], [2, { A: 1, B: 210000 }], [3, { A: 2, B: 320000 }]];
  assert.deepEqual(tax(read('KG NHO', [...base, [6, { A: 'Bảng giá đã bao gồm VAT, đã bao gồm PPXD CHƯA BAO GỒM PHÍ BIẾN ĐỘNG' }]])), ['INCLUDED/INCLUDED']);
  assert.deepEqual(tax(read('UPS SIN', [...base, [6, { A: '- Giá all in và đã bao gồm phụ phí xăng dầu chưa bao gồm VAT nếu khách lấy.' }]])), ['EXCL/INCLUDED']);
  assert.deepEqual(tax(read('SPOT', [...base, [6, { A: 'Giá trên đã bao gồm FSC, phí dân cư, phí mùa cao điểm và VSVX.' }]])), ['UNKNOWN/INCLUDED']);
  assert.deepEqual(tax(read('HANG KHO', [...base, [6, { A: 'Mức 21kg (đã bao gồm FSC)' }]])), ['UNKNOWN/UNKNOWN']);
});

test('F59: câu VAT có hai nhánh ("nếu lấy, hoặc các Fwd lấy VAT 0%") không tự chốt mức 0%', () => {
  const tax = (items) => [...new Set(items.map((i) => `${i.vatStatus}${i.vatRatePercent != null ? ' ' + i.vatRatePercent : ''}/${i.fuelStatus}`))];
  const base = [[1, { A: 'Weight', B: 'USA' }], [2, { A: 1, B: 210000 }], [3, { A: 2, B: 320000 }]];
  assert.deepEqual(tax(read('AIR CT-USA', [...base,
    [6, { A: 'Giá trên đã bao gồm phụ phí xăng dầu, chưa bao gồm VAT  nếu lấy, hoặc các Fwd lấy VAT 0%, vui lòng liên hệ bộ phận kế toán.' }]])), ['EXCL/INCLUDED']);
  // Một mức VAT duy nhất thì vẫn đọc như cũ
  assert.deepEqual(tax(read('AIR UK', [...base, [6, { A: 'Giá trên đã bao gồm phụ phí xăng dầu, chưa bao gồm VAT 8%' }]])), ['EXCL 8/INCLUDED']);
});

test('F61: "chưa bao gồm VAT nếu lấy." không ghi mức % thì không tự gán 8%', () => {
  const tax = (items) => [...new Set(items.map((i) => `${i.vatStatus}${i.vatRatePercent != null ? ' ' + i.vatRatePercent : ''}/${i.fuelStatus}`))];
  const base = [[1, { A: 'Weight', B: 'USA' }], [2, { A: 1, B: 210000 }], [3, { A: 2, B: 320000 }]];
  assert.deepEqual(tax(read('EPACKET RATES', [...base,
    [6, { A: 'Giá trên đã bao gồm phụ phí xăng dầu, cao điểm và chưa bao gồm VAT nếu lấy.' }]])), ['EXCL/INCLUDED']);
  // Câu cụt nhưng có ghi mức thì vẫn giữ mức của file
  assert.deepEqual(tax(read('AIR EU', [...base, [6, { A: 'Giá trên đã bao gồm phụ phí xăng dầu, chưa bao gồm VAT 8% nếu lấy' }]])), ['EXCL 8/INCLUDED']);
});

// F116: ô số trong xlsx luôn ghi dấu chấm thập phân; "4.125" là 4,125 chứ không phải 4.125 nghìn. Số giả TEST.
// Giá ngoại tệ đang làm tròn 2 số lẻ theo quy ước hiện có (roundMoney); đổi quy ước là việc chủ dự án quyết (N11).
test('F116 ô số 3 chữ số lẻ trong bảng USD giữ đúng giá, không nhân 1000', () => {
  const items = read('AIR US', [[1, { A: 'Weight (kg)', B: 'USD/KG' }], [2, { A: '21-44', B: 4.125 }], [3, { A: '45-99', B: 3.875 }], [4, { A: '100-299', B: 3.625 }], [5, { A: '300-499', B: 2.1 }]]);
  assert.deepEqual(items.map((i) => [i.cellAddress, i.baseRate, i.currency]), [['B2', 4.13, 'USD'], ['B3', 3.88, 'USD'], ['B4', 3.63, 'USD'], ['B5', 2.1, 'USD']]);
});

test('F116 cột USD có lẫn ô 3 chữ số lẻ không bị đổi thành tiền đồng', () => {
  const items = read('EXPRESS US', [[1, { A: 'Weight (kg)', B: 'Zone 1 (USD)' }], [2, { A: '0.5', B: 12.125 }], [3, { A: '1', B: 15.25 }], [4, { A: '1.5', B: 18.375 }], [5, { A: '2', B: 21.5 }]]);
  assert.deepEqual(items.map((i) => [i.cellAddress, i.baseRate, i.currency]), [['B2', 12.13, 'USD'], ['B3', 15.25, 'USD'], ['B4', 18.38, 'USD'], ['B5', 21.5, 'USD']]);
});

test('F116 chữ "400.000" trong ô chữ vẫn là bốn trăm nghìn đồng', () => {
  const items = read('SEA EU', [[1, { A: 'Weight', B: 'ZONE 1' }], [2, { A: '21-44', B: '400.000' }], [3, { A: '45-99', B: '380.000' }]]);
  assert.deepEqual(items.map((i) => [i.cellAddress, i.baseRate, i.currency]), [['B2', 400000, 'VND'], ['B3', 380000, 'VND']]);
});

// F117: chữ "4.125" dưới tiêu đề USD có thể là 4,125 hoặc 4.125 — không tự chọn, đưa ra "ô chưa đọc". Số giả TEST.
function readAll(sheetName, rows) {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from(`<workbook xmlns:r="r"><sheets><sheet name="${sheetName}" r:id="rId1"/></sheets></workbook>`));
  const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${String(v)}</t></is></c>`);
  const xml = rows.map(([n, cells]) => `<row r="${n}">${Object.entries(cells).map(([col, v]) => cell(col + n, v)).join('')}</row>`).join('');
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${xml}</sheetData></worksheet>`));
  return new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST');
}

test('F117 cột USD toàn chữ "x.xxx" không bị lưu thành giá nghìn USD, được báo ô chưa đọc', () => {
  const r = readAll('AIR US', [[1, { A: 'Weight (kg)', B: 'USD/KG' }], [2, { A: '21-44', B: '4.125' }], [3, { A: '45-99', B: '3.875' }], [4, { A: '100-299', B: '3,625' }], [5, { A: '300-499', B: '3.375' }]]);
  assert.deepEqual(r.items.map((i) => [i.cellAddress, i.baseRate, i.currency]), []);
  const unread = (r.unreadCells || []).flatMap((u) => u.sample.map((s) => s.cellAddress)).sort();
  assert.deepEqual(unread, ['B2', 'B3', 'B4', 'B5']);
});

test('F117 tiền đồng "125.000" và giá USD ghi rõ số lẻ "1,250.50" vẫn đọc như cũ', () => {
  const vnd = readAll('AIR US', [[1, { A: 'Weight (kg)', B: 'Zone 1' }], [2, { A: '21-44', B: '125.000' }], [3, { A: '45-99', B: '118.500' }]]);
  assert.deepEqual(vnd.items.map((i) => [i.cellAddress, i.baseRate, i.currency]), [['B2', 125000, 'VND'], ['B3', 118500, 'VND']]);
  const usd = readAll('SEA US', [[1, { A: 'Weight (kg)', B: 'USD / shipment' }], [2, { A: '500-999', B: '1,250.50' }], [3, { A: '1000-1999', B: '2,100.75' }]]);
  assert.deepEqual(usd.items.map((i) => [i.cellAddress, i.baseRate, i.currency]), [['B2', 1250.5, 'USD'], ['B3', 2100.75, 'USD']]);
});

// F121: chữ trong sharedStrings phải giữ đúng như file (rich-text nhiều đoạn, số 0 đầu, "0x1A", "2E10"). Số giả TEST.
function readShared(sheetName, strings, rows) {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from(`<workbook xmlns:r="r"><sheets><sheet name="${sheetName}" r:id="rId1"/></sheets></workbook>`));
  const si = (s) => (Array.isArray(s) ? `<si>${s.map((r) => `<r><rPr><b/></rPr><t xml:space="preserve">${r}</t></r>`).join('')}</si>` : `<si><t>${s}</t></si>`);
  zip.addFile('xl/sharedStrings.xml', Buffer.from(`<sst count="${strings.length}">${strings.map(si).join('')}</sst>`));
  const xml = rows.map(([n, cells]) => `<row r="${n}">${Object.entries(cells).map(([col, i]) => `<c r="${col}${n}" t="s"><v>${i}</v></c>`).join('')}</row>`).join('');
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${xml}</sheetData></worksheet>`));
  return new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST');
}

test('F121 giá viết bằng nhiều đoạn chữ (rich-text) đọc đúng, không thành 1250 hay 1181', () => {
  const r = readShared('SEA EU', ['Weight', 'ZONE 1', '21-44', ['125.', '000'], '45-99', ['118', '.500']], [[1, { A: 0, B: 1 }], [2, { A: 2, B: 3 }], [3, { A: 4, B: 5 }]]);
  assert.deepEqual(r.items.map((i) => [i.cellAddress, i.baseRate, i.currency]), [['B2', 125000, 'VND'], ['B3', 118500, 'VND']]);
});

// Số 0 đầu ("06" → 6, "0800" → 800) giữ như cũ: các bước sau dựa vào đó và mã ZIP được bù 0 khi lưu (D20).
test('F121 chữ "0x1A", "2E10" và dấu cách giữa các đoạn rich-text giữ nguyên', () => {
  const r = readShared('TEST', ['0x1A', '2E10', ['Từ ', '21', ' tới 30 kg'], ['Phí ', '50.000', ' đ/kiện']], [[1, { A: 0, B: 1, C: 2, D: 3 }]]);
  assert.equal(r.sheetDigests[0].sampleRowsText[0], 'R1 | A1:0x1A | B1:2E10 | C1:Từ 21 tới 30 kg | D1:Phí 50.000 đ/kiện');
});

// F121b: chữ rich-text tách dòng đúng thì ô ghi chú "100-299Kg / Min 100kg" cạnh bảng không được thành tối thiểu cả sheet
// (tính dư lô 21-99 kg); câu này được đưa ra cho người duyệt như quy tắc chưa hỗ trợ
test('F121 ghi chú "Min 100kg" gắn mốc 100-299 kg không áp tối thiểu cho mốc 21-44 kg', () => {
  const r = readShared('SEA CA', ['Weight', 'ZONE 1', '21-44', '92.000', ['100-299Kg', '\nMin 100kg, Vd: Pallet 80kg vẫn tính 100kg'], '100-299', '82.000'],
    [[1, { A: 0, B: 1, D: 4 }], [2, { A: 2, B: 3 }], [3, { A: 5, B: 6 }]]);
  assert.deepEqual(r.items.map((i) => [i.cellAddress, i.minBillableWeight ?? null]), [['B2', null], ['B3', null]]);
  assert.ok(r.surcharges.some((s) => s.ruleCategory === 'UNSUPPORTED_RULE' && /Pallet 80kg/.test(s.notes || '')));
  const sheetNote = readShared('SEA CA', ['Weight', 'ZONE 1', '21-44', '92.000', 'Min 100kg cho mọi lô'], [[1, { A: 0, B: 1 }], [2, { A: 2, B: 3 }], [3, { A: 4 }]]);
  assert.deepEqual(sheetNote.items.map((i) => [i.cellAddress, i.minBillableWeight]), [['B2', 100]]);
});

// F121c: "Dim/5500" ở dòng riêng trong tiêu đề nhiều dòng của một cột chỉ áp cho cột đó; ghi chú dưới bảng áp cho cả khối
test('F121 Dim ghi trong tiêu đề nhiều dòng của một cột chỉ áp cho cột đó', () => {
  const r = readShared('AIR US', ['Weight (Kg)', 'Hàng thường', ['Cây Kiểng\nDoor - Door\n', 'Dim/5500', '\nBao cước'], '21-44', '92.000', '45-99', '87.000'],
    [[1, { B: 0, C: 1, D: 2 }], [2, { B: 3, C: 4, D: 4 }], [3, { B: 5, C: 6, D: 6 }]]);
  assert.deepEqual(r.items.map((i) => [i.cellAddress, i.dimDivisor ?? null]), [['C2', null], ['D2', 5500], ['C3', null], ['D3', 5500]]);
  const note = readShared('AIR US', ['Weight (Kg)', 'Hàng thường', 'Hàng khó', '21-44', '92.000', 'GHI CHÚ', 'Miễn phí KDC\nDIM CHIA 5000\nCó VSVX'],
    [[1, { B: 0, C: 1, D: 2 }], [2, { B: 3, C: 4, D: 4 }], [4, { B: 5, C: 6 }]]);
  assert.deepEqual(note.items.map((i) => [i.cellAddress, i.dimDivisor ?? null]), [['C2', 5000], ['D2', 5000]]);
});

// F124: ô chữ ghi ngay trong sheet (inlineStr) mà nhiều đoạn (rich-text) trước đây thành ô trống. Số giả TEST.
test('F124 ô inlineStr nhiều đoạn chữ đọc đủ, giá không mất', () => {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="SEA EU" r:id="rId1"/></sheets></workbook>'));
  const inl = (ref, s) => `<c t="inlineStr" r="${ref}"><is>${s}</is></c>`;
  const rich = (...runs) => runs.map((r) => `<r><rPr><b/></rPr><t xml:space="preserve">${r}</t></r>`).join('');
  const rows = [
    `<row r="1">${inl('A1', '<t>Weight</t>')}${inl('B1', rich('ZONE', ' 1'))}</row>`,
    `<row r="2">${inl('A2', '<t>21-44</t>')}${inl('B2', rich('125.', '000'))}</row>`,
    `<row r="3">${inl('A3', rich('45', '-99'))}${inl('B3', rich('118', '.500'))}</row>`,
  ].join('');
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>${rows}</sheetData></worksheet>`));
  const r = new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST');
  assert.deepEqual(r.items.map((i) => [i.cellAddress, i.baseRate, i.weightFrom, i.weightTo, i.destZone]), [
    ['B2', 125000, 21, 44, 'ZONE 1'],
    ['B3', 118500, 45, 99, 'ZONE 1'],
  ]);
});

// F128: cảnh báo "nặng hơn nhưng rẻ hơn" ghi theo loại tiền của bảng, không ghi tên một nhà cung cấp cụ thể. Số giả TEST.
test('F128 cảnh báo TIER_CLIFF của bảng USD ghi USD và không nhắc tên nhà cung cấp', () => {
  const { RateTableValidator } = require('../../dist/modules/parser/validators/rate-table.validator');
  const row = (cellAddress, weightFrom, weightTo, baseRate, rateUnit) => ({
    sheetName: 'AIR X', cellAddress, serviceCode: 'SVC', destZone: 'ZONE 1', weightFrom, weightTo, baseRate, rateUnit, currency: 'USD',
  });
  const wb = { items: [row('B2', 20, 20, 120, 'PER_SHIPMENT'), row('B3', 21, 44, 4, 'PER_KG')], surcharges: [], sheetCatalog: [], countryZones: [], fixedFxHints: [], specialCellMarkers: [] };
  const cliff = new RateTableValidator().validateWorkbook(wb, '2026-12-25').findings.find((f) => f.code === 'TIER_CLIFF');
  assert.ok(cliff, 'phải có cảnh báo TIER_CLIFF');
  assert.match(cliff.detailVi, /= 120 USD, .*tối thiểu 84 USD, rẻ hơn 36 USD/);
  assert.doesNotMatch(cliff.detailVi, / đ\b|MKLOG/);
});

// F129: tên sheet ghi bằng mã ký tự số trong workbook.xml phải đọc ra chữ. Số giả TEST.
test('F129 tên sheet "AIR &#272;&#7912;C" đọc thành "AIR ĐỨC"', () => {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR &#272;&#7912;C" r:id="rId1"/></sheets></workbook>'));
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Weight (kg)</t></is></c><c r="B1" t="inlineStr"><is><t>ZONE 1</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>21-44</t></is></c><c r="B2"><v>100000</v></c></row></sheetData></worksheet>'));
  const r = new ExcelParserStrategy().parseWorkbook(zip.toBuffer(), 'TEST', 'TEST');
  assert.deepEqual(r.items.map((i) => i.sheetName), ['AIR ĐỨC']);
});

// F138: ô SỐ có 4+ chữ số trước dấu chấm và đúng 3 số lẻ (vd. công thức ra 12345.678) không được đọc thành 12.345.678 ở sheet phụ phí. Số giả TEST.
test('F138 ô số "12345.678" trong sheet phụ phí giữ đúng giá trị, không nhân 1000', () => {
  const r = readAll('PHU PHI', [
    [1, { A: 'STT', B: 'Tên phụ phí', C: 'Mức phí', D: 'Ghi chú' }],
    [2, { A: 1, B: 'Phụ phí vùng sâu TEST', C: 12345.678, D: 'TEST theo bảng' }],
    [3, { A: 2, B: 'Phụ phí địa chỉ TEST', C: 1234.5, D: 'TEST' }],
    [4, { A: 3, B: 'Phụ phí pallet TEST', C: '150.000 VND', D: 'TEST' }],
  ]);
  const byName = (re) => r.surcharges.find((s) => re.test(s.commodityNameVi || ''));
  const deep = byName(/vùng sâu TEST/);
  assert.ok(deep, 'phải có phụ phí vùng sâu');
  assert.ok(Math.abs(deep.surchargeAmount - 12345.678) < 1, `đọc ${deep.surchargeAmount}`);
  const pallet = byName(/pallet TEST/);
  assert.equal(pallet.surchargeAmount, 150000);
});
