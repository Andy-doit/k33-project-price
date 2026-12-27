// Đối chiếu kết quả đọc với đúng ô gốc của file KANGO và MKLOG trong tn/.
// Chạy trên bản build (dist), không database, không mạng.
const { test } = require('node:test');
const { HAS_REAL_FILES, SKIP_REASON } = require('../support/real-files');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
require('tsconfig-paths').register({ baseUrl: path.join(root, 'dist'), paths: {
  '@domain/*': ['domain/*'], '@modules/*': ['modules/*'], '@infrastructure/*': ['infrastructure/*'],
} });
require('reflect-metadata');
const dist = (p) => require(path.join(root, 'dist', p));
const { ExcelParserStrategy } = dist('modules/parser/strategies/excel-parser.strategy');
const { applySheetFixedFx } = dist('domain/sheet-fx');

const tn = path.resolve(root, '../tn');
// Cả file đối chiếu với ô gốc của file thật: không có tn/ thì bỏ qua cả file
if (!HAS_REAL_FILES) {
  test('đối chiếu với file thật', { skip: SKIP_REASON }, () => {});
  return;
}
const parse = (prefix) => {
  const file = fs.readdirSync(tn).find((n) => n.startsWith(prefix) && n.endsWith('.xlsx') && !n.includes('CHUYENTUYEN'));
  return new ExcelParserStrategy().parseWorkbook(fs.readFileSync(path.join(tn, file)), prefix, prefix);
};
const kango = parse('KANGO');
const mklog = parse('MKLOG');
const RATE = 'UPS VN - CÒN LẠI';
const FEES = 'PPPX CAC ACC UPS CON LAI';
const rule = (sheet, row, amount) =>
  kango.surcharges.find((r) => r.sourceSheetName === sheet && r.sourceRowIndex === row && r.surchargeAmount === amount);
const cell = (address) => kango.items.find((i) => i.cellAddress === address);

test('KANGO: tiền phạt thuốc cấm (B83) không bao giờ là phụ thu mặt hàng', () => {
  assert.equal(rule(RATE, 83, 23500000).ruleCategory, 'CONDITION_NOTE');
  assert(!kango.surcharges.some((r) => r.ruleCategory === 'COMMODITY' && r.surchargeAmount >= 7000000));
});

test('KANGO: hệ số quy đổi thể tích theo đúng khối cột (UPS-AD ghi 5500)', () => {
  assert.equal(cell('E22').dimDivisor, 5000);
  assert.equal(cell('R38').dimDivisor, 5500);
  assert(kango.items.every((i) => i.dimDivisor === (/^[RS]\d/.test(i.cellAddress) ? 5500 : 5000)));
});

test('KANGO: tên dịch vụ SAVER / EXPEDITED đi theo cả khối cột', () => {
  assert.match(cell('E22').destZone, /^UPS SAVER 1 · Zone 5/);
  assert.match(cell('L22').destZone, /^UPS EXPIDITED 1 · Zone 5/);
  assert.notEqual(cell('E22').destZone, cell('L22').destZone);
});

test('KANGO: cột WWEF chỉ lấy mức từ 71kg; ô mức thấp hơn được báo chưa đọc', () => {
  for (const address of ['P55', 'P56']) {
    assert.equal(cell(address).baseRate, 248000);
    assert.equal(cell(address).minBillableWeight, 71);
    assert.match(cell(address).destZone, /WWEF/);
  }
  assert.equal(cell('P53'), undefined);
  const unread = kango.unreadCells.find((u) => u.sheetName === RATE && !u.kind);
  assert.deepEqual(unread.sample.map((c) => c.cellAddress), ['P53', 'P54']);
});

test('KANGO: bảng phí phụ trội đủ 15 dòng có số tiền, tất cả chờ người kiểm', () => {
  const fees = kango.surcharges.filter((r) => r.sourceSheetName === FEES);
  assert.deepEqual(
    fees.map((r) => [r.sourceRowIndex, r.surchargeAmount]),
    [[4, 646720], [5, 721450], [6, 95410], [7, 3125030], [8, 423490], [12, 1602700], [13, 6580000], [16, 8225000],
      [17, 1128000], [18, 300800], [19, 154395], [20, 600425], [21, 7050000], [22, 23500000]],
  );
  assert(fees.every((r) => r.ruleStatusOverride === 'NEED_REVIEW' && r.ruleCategory === 'CONDITION_NOTE'));
});

