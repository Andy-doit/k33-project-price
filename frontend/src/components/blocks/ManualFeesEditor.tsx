'use client';

import { Plus, X } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui';
import { MANUAL_FEE_NAME_MAX, MANUAL_FEE_NOTE_MAX, MAX_MANUAL_FEES, emptyManualFee, type ManualFeeRow } from '@/lib/manual-fees';

interface Props {
  rows: ManualFeeRow[];
  onChange: (rows: ManualFeeRow[]) => void;
  /** Phân biệt id ô khi một trang có hai khối (Tính giá nhanh, So sánh giá) */
  idPrefix: string;
}

/**
 * "Phụ phí khác": phí không có trong file đại lý (Trucking, Fumi, phí hải quan hàng đặc biệt, phí đại lý báo riêng).
 * Chỉ Quản trị và Ops thấy khối này. Phí nhập tay chỉ cộng thêm, không mở khóa giá đang bị chặn.
 */
export function ManualFeesEditor({ rows, onChange, idPrefix }: Props) {
  const update = (key: string, patch: Partial<ManualFeeRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: string) => onChange(rows.filter((r) => r.key !== key));
  const full = rows.length >= MAX_MANUAL_FEES;

  return (
    <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
      <legend className="px-1 font-bold text-slate-700">Phụ phí khác (nhập tay)</legend>
      <p className="text-[11px] text-slate-600">
        Phí không có trong file đại lý, VD: Trucking, Fumi, phí hải quan hàng đặc biệt, phí đại lý báo riêng cho lô này. Số tiền bằng đồng, chưa VAT:
        phiếu cộng VAT thì phí cũng cộng VAT cùng tỷ lệ. Riêng bảng giá ghi cước đã gồm VAT thì máy không cộng VAT cho phí, nên gõ số đã gồm VAT.
        Phí nhập tay không mở khóa giá đang bị khóa.
      </p>
      {rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((row, i) => (
            <li key={row.key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto_auto_auto]">
              <label className="flex min-w-0 flex-col gap-1 text-slate-700">
                <span>Tên phí {i + 1}</span>
                <Input
                  id={`${idPrefix}-fee-name-${i}`}
                  value={row.name}
                  maxLength={MANUAL_FEE_NAME_MAX}
                  placeholder="VD: Phí Trucking"
                  onChange={(e) => update(row.key, { name: e.target.value })}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-slate-700">
                <span>Số tiền phí {i + 1} (đ)</span>
                <Input
                  id={`${idPrefix}-fee-amount-${i}`}
                  inputMode="numeric"
                  value={row.amount}
                  placeholder="VD: 500.000"
                  className="tabular-nums"
                  onChange={(e) => update(row.key, { amount: e.target.value })}
                />
              </label>
              <Select
                aria-label={`Cách tính phí ${i + 1}`}
                value={row.unit}
                onChange={(e) => update(row.key, { unit: e.target.value as ManualFeeRow['unit'] })}
              >
                <option value="PER_SHIPMENT">Theo lô</option>
                <option value="PER_KG">Theo kg tính cước</option>
              </Select>
              <Select
                aria-label={`Cộng lời cho phí ${i + 1}`}
                value={row.markup}
                onChange={(e) => update(row.key, { markup: e.target.value as ManualFeeRow['markup'] })}
              >
                <option value="PASS_THROUGH">Giữ nguyên số (chi hộ)</option>
                <option value="WITH_MARKUP">Cộng lời như cước</option>
              </Select>
              {/* Màn hẹp: nút bỏ phí xuống cuối dòng, sau ô ghi chú, để ghi chú không trông như của phí sau */}
              <Button variant="icon" type="button" className="max-sm:order-last max-sm:justify-self-end" aria-label={`Bỏ phí ${i + 1}`} onClick={() => remove(row.key)}>
                <X className="size-4" />
              </Button>
              <label className="flex min-w-0 flex-col gap-1 text-slate-700 sm:col-span-5">
                <span>Nguồn / ghi chú phí {i + 1} (không bắt buộc, chỉ người nội bộ thấy)</span>
                <Input
                  id={`${idPrefix}-fee-note-${i}`}
                  value={row.note}
                  maxLength={MANUAL_FEE_NOTE_MAX}
                  placeholder="VD: Đại lý báo qua Zalo 31/12"
                  onChange={(e) => update(row.key, { note: e.target.value })}
                />
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="1" type="button" disabled={full} onClick={() => onChange([...rows, emptyManualFee()])}>
          <Plus className="size-4" /> Thêm phí khác
        </Button>
        {full && <span className="text-[11px] text-slate-600">Tối đa {MAX_MANUAL_FEES} dòng.</span>}
      </div>
    </fieldset>
  );
}
