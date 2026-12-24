'use client';

import React from 'react';
import { AlertCircle } from 'lucide-react';
import { useActiveMandatoryFees } from '@/hooks/usePricingQueries';
import { formatSurcharge } from '@/lib/money';

export function MandatoryFeesCard() {
  const { data: fees = [], isLoading } = useActiveMandatoryFees(true);

  if (isLoading || fees.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Phụ phí bắt buộc đang áp dụng nhưng chưa gồm trong đơn giá"
      className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 space-y-2.5 text-xs"
    >
      <div className="flex items-start gap-2">
        <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h3 className="font-bold text-amber-950">
            Lưu ý Phụ phí bắt buộc chưa bao gồm trong đơn giá P0 ({fees.length} khoản đang ACTIVE)
          </h3>
          <p className="text-[11px] text-amber-900">
            Theo ghi chú file gốc đối tác (không được bỏ qua khi báo giá All-in):
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {fees.map((fee) => (
          <div
            key={fee.id}
            className="bg-white/90 border border-amber-200/80 rounded-md px-3 py-2 flex flex-col justify-between gap-1"
          >
            <div className="font-semibold text-slate-800">{fee.commodity_name_vi || fee.commodity_code}</div>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-rose-700 tabular-nums">
                +{formatSurcharge(fee.surcharge_amount, fee.surcharge_unit, fee.currency)}
              </span>
              <span className="text-slate-500">
                {fee.partner_id} · Dòng {fee.source_row_index ?? '—'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
