// File Excel giả (không có dữ liệu thật): ghi rõ "giá đã gồm VAT và PPXD" để thử câu tự chốt từ file (F42)
const AdmZip = require('adm-zip');
const t = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
const n = (ref, v) => `<c r="${ref}"><v>${v}</v></c>`;
const z = new AdmZip();
z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets><sheet name="AIR TEST" r:id="rId1"/></sheets></workbook>'));
z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
<row r="1">${t('A1', 'BẢNG GIÁ THỬ F42 — ÁP DỤNG TỪ 01/12/2026')}</row>
<row r="2">${t('A2', 'Giá đã bao gồm VAT và phụ phí xăng dầu')}</row>
<row r="3">${t('A3', 'Weight (kg)')}${t('B3', 'USA')}</row>
<row r="4">${n('A4', 1)}${n('B4', 210000)}</row>
<row r="5">${n('A5', 2)}${n('B5', 320000)}</row>
<row r="6">${n('A6', 3)}${n('B6', 430000)}</row>
</sheetData></worksheet>`));
require('fs').writeFileSync(process.argv[2], z.toBuffer());
