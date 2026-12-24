/**
 * Câu báo lỗi mặc định của class-validator là tiếng Anh ("weight_kg must not be greater than 100000").
 * Đổi sang tiếng Việt kèm tên trường dễ hiểu; câu đã viết riêng (tiếng Việt) giữ nguyên.
 */
const FIELD_LABELS: Record<string, string> = {
  weight_kg: 'Cân nặng (kg)',
  length_cm: 'Chiều dài (cm)',
  width_cm: 'Chiều rộng (cm)',
  height_cm: 'Chiều cao (cm)',
  region: 'Khu vực',
  country: 'Quốc gia',
  destination_zip: 'Mã bưu chính',
  commodity_code: 'Mã loại hàng',
  item_count: 'Số món',
  package_count: 'Số kiện',
  markup_percent: 'Mức lời (%)',
  ship_date: 'Ngày gửi',
  notes: 'Ghi chú',
  reason: 'Lý do',
  editor_name: 'Tên người sửa',
  reviewer_name: 'Tên người duyệt',
  effective_from: 'Ngày bắt đầu áp dụng',
  effective_to: 'Ngày hết hạn',
  base_rate: 'Giá cước',
  vat_rate_percent: 'Mức VAT (%)',
  fuel_rate_percent: 'Mức PPXD (%)',
};

const label = (field: string) => FIELD_LABELS[field.split('.').pop() ?? field] ?? field;

const RULES: Array<[RegExp, (field: string, n: string) => string]> = [
  [/^([\w.]+) must not be greater than (\S+)$/, (f, n) => `${label(f)} không được lớn hơn ${n}.`],
  [/^([\w.]+) must not be less than (\S+)$/, (f, n) => `${label(f)} không được nhỏ hơn ${n}.`],
  [/^([\w.]+) must be shorter than or equal to (\d+) characters$/, (f, n) => `${label(f)} dài tối đa ${n} ký tự.`],
  [/^([\w.]+) must be longer than or equal to (\d+) characters$/, (f, n) => `${label(f)} cần ít nhất ${n} ký tự.`],
  [/^([\w.]+) must contain no more than (\d+) elements$/, (f, n) => `${label(f)} tối đa ${n} mục.`],
  [/^([\w.]+) must be one of the following values: (.*)$/, (f, n) => `${label(f)} chỉ nhận một trong các giá trị: ${n}.`],
  [/^([\w.]+) must be a number conforming to the specified constraints$()/, (f) => `${label(f)} phải là số.`],
  [/^([\w.]+) must be a positive number$()/, (f) => `${label(f)} phải lớn hơn 0.`],
  [/^([\w.]+) must be an integer number$()/, (f) => `${label(f)} phải là số nguyên.`],
  [/^([\w.]+) must be a string$()/, (f) => `${label(f)} phải là chữ.`],
  [/^([\w.]+) must be a boolean value$()/, (f) => `${label(f)} phải là có/không.`],
  [/^([\w.]+) must be an array$()/, (f) => `${label(f)} phải là danh sách.`],
  [/^([\w.]+) should not be empty$()/, (f) => `${label(f)} không được để trống.`],
  [/^([\w.]+) must be a valid ISO 8601 date string$()/, (f) => `${label(f)} phải là ngày dạng YYYY-MM-DD.`],
];

export function toVietnameseValidation(message: string): string {
  for (const [re, render] of RULES) {
    const m = message.match(re);
    if (m) return render(m[1], m[2]);
  }
  return message;
}
