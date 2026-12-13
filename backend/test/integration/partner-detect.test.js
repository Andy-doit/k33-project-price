const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { detectPartnerFromCompanyLines: detect } = require('../../src/domain/partner-code');

test('nhận nhà cung cấp từ dòng tên công ty trong file', () => {
  assert.equal(detect(['CÔNG TY TNHH CYL EXPRESS & LOGISTICS', 'Giá AUS']), 'CYL');
  assert.equal(detect(['CÔNG TY TNHH TMDV XUẤT NHẬP KHẨU HAPPY TRANS']), 'HAPPY_TRAINS');
});

test('nhắc tên ngoài dòng công ty, viết tắt HP, tên đường hay hai nhà thì không đoán', () => {
  assert.equal(detect(['Hàng gửi qua KANGO', 'Giao tại HP']), null);
  assert.equal(detect(['CÔNG TY ABC, 12 Lê Hồng Phong, TP. HP']), null);
  assert.equal(detect(['CÔNG TY CYL', 'CÔNG TY KANGO']), null);
});
