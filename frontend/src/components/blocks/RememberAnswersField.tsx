'use client';

import { Checkbox } from '@/components/ui';

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/**
 * Lúc duyệt: có dùng câu trả lời của bảng này cho file sau của cùng đại lý không.
 * Bật thì ghi nhớ thành "Đang dùng" ngay; tắt thì lưu ở dạng Nháp, phải vào Ghi nhớ theo đại lý bấm Kích hoạt.
 */
export function RememberAnswersField({ checked, onChange }: Props) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
      <Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex flex-col gap-0.5">
        <span>Dùng câu trả lời này cho file sau của đại lý</span>
        <span className="text-xs text-slate-600">
          File sau của đại lý này được điền sẵn PPXD, VAT, quy tắc và phụ phí như bảng này; phần giá vẫn phải xem lại. Sheet không có trong
          bảng này (VD đại lý gửi riêng bảng HCM và bảng HN) vẫn giữ ghi nhớ của file trước. Bỏ chọn nếu muốn xem ghi nhớ trước, rồi bấm
          Kích hoạt ở mục Ghi nhớ theo đại lý.
        </span>
      </span>
    </label>
  );
}
