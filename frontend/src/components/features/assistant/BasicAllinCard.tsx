'use client';

import { useState } from 'react';
import { InfoTip, Select, TERM_HINTS } from '@/components/ui';
import { useBasicAllin } from '@/hooks/usePricingQueries';

const money = (v: number | null | undefined, currency: string) =>
  v === null || v === undefined ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: currency === 'VND' ? 0 : 2 });

/**
 * Basic All-in theo dịch vụ, theo mẫu báo giá đang dùng: Kg | Cước gốc | PPXD | Phí khác | VAT | All-in.
 * Hệ thống tính bằng đúng bộ tính báo giá (không phải AI). Mở ra mới tải.
 */
export function BasicAllinCard({ batchId }: { batchId: string }) {
  const [open, setOpen] = useState(false);
  const [service, setService] = useState('');
  const query = useBasicAllin(batchId, service, open);
  const data = query.data;
  const services = data?.services ?? [];
  const current = services.find((s) => s.service_code === data?.selected);
  const sheets = Array.from(new Set(services.map((s) => s.sheet)));
  const zones = services.filter((s) => s.sheet === current?.sheet);
  const currency = data?.currency ?? 'VND';

  return (
    <details
      className="rounded-xl border border-slate-200 bg-white p-4 text-sm"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold text-slate-900">Xem Basic All-in theo dịch vụ (giá vốn)</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-slate-600">
          Hệ thống tính (không phải AI), cùng cách tính với báo giá: cước gốc + PPXD + phụ phí bắt buộc đã duyệt + VAT.
          Phí có điều kiện (vùng xa, mặt hàng đặc biệt) chỉ cộng khi báo giá thật (Final All-in). Chưa có lời.
        </p>
        {query.isLoading && <p className="text-slate-600">Đang tính…</p>}
        {query.isError && <p role="alert" className="text-rose-700">Chưa tính được: {(query.error as Error).message}</p>}
        {data && services.length === 0 && <p className="text-slate-600">Bảng này chưa có dòng giá nào để tính.</p>}
        {data && current && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Sheet"
                className="max-w-full"
                value={current.sheet}
                onChange={(e) => setService(services.find((s) => s.sheet === e.target.value)?.service_code ?? '')}
              >
                {sheets.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </Select>
              {zones.length > 1 && (
                <Select aria-label="Tuyến / vùng" className="max-w-full" value={current.service_code} onChange={(e) => setService(e.target.value)}>
                  {zones.map((z) => (
                    <option key={z.service_code} value={z.service_code}>
                      {z.dest_zone || z.service_name}
                    </option>
                  ))}
                </Select>
              )}
              {query.isFetching && <span className="text-xs text-slate-500">Đang tính…</span>}
            </div>
            <p className="text-xs text-slate-700">
              {data.fees_used.length > 0 ? `Phí khác gồm: ${data.fees_used.join(', ')}.` : 'Chưa có phụ phí bắt buộc nào đã duyệt cho dịch vụ này.'}
              {data.fees_pending > 0 && (
                <b className="text-amber-800"> Còn {data.fees_pending} phụ phí bắt buộc chưa duyệt, chưa cộng vào đây.</b>
              )}
            </p>
            <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[34rem] text-right text-xs tabular-nums">
                <caption className="sr-only">Basic All-in, đơn vị {currency}/lô</caption>
                <thead className="sticky top-0 bg-slate-50 text-slate-700">
                  <tr>
                    <th scope="col" className="px-2 py-1.5 text-left font-semibold">Kg</th>
                    <th scope="col" className="px-2 py-1.5 font-semibold">Cước gốc<InfoTip text={TERM_HINTS.base} /></th>
                    <th scope="col" className="px-2 py-1.5 font-semibold">PPXD<InfoTip text={TERM_HINTS.ppxd} /></th>
                    <th scope="col" className="px-2 py-1.5 font-semibold">Phí khác<InfoTip text={TERM_HINTS.other} /></th>
                    <th scope="col" className="px-2 py-1.5 font-semibold">VAT<InfoTip text={TERM_HINTS.vat} /></th>
                    <th scope="col" className="px-2 py-1.5 font-semibold">All-in ({currency})<InfoTip text={TERM_HINTS.allin} /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.rows.map((r, i) => (
                    <tr key={`${r.weight_label}-${i}`} title={r.cell ? `Ô ${r.cell} · sheet ${current.sheet}` : undefined}>
                      <th scope="row" className="px-2 py-1 text-left font-medium text-slate-900">{r.weight_label}</th>
                      <td className="px-2 py-1">{money(r.base, currency)}</td>
                      {r.lock_reason ? (
                        <td colSpan={4} className="px-2 py-1 text-left text-amber-800">
                          Chưa tính được: {r.lock_reason}
                        </td>
                      ) : (
                        <>
                          <td className="px-2 py-1">{money(r.fuel, currency)}</td>
                          <td className="px-2 py-1">{money(r.other, currency)}</td>
                          <td className="px-2 py-1">{money(r.vat, currency)}</td>
                          <td className="px-2 py-1 font-semibold text-slate-900">{money(r.allin, currency)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