test('KANGO: phụ thu trong ghi chú được giữ, miễn giảm theo mức cân không thành miễn trừ', () => {
  assert.equal(rule(RATE, 80, 1500000).surchargeUnit, 'PER_ITEM');
  assert.equal(rule(RATE, 75, 15000).surchargeUnit, 'PER_KG');
  assert.equal(rule(RATE, 57, 0).ruleCategory, 'UNSUPPORTED_RULE');
  assert(!kango.surcharges.some((r) => r.ruleCategory === 'EXEMPTION'));
});

test('câu nêu số tiền mà không thành quy tắc phải được báo ra', () => {
  const lines = mklog.unreadCells.filter((u) => u.kind === 'TEXT').flatMap((u) => u.sample.map((c) => c.value));
  assert(lines.some((l) => l.includes('+10.000/Kg')), 'phụ phí zipcode đầu 6, 7, 08 của AIR ÚC');
});

test('tỷ giá ghi trên sheet thắng tỷ giá chung, chỉ cho đúng sheet đó', () => {
  const meta = JSON.stringify({ fixedFxHints: mklog.fixedFxHints });
  const base = { AUD: 16000 };
  assert.equal(applySheetFixedFx(base, meta, 'AIR ÚC').rates.AUD, 18500);
  assert.equal(applySheetFixedFx(base, meta, 'AIR UK').rates.AUD, 16000);
  assert.equal(applySheetFixedFx(base, meta, 'AIR ÚC').assumptions[0].code, 'FILE_FIXED_FX');
});

const mk = (sheet, address) => mklog.items.find((i) => i.sheetName === sheet && i.cellAddress === address);

test('MKLOG: khối vùng xa cạnh bảng cước (AIR UK) thành phí theo mã quận, E17 không thành giá cước', () => {
  assert.equal(mk('AIR UK', 'E17'), undefined);
  const remote = mklog.surcharges.filter((r) => r.sourceSheetName === 'AIR UK' && r.ruleCategory === 'REMOTE_ZIPCODE');
  assert.equal(remote.length, 474);
  assert(remote.every((r) => r.surchargeAmount === 1200000 && r.targetRegion === 'UK'));
  assert(['BT94', 'GY1', 'IM99', 'ZE3', 'AB38'].every((zip) => remote.some((r) => r.zipcodePattern === zip)));
  const reported = mklog.unreadCells.filter((u) => u.sheetName === 'AIR UK').flatMap((u) => u.sample.map((c) => c.cellAddress));
  assert(!reported.includes('E17'), 'E17 đã thành mức phí nên không còn là ô sót');
});

test('MKLOG: hệ số cước "Dim/6000", không lấy nhầm hệ số quy cách đóng gói', () => {
  for (const [sheet, address] of [['AIR ÚC', 'C5'], ['AIR ÚC', 'I5'], ['SEA ÚC', 'B6'], ['SEA EU', 'B7']]) {
    assert.equal(mk(sheet, address).dimDivisor, 6000, sheet + '!' + address);
  }
  assert.equal(mk('AIR ÚC', 'O5').dimDivisor, undefined);
});

test('MKLOG: mã tiền viết dính số trong ô giá ("350Aud/CBM") được giữ đúng ngoại tệ', () => {
  for (const [address, value] of [['B15', 350], ['B16', 330], ['B17', 300]]) {
    assert.equal(mk('SEA ÚC', address).currency, 'AUD');
    assert.equal(mk('SEA ÚC', address).baseRate, value);
  }
});

test('MKLOG: nhãn cân ">50Kg - 99Kg" (AIR ÚC O5) được đọc', () => {
  const item = mk('AIR ÚC', 'O5');
  assert.deepEqual([item.baseRate, item.weightFrom, item.weightTo], [169000, 50, 99]);
});

