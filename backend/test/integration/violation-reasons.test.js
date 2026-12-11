const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseViolationReasons } = require('../../dist/domain/violation-reasons');

test('đọc được cả JSON lẫn dạng chuỗi cũ, không làm sập báo giá', () => {
  assert.deepEqual(parseViolationReasons('["UNKNOWN_VAT"]'), ['UNKNOWN_VAT']);
  assert.deepEqual(parseViolationReasons('UNKNOWN_FUEL_SURCHARGE,UNKNOWN_VAT'), ['UNKNOWN_FUEL_SURCHARGE', 'UNKNOWN_VAT']);
  assert.deepEqual(parseViolationReasons('[]'), []);
  assert.deepEqual(parseViolationReasons(null), []);
});
