const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { matchesPricingRuleScope } = require('../../src/domain/pricing-engine.service');

const rate = (sheetName) => ({ partnerId: 'P', carrierCode: 'OTHER', provenance: { sheetName } });
const applies = (ruleSheet, rateSheet) => matchesPricingRuleScope({ partnerId: 'P', sourceSheetName: ruleSheet }, rate(rateSheet));

test('bảng "phụ thu" riêng áp cho các sheet cước của cùng đại lý', () => {
  for (const sheet of ['BẢNG PHỤ THU NZ (HQ + AN)', 'PHỤ THU', 'Phu thu chung ( HQ + AN) KV HN', 'Phụ Thu Hải Quan HCM', 'DS MẶT HÀNG PHỤ THU HQ&AN']) {
    assert.equal(applies(sheet, 'CT NEW ZEALAND'), true, sheet);
  }
});

test('ghi chú trên một sheet cước không lan sang sheet cước khác', () => {
  assert.equal(applies('CT MỸ', 'CT NEW ZEALAND'), false);
});