test('tuyến chỉ có một ô giá phải bị hỏi', () => {
  const { RateTableValidator } = dist('modules/parser/validators/rate-table.validator');
  const singles = new RateTableValidator().validateWorkbook(mklog).findings.filter((f) => f.code === 'SINGLE_PRICE_CELL');
  assert(singles.every((f) => f.severity === 'BLOCKER'));
  assert.deepEqual(singles.map((f) => f.sheetName + '!' + f.cellAddress).sort(), ['SEA EU!G7', 'UPS!R47']);
});

test('AI hết hạn mức (429): dừng gọi sau lần đầu, báo rõ lý do', async () => {
  process.env.GEMINI_API_KEY = 'khoa-gia-de-thu';
  const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
  const realFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls += 1; return new Response('{}', { status: 429 }); };
  try {
    const gateway = new AiGatewayService();
    const digest = (name, n) => ({ sheetIndex: n, sheetName: name, extractedItemsCount: 5, extractedRulesCount: 0, sampleRowsText: ['A1=1'] });
    const out = await gateway.analyzeExcelSheets([digest('S1', 1), digest('S2', 2), digest('S3', 3), digest('S4', 4), digest('S5', 5), digest('S6', 6), digest('S7', 7)]);
    assert.equal(out.status, 'QUOTA_EXCEEDED');
    assert(calls <= 4, 'gọi ' + calls + ' lần');
    assert.match(out.errorMessage, /hết hạn mức/);
  } finally {
    global.fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
  }
});

test('Gemini hết hạn mức thì Groq đọc thay, mỗi sheet một lần, và kết quả vẫn được kiểm tra', async () => {
  process.env.GEMINI_API_KEY = 'khoa-gia-gemini';
  process.env.GROQ_API_KEY = 'khoa-gia-groq';
  const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
  const realFetch = global.fetch;
  const hosts = [];
  const answer = (sheet) => JSON.stringify([{ sheet_name: sheet, sheet_role: 'RATE_TABLE', carrier_detected: 'UPS', direction: 'EXPORT',
    fuel_status: 'UNKNOWN', vat_status: 'UNKNOWN', extracted_rules: [], ai_notes: 'thử' }]);
  global.fetch = async (url, init) => {
    hosts.push(new URL(url).host);
    if (String(url).includes('groq')) {
      const sheet = /=== SHEET "([^"]+)"/.exec(JSON.parse(init.body).messages[0].content)[1];
      return new Response(JSON.stringify({ choices: [{ message: { content: answer(sheet) } }] }), { status: 200 });
    }
    return new Response('{}', { status: 429 });
  };
  try {
    const digest = (name, n) => ({ sheetIndex: n, sheetName: name, extractedItemsCount: 5, extractedRulesCount: 0, sampleRowsText: ['A1=1'] });
    const out = await new AiGatewayService().analyzeExcelSheets([digest('S1', 1), digest('S2', 2), digest('S3', 3)]);
    assert.equal(out.status, 'SUCCESS');
    assert.deepEqual(out.insights.map((i) => i.sheet_name).sort(), ['S1', 'S2', 'S3']);
    assert(hosts.filter((h) => h.includes('google')).length <= 2, 'Gemini bị gọi lại nhiều lần');
  } finally {
    global.fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
  }
});

test('MKLOG YẾN BẢO HIỂM: "CAD-YEN SAO BH" là tên nước; giá là VND theo kiện, không phải triệu CAD', () => {
  const yen = mklog.items.filter((i) => i.sheetName === 'YẾN BẢO HIỂM');
  assert.equal(yen.length, 56);
  assert(yen.every((i) => i.currency === 'VND' && i.rateUnit === 'PER_SHIPMENT'));
  assert.equal(yen.find((i) => i.cellAddress === 'E4').baseRate, 4400000);
});

