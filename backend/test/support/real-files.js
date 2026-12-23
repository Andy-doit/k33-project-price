// File bảng giá thật nằm ở tn/ (không đưa lên git vì repo công khai).
// Máy không có tn/ (CI trên GitHub) thì các test cần file thật được bỏ qua kèm lý do, không báo lỗi.
const fs = require('node:fs');
const path = require('node:path');

const REAL_FILES_DIR = path.resolve(__dirname, '../../../tn');
const HAS_REAL_FILES = fs.existsSync(REAL_FILES_DIR) && fs.readdirSync(REAL_FILES_DIR).some((n) => n.endsWith('.xlsx'));
const SKIP_REASON = 'cần file bảng giá thật trong tn/ (máy này không có)';
/** Truyền làm tham số thứ hai của test(): test('…', needsRealFiles, () => …) */
const needsRealFiles = HAS_REAL_FILES ? {} : { skip: SKIP_REASON };

module.exports = { REAL_FILES_DIR, HAS_REAL_FILES, SKIP_REASON, needsRealFiles };
