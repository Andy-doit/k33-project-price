'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui';
import { QuoteLetterhead, QuoteTerms } from '@/components/blocks/QuoteLetterhead';
import { fetchApi } from '@/lib/api-client';
import { formatAmount } from '@/lib/money';
import { formatKg } from '@/lib/weight';
import { formatDateTime, formatPlainDate, formatStoredUtc } from '@/lib/datetime';
import { estimateNote, missingForFinalPrice } from '@/lib/export-gate';
import type { QuoteDocumentSettings } from '@/hooks/useWorkspace';

/** Đúng những gì máy chủ cho khách xem qua link (không giá vốn, không tên đại lý) */
export interface PublicQuoteData {
  snapshot_code: string;
  created_at: string;
  customer_name: string | null;
  prepared_by: string | null;
  currency: string | null;
  chargeable_weight_kg: number;
  total: number;
  vat_included: boolean;
  shipment: { country: string | null; destination_zip: string | null; length_cm: number | null; width_cm: number | null; height_cm: number | null };
  customer_view: {
    service_name: string;
    delivery_time: string | null;
    area_note: string | null;
    destination_country: string | null;
    origin: string | null;
    valid_until: string | null;
    extra_costs_possible: boolean;
    lines: Array<{ label: string; amount: number | null; note: string | null }>;
  };
  document: QuoteDocumentSettings;
  /** null khi xem trong cổng khách (không qua link) */
  link_expires_at: string | null;
}

/** Trang khách mở từ link báo giá: chỉ đọc, in được, không cần đăng nhập. */
export function PublicQuote({ token }: { token: string }) {
  const { data: q, isPending, error } = useQuery({
    queryKey: ['public-quote', token],
    queryFn: ({ signal }) => fetchApi<PublicQuoteData>(`/api/v1/public/quotes/${encodeURIComponent(token)}`, { signal }),
    retry: false,
    refetchOnWindowFocus: false,
  });

  if (isPending) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-sm text-slate-500">
        <p role="status">Đang mở báo giá…</p>
      </main>
    );
  }
  if (error || !q) {
    return (
      <main className="mx-auto max-w-2xl p-6">
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {error instanceof Error ? error.message : 'Không mở được báo giá này.'}
        </div>
      </main>
    );
  }

  return (
    <main>
      <CustomerQuoteView q={q} />
    </main>
  );
}

/** Phiếu như khách thấy: dùng cho trang link và cổng khách. */
export function CustomerQuoteView({ q, actions }: { q: PublicQuoteData; actions?: React.ReactNode }) {
  const v = q.customer_view;
  const missing = missingForFinalPrice({
    country: q.shipment.country ?? undefined,
    destinationZip: q.shipment.destination_zip ?? undefined,
    lengthCm: q.shipment.length_cm ?? undefined,
    widthCm: q.shipment.width_cm ?? undefined,
    heightCm: q.shipment.height_cm ?? undefined,
  });

  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-5 bg-white p-6 sm:my-6 sm:rounded-xl sm:border sm:border-slate-200 print:my-0 print:border-0">
      {/* Điện thoại: nút In xuống dưới phần đầu phiếu, để tiêu đề và mã phiếu không bị ép vào nửa màn hình */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <QuoteLetterhead doc={q.document} />
          <h1 className="mt-3 text-lg font-bold text-slate-900">PHIẾU BÁO GIÁ VẬN CHUYỂN QUỐC TẾ</h1>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Mã phiếu: <strong>{q.snapshot_code}</strong> · Ngày lập: {formatStoredUtc(q.created_at)}
            {q.prepared_by && <> · Người lập: {q.prepared_by}</>}
          </div>
          {q.customer_name && (
            <div className="mt-1 text-sm text-slate-900">
              Kính gửi: <strong>{q.customer_name}</strong>
            </div>
          )}
          {v.valid_until && (
            <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">Báo giá có hiệu lực đến: {formatPlainDate(v.valid_until)}</div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 print:hidden">
          <Button variant="dark" type="button" onClick={() => window.print()}>
            <Printer className="size-4" /> In / Lưu PDF
          </Button>
          {actions}
        </div>
      </div>

      {missing.length > 0 && <p className="text-sm font-bold text-amber-800">{estimateNote(missing)}</p>}

      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-slate-500">Nước nhận</dt>
          <dd className="mt-0.5 font-bold text-slate-900">{v.destination_country ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Dịch vụ</dt>
          <dd className="mt-0.5 font-bold text-slate-900">
            {v.service_name}
            {v.delivery_time ? ` · ${v.delivery_time}` : ''}
          </dd>
          {v.area_note && <dd className="text-[11px] text-amber-800">{v.area_note}</dd>}
        </div>
        {v.origin && (
          <div>
            <dt className="text-slate-500">Nhận hàng tại</dt>
            <dd className="mt-0.5 font-bold text-slate-900">Kho {v.origin}</dd>
          </div>
        )}
        <div>
          <dt className="text-slate-500">Cân tính cước</dt>
          <dd className="mt-0.5 font-bold text-slate-900 tabular-nums">{formatKg(q.chargeable_weight_kg)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Tổng cước {q.vat_included ? '(đã gồm VAT)' : '(chưa gồm VAT)'}</dt>
          <dd className="mt-0.5 font-bold text-emerald-700 tabular-nums">{formatAmount(q.total, q.currency)}</dd>
        </div>
      </dl>

      <div className="overflow-hidden rounded-lg border border-slate-200 text-xs">
        <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-700">Chi tiết khoản mục</div>
        <ul className="divide-y divide-slate-100">
          {v.lines.map((line, i) => (
            <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="font-medium text-slate-800">{line.label}</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {line.amount === null ? <span className="font-medium text-slate-500">{line.note ?? '—'}</span> : formatAmount(line.amount, q.currency)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {v.extra_costs_possible && <p className="text-xs text-slate-600">* Chưa gồm phụ phí phát sinh theo hàng hóa, kích thước và địa chỉ nhận (nếu có).</p>}
      <QuoteTerms terms={q.document.terms} />
      {q.link_expires_at && <p className="text-[11px] text-slate-500 print:hidden">Link này mở được đến {formatDateTime(q.link_expires_at)}.</p>}
    </article>
  );
}