test('Đọc lại ô gốc: 4 file mẫu không lệch ô nào; giá lưu khác file gốc thì bị báo', () => {
  const { findReadbackMismatches } = dist('modules/parser/unread-cells');
  for (const out of [kango, mklog]) {
    assert(!out.unreadCells.some((u) => u.kind === 'READBACK'));
  }
  const grid = { 4: { 5: { ref: 'E4', val: '1.200.000' }, 6: { ref: 'F4', val: '350AUD' } } };
  const ok = [
    { cellAddress: 'E4', rowIndex: 4, colIndex: 5, baseRate: 1200000, currency: 'VND' },
    { cellAddress: 'F4', rowIndex: 4, colIndex: 6, baseRate: 350, currency: 'AUD' },
  ];
  assert.equal(findReadbackMismatches('S', grid, ok), null);
  const bad = findReadbackMismatches('S', grid, [{ ...ok[0], baseRate: 1200 }, { ...ok[1], colIndex: 9 }]);
  assert.equal(bad.kind, 'READBACK');
  assert.equal(bad.count, 2);
});

test('hai dòng cùng nhận một mốc cân ("100 - 300Kg" rồi "300 - 999Kg") bị báo, không chọn lặng lẽ', () => {
  const { RateTableValidator } = dist('modules/parser/validators/rate-table.validator');
  const { findings } = new RateTableValidator().validateWorkbook(mklog);
  const overlap = findings.filter((f) => f.code === 'WEIGHT_OVERLAP' && f.sheetName === 'SEA ÚC');
  assert.equal(overlap.length, 1);
  assert.equal(overlap[0].cellAddress, 'B8');
  assert.match(overlap[0].detailVi, /47\.000/);
});

test('MKLOG AIR US: "Dim/5500" ghi trong tiêu đề riêng của cột Cây Kiểng chỉ áp cho cột đó, không suy ra cả sheet', () => {
  const air = mklog.items.filter((i) => i.sheetName === 'AIR US');
  const col = (i) => i.cellAddress.replace(/\d+/g, '');
  const kieng = air.filter((i) => col(i) === 'J');
  assert(kieng.length > 0);
  assert(kieng.every((i) => i.dimDivisor === 5500));
  assert(air.filter((i) => col(i) !== 'J').every((i) => i.dimDivisor == null));
});

test('MKLOG: sheet ghi DIM chung thì mọi cột dùng chung; sheet không ghi thì để trống để hỏi', () => {
  const dimOf = (sheet) => new Set(mklog.items.filter((i) => i.sheetName === sheet).map((i) => i.dimDivisor ?? null));
  assert.deepEqual([...dimOf('SEA EU')], [6000]);
  assert.deepEqual([...dimOf('SEA ÚC')], [6000]);
  assert.deepEqual([...dimOf('UPS')], [null]);
  assert.deepEqual([...dimOf('AIR NZL')], [null]);
});

test('phiếu gửi khách: không có tên đại lý, mã dịch vụ hay địa chỉ ô; các dòng cộng đúng bằng tổng kể cả khi có lãi', () => {
  const { buildCustomerView, isLocalDelivery } = dist('modules/quote/customer-view');
  const view = buildCustomerView({
    total: 1_200_000,
    hiddenNames: ['KANGO'],
    serviceTexts: ['UPS SAVER 1 · Zone 5 · 3 - 5 Day', 'UPS VN - CÒN LẠI'],
    breakdown: [
      { code: 'BASE_FREIGHT', labelVi: 'Cước cơ bản', amount: 900_000, status: 'CHARGED' },
      { code: 'FUEL_SURCHARGE', labelVi: 'PPXD', amount: 100_000, status: 'CHARGED' },
      { code: 'MANDATORY_1', labelVi: 'Phí KANGO sheet UPS ô B16', amount: 50_000, status: 'CHARGED' },
      { code: 'VAT', labelVi: 'VAT', amount: 0, status: 'INCLUDED' },
      { code: 'VAT_8', labelVi: 'Thuế GTGT (VAT 8%)', amount: 84_000, status: 'CHARGED' },
    ],
  });
  assert.equal(view.service_name, 'UPS');
  assert.equal(view.delivery_time, '3–5 ngày');
  assert.equal(view.lines.reduce((sum, l) => sum + (l.amount ?? 0), 0), 1_200_000);
  // Chỉ một dòng có tiền: tiền VAT/phụ phí % tính trên giá mua, ghi ra là lộ giá mua
  assert.deepEqual(view.lines.filter((l) => l.amount !== null).map((l) => l.amount), [1_200_000]);
  assert.ok(view.lines.filter((l) => l.amount === null).every((l) => l.note === 'Đã gồm trong cước'));
  assert.doesNotMatch(JSON.stringify(view), /KANGO|B16|sheet|_MZ_/i);
  assert.equal(isLocalDelivery('PHÍ GIAO NỘI ĐỊA US / TRUCKING · Zipcode 3 , 4'), true);
  assert.equal(isLocalDelivery('PALLET / TRUCKING · Phí Trucking Check Case'), false);
});

