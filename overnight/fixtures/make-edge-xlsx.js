// Tạo file Excel giả (không có dữ liệu thật) để thử biên cho bộ đọc Excel
const AdmZip = require('adm-zip');
const t = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
const n = (ref, v) => `<c r="${ref}"><v>${v}</v></c>`;
const f = (ref, formula, cached) => `<c r="${ref}"><f>${formula}</f><v>${cached}</v></c>`;
const z = new AdmZip();
z.addFile('xl/workbook.xml', Buffer.from('<workbook xmlns:r="r"><sheets>' +
  '<sheet name="AIR US" r:id="rId1"/><sheet name="TRONG" r:id="rId2"/><sheet name="AN" r:id="rId3" state="hidden"/><sheet name="AIR UK" r:id="rId4"/>' +
  '</sheets></workbook>'));
// Sheet 1: ô gộp ở tiêu đề, giá bằng công thức (có giá trị lưu sẵn), một ô giá văn bản có dấu chấm
z.addFile('xl/worksheets/sheet1.xml', Buffer.from(`<worksheet><sheetData>
<row r="1">${t('A1', 'BẢNG GIÁ THỬ ĐÊM — ÁP DỤNG TỪ 01/12/2026')}</row>
<row r="2">${t('A2', 'Weight (kg)')}${t('B2', 'USA')}</row>
<row r="3">${n('A3', 1)}${n('B3', 200000)}</row>
<row r="4">${n('A4', 2)}${f('B4', 'B3+100000', 300000)}</row>
<row r="5">${n('A5', 3)}${t('B5', '400.000')}</row>
</sheetData><mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells></worksheet>`));
z.addFile('xl/worksheets/sheet2.xml', Buffer.from('<worksheet><sheetData></sheetData></worksheet>'));
z.addFile('xl/worksheets/sheet3.xml', Buffer.from(`<worksheet><sheetData>
<row r="1">${t('A1', 'Weight')}${t('B1', 'USA')}</row><row r="2">${n('A2', 1)}${n('B2', 1)}</row></sheetData></worksheet>`));
z.addFile('xl/worksheets/sheet4.xml', Buffer.from(`<worksheet><sheetData>
<row r="1">${t('A1', 'Weight')}${t('B1', 'UK')}</row>
<row r="2">${n('A2', 1)}${n('B2', 250000)}</row>
<row r="3">${n('A3', 2)}${f('B3', 'B2*1.4', '#REF!')}</row>
</sheetData></worksheet>`));
require('fs').writeFileSync(process.argv[2], z.toBuffer());
