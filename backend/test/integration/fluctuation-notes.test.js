const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { extractFluctuationNotes, truckColumnNotes } = require('../../src/modules/parser/strategies/excel/fluctuation-notes');
const { quoteCoverage, FLUCTUATION_RULE_NAME, TRUCKING_RULE_NAME } = require('../../src/domain/quote-coverage');

const grid = (cells) =>
  Object.entries(cells).reduce((g, [ref, val]) => {
    const [, letters, row] = ref.match(/^([A-Z])(\d+)$/);
    (g[Number(row)] ??= {})[letters.charCodeAt(0) - 65] = { val: String(val), ref };
    return g;
  }, {});

test('bảng phí biến động theo nước thành một lưu ý, không thành giá cước', () => {
  const rules = extractFluctuationNotes(
    grid({
      A5: 'Phí biến động theo nước', P5: 'Destination Country', Q5: 'Zone', R5: 'phí biến động chưa bao gồm PPXD và VAT',
      P6: 'China', Q6: 'Z1', R6: 3000, P7: 'Macau', Q7: 'Z1', R7: 3000, P8: 'Albania', Q8: 'Z2', R8: 37000,
    }),
    'GIÁ DHL',
    'HP',
  );
  assert.equal(rules.length, 1);
  assert.equal(rules[0].surchargeAmount, 0);
  assert.equal(rules[0].commodityNameVi, FLUCTUATION_RULE_NAME);
  assert.match(rules[0].notes, /3\.000\/kg — China, Macau; 37\.000\/kg — Albania/);
});

test('câu "chưa bao gồm phí biến động" đủ để cảnh báo; "đã có phí biến động" thì không', () => {
  const excluded = extractFluctuationNotes(grid({ A1: 'Bảng giá đã bao gồm VAT, CHƯA BAO GỒM PHÍ BIẾN ĐỘNG' }), 'CHÂU Á', 'HP');
  assert.equal(excluded.length, 1);
  assert.equal(extractFluctuationNotes(grid({ A1: 'Zone 7 CANADA ĐÃ CÓ PHÍ BIẾN ĐỘNG' }), 'DHL', 'HP').length, 0);
});

test('báo giá của sheet đó cảnh báo, kể cả khi lưu ý đã được duyệt', () => {
  const context = {
    heldRules: [], priceSheets: ['DHL', 'UPS'], unread: [], dimUnknownSheets: [],
    limitRules: [{ ruleCategory: 'UNSUPPORTED_RULE', sourceSheetName: 'DHL', notes: '', commodityNameVi: FLUCTUATION_RULE_NAME }],
  };
  const codes = (sheet) => quoteCoverage(context, sheet, { weightKg: 1 }).assumptions.map((a) => a.code);
  assert.ok(codes('DHL').includes('FLUCTUATION_FEE_NOT_INCLUDED'));
  assert.ok(!codes('UPS').includes('FLUCTUATION_FEE_NOT_INCLUDED'));
});

test('bảng mã vùng của nước khác không thành cảnh báo cho báo giá này', () => {
  const context = {
    heldRules: [], priceSheets: ['US'], dimUnknownSheets: [],
    unread: [{ kind: 'ZONE', sheetName: 'ZONE AUSPOST', region: 'AU', count: 10, sample: [] }],
  };
  const warns = (region) =>
    quoteCoverage(context, 'US', { weightKg: 1 }, 5000, region).assumptions.some((a) => a.code === 'UNREAD_FEE_CELLS');
  assert.equal(warns('USA'), false);
  assert.equal(warns('AU'), true);
  assert.equal(warns('MULTI_ZONE'), true);
});