test('hỏi nhanh có nêu loại hàng: bỏ dòng giá riêng loại hàng khác, giữ giá chung', () => {
  const { filterByAskedGoods } = dist('modules/quote/customer-view');
  const rows = [
    { id: 'tap-hoa', dest_zone: 'MALAYSIA SEA · TẠP HÓA - THỰC PHẨM' },
    { id: 'my-pham', dest_zone: 'MALAYSIA SEA · MỸ PHẨM' },
    { id: 'chung', dest_zone: 'MALAYSIA AIR' },
  ];
  const asked = filterByAskedGoods(rows, 'Malaysia 30kg mỹ phẩm');
  assert.deepEqual(asked.options.map((r) => r.id), ['my-pham', 'chung']);
  assert.deepEqual(asked.goods, ['Mỹ phẩm']);
  assert.equal(filterByAskedGoods(rows, 'Malaysia 30kg').goods, null);
  // Không có dòng nào khớp thì không giấu hết kết quả
  assert.equal(filterByAskedGoods([rows[0]], 'mỹ phẩm').options.length, 1);
});

test('nơi gửi lấy theo dòng tiêu đề bảng, bỏ dòng địa chỉ văn phòng và ghi chú', () => {
  const { originFromTitleLines } = dist('domain/origin');
  const sea = [
    'CÔNG TY TNHH TMDV XUẤT NHẬP KHẨU HAPPY TRANS',
    '🏢 VP HCM: 40 đường 3D, KDC Vĩnh Lộc, TP. Hồ Chí Minh',
    '🏢 VP Hà Nội: 92 Trần Vỹ, Cầu Giấy, TP. Hà Nội',
    'BẢNG BÁO GIÁ VẬN CHUYỂN ĐƯỜNG BIỂN CHÍNH NGẠCH HCM ĐI THÁI LAN',
    '7. Hàng đi từ Hà Nội phí nội địa +5000 VNĐ/kg',
  ];
  assert.equal(originFromTitleLines(sea), 'HCM');
  // Tiêu đề không nêu nơi gửi: không đoán theo địa chỉ văn phòng
  assert.equal(originFromTitleLines([sea[1], sea[2], 'BẢNG BÁO GIÁ VẬN CHUYỂN ĐƯỜNG BỘ ĐI LÀO']), null);
});

test('hỏi nhanh khi không có AI: "mỹ phẩm" là loại hàng, không phải nước Mỹ; nhận ra các nước Đông Nam Á', () => {
  const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
  const parse = (q) => new AiGatewayService()['fallbackParseNaturalQuoteQuery'](q);
  assert.equal(parse('Malaysia 30kg mỹ phẩm').country, 'Malaysia');
  assert.equal(parse('gửi 30kg mỹ phẩm').country, null);
  assert.equal(parse('đi Mỹ 5kg').country, 'USA');
  assert.equal(parse('Thái 30.2kg').country, 'Thailand');
  assert.equal(parse('Campuchia 2kg').country, 'Cambodia');
  assert.equal(parse('gửi 5kg đi New Zealand').country, 'New Zealand');
});

