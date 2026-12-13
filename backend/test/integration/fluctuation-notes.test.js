const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { extractFluctuationNotes } = require('../../src/modules/parser/strategies/excel/fluctuation-notes');
const { quoteCoverage, FLUCTUATION_RULE_NAME } = require('../../src/domain/quote-coverage');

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