test('phí cao điểm, nhu cầu, môi trường và trucking để ngoài giá đều thành lưu ý', () => {
  const names = (text) => extractFluctuationNotes(grid({ A1: text }), 'S', 'P').map((r) => r.commodityNameVi);
  for (const text of [
    '- Giá trên chưa bao gồm FSC & VAT, phụ phí mùa cao điểm ( File đính kèm)',
    'Giá trên chưa bao gồm phí môi trường 6.000vnđ/kg và phí nhu cầu',
    'Phụ phí biến động ( Surge Fee) chưa bao gồmPhụ phí xăng đầu và VAT',
  ]) assert.deepEqual(names(text), [FLUCTUATION_RULE_NAME], text);
  assert.deepEqual(names('SEA BAO THUẾ / Chưa Bao Gồm Phí Trucking + Phụ Phí Xuất HQ'), [TRUCKING_RULE_NAME]);
  for (const text of [
    'Bảng giá đã bao gồm PPXD và phí mùa cao điểm - chưa bao gồm 8% VAT',
    'Giá trên đã bao gồm FSC, phí dân cư, phí mùa cao điểm và VSVX.',
    'chưa bao gồm VAT, đã bao gồm phí cao điểm và trucking',
  ]) assert.deepEqual(names(text), [], text);
});

test('"không giao được, kiểm tra phí trucking" không phải là khoản để ngoài giá', () => {
  const rules = extractFluctuationNotes(grid({ A1: 'Nếu kiện hàng không giao bằng DPD được, vui lòng kiểm tra phí trucking' }), 'UK', 'P');
  assert.equal(rules.length, 0);
});

test('phí giao, lấy hàng để ngoài giá thành lưu ý; "phí phát sinh" thì không', () => {
  const names = (text) => extractFluctuationNotes(grid({ A1: text }), 'S', 'P').map((r) => r.commodityNameVi);
  for (const text of [
    '2. Giá trên chưa bao gồm phí phát tại Philipppines.',
    '- Giá Metro Manila chưa bao gồm phí Ship',
    'Giá hàng nhập từ Malaysia chưa bao gồm phí pick up và phí phát (Liên hệ CS)',
  ]) assert.deepEqual(names(text), [TRUCKING_RULE_NAME], text);
  assert.deepEqual(names('Giá chưa bao gồm phí phát sinh nếu có'), []);
  assert.deepEqual(names('chưa bao gồm VAT, GIÁ ĐÃ BAO GỒM PHÍ SHIP NỘI ĐỊA'), []);
});

test('cột ghi "+ phí truck" chỉ khóa báo giá của đúng dịch vụ cột đó', () => {
  const item = (serviceCode, destZone, rowIndex) => ({ sheetName: 'AIR EU', serviceCode, destZone, rowIndex, cellAddress: `B${rowIndex}` });
  const rules = truckColumnNotes(
    [item('EU_DHL', 'Germany (DE)', 49), item('EU_TRUCK', 'AIR-EU-TRUCKING · CƯỚC /KG + PHÍ TRUCK', 50), item('EU_TRUCK', 'AIR-EU-TRUCKING · CƯỚC /KG + PHÍ TRUCK', 49)],
    [],
    'WL',
  );
  assert.equal(rules.length, 1);
  assert.equal(rules[0].serviceCode, 'EU_TRUCK');
  assert.equal(rules[0].sourceRowIndex, 49);
  assert.equal(rules[0].commodityNameVi, TRUCKING_RULE_NAME);
  // Sheet đã có lưu ý trucking chung thì không cần thêm
  assert.equal(truckColumnNotes([item('EU_TRUCK', 'CƯỚC /KG + PHÍ TRUCK', 50)], [{ ...rules[0], serviceCode: undefined }], 'WL').length, 0);

  const context = { heldRules: [], priceSheets: ['AIR EU'], unread: [], dimUnknownSheets: [], limitRules: rules };
  const codes = (svc) => quoteCoverage(context, 'AIR EU', { weightKg: 30 }, 5000, 'EU', undefined, svc).assumptions.map((a) => a.code);
  assert.ok(codes('EU_TRUCK').includes('TRUCKING_FEE_NOT_INCLUDED'));
  assert.ok(!codes('EU_DHL').includes('TRUCKING_FEE_NOT_INCLUDED'));
});