test('F325: hỏi nhanh khi không có AI nhận ra Hồng Kông, Ma Cao, Ấn Độ, Indonesia, Philippines (tên Việt và Anh)', () => {
  const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
  const parse = (q) => new AiGatewayService()['fallbackParseNaturalQuoteQuery'](q);
  for (const [q, country] of [
    ['đi Hồng Kông 5kg', 'Hong Kong'], ['Hong Kong 3kg', 'Hong Kong'],
    ['Ma Cao 1kg', 'Macau'], ['gửi Macau 4kg', 'Macau'],
    ['Ấn Độ 10kg', 'India'], ['India 2kg', 'India'],
    ['Indonesia 7kg', 'Indonesia'], ['Philippines 6kg', 'Philippines'],
  ]) assert.equal(parse(q).country, country, q);
  // "in" tiếng Anh không phải Ấn Độ; câu có Trung Quốc vẫn là Trung Quốc
  assert.equal(parse('rates in USD 5kg').country, null);
  assert.equal(parse('Trung Quốc 5kg').country, 'China');
  // "HK" đứng riêng hay là "hàng không"; câu nhắc cả nước đã có từ trước thì vẫn ra nước đó
  assert.equal(parse('HK 2kg').country, null);
  assert.equal(parse('gửi HK đi Đức 5kg').country, 'Germany');
  assert.equal(parse('hk Hàn Quốc 3kg').country, 'Korea');
  assert.equal(parse('Trung Quốc qua Hồng Kông 10kg').country, 'China');
  assert.equal(parse('Đài Loan, Ma Cao 2kg').country, 'Taiwan');
});

test('khoảng phí viết tắt "100 - 300.000" là 100.000–300.000, không phải 100 đ', () => {
  const { parseSurchargeTiers } = dist('modules/parser/strategies/excel/money-detect');
  const tiers = (s) => JSON.parse(parseSurchargeTiers(s, 'VND') ?? '{}');
  assert.deepEqual([tiers('30.000/Kg + 100 - 300.000/Kiện').rangeMin, tiers('30.000/Kg + 100 - 300.000/Kiện').rangeMax], [100000, 300000]);
  assert.equal(tiers('100.000 - 300.000/Kiện').rangeMin, 100000);
  assert.equal(tiers('500 - 1.000.000/Máy').rangeMin, 500000);
  // Nhân lên vượt số sau: không đoán, bỏ khoảng để người duyệt xem
  assert.equal(tiers('900 - 300.000/Kiện').rangeMin, undefined);
});

test('F98: câu hỏi nhanh "1.200kg" không đọc thành 1,2 kg (không đoán số nghìn kiểu Việt)', async () => {
  const { AiGatewayService } = dist('infrastructure/ai-gateway/ai-gateway.service');
  const gw = new AiGatewayService();
  const amb = await gw.parseNaturalQuoteQuery('đi Mỹ 1.200kg');
  assert.equal(amb.weight_kg, null);
  assert.match(amb.intent_summary, /1200 kg hay 1,200 kg/);
  assert.doesNotMatch(amb.intent_summary, /\(1\.2 kg\)/);
  // Số lẻ và số viết liền vẫn đọc như cũ
  assert.equal((await gw.parseNaturalQuoteQuery('đi Mỹ 1200kg')).weight_kg, 1200);
  assert.equal((await gw.parseNaturalQuoteQuery('đi Mỹ 2,5kg')).weight_kg, 2.5);
  assert.equal((await gw.parseNaturalQuoteQuery('Thái 30.2kg')).weight_kg, 30.2);
});

test('F99: câu ghi chú có số kèm "$" thành phụ phí USD (như các phụ phí khác), không lưu mã "$" thô', () => {
  const { moneyLineRules } = dist('modules/parser/review-candidates');
  const sheet = (value) => [{ sheetName: 'TEST', kind: 'TEXT', count: 1, sample: [{ cellAddress: 'B9', value }] }];
  assert.equal(moneyLineRules(sheet('Yêu cầu chữ ký người nhận 5$'), 'NCC_TEST').rules[0].currency, 'USD');
  assert.equal(moneyLineRules(sheet('Phụ thu A$7/kiện'), 'NCC_TEST').rules[0].currency, 'AUD');
  assert.equal(moneyLineRules(sheet('Phụ thu 50.000đ/kiện'), 'NCC_TEST').rules[0].currency, 'VND');
});
