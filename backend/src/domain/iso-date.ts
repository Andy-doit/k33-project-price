import { BadRequestException } from '@nestjs/common';

/** Ngày hiệu lực được so sánh bằng chuỗi, nên chữ lạ ("mai") sẽ treo bảng giá mà không ai biết */
export function assertIsoDate(value: string | undefined | null, label: string): void {
  const text = value?.trim();
  if (!text) return;
  const real = /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().startsWith(text);
  if (!real) throw new BadRequestException(`${label} "${text}" không hợp lệ. Nhập theo dạng năm-tháng-ngày, ví dụ 2026-12-14.`);
}
