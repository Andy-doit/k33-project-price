'use client';

import React from 'react';
import type { QuoteDocumentSettings } from '@/hooks/useWorkspace';

/** Đầu phiếu báo giá: logo + tên công ty + các ô liên hệ Quản trị đã nhập (ô rỗng không in). */
export function QuoteLetterhead({ doc }: { doc: QuoteDocumentSettings | undefined }) {
  const name = doc?.company_name || 'K33 Express & Logistics';
  const contacts = [
    doc?.address,
    doc?.phone ? `ĐT: ${doc.phone}` : '',
    doc?.email,
    doc?.website,
    doc?.tax_code ? `MST: ${doc.tax_code}` : '',
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-3">
      {doc?.logo_data_url && (
        // Ảnh do Quản trị tải lên, lưu dạng data URL nên không qua tối ưu ảnh của Next
        // eslint-disable-next-line @next/next/no-img-element
        <img src={doc.logo_data_url} alt={`Logo ${name}`} className="h-12 w-auto max-w-32 shrink-0 object-contain" />
      )}
      <div className="min-w-0">
        <div className="text-sm font-bold uppercase text-blue-700">{name}</div>
        {contacts.length > 0 && <div className="text-[11px] text-slate-600 [overflow-wrap:anywhere]">{contacts.join(' · ')}</div>}
      </div>
    </div>
  );
}

/** Điều khoản cuối phiếu, mỗi dòng một ý; không nhập thì không in. */
export function QuoteTerms({ terms }: { terms: string | undefined }) {
  const lines = (terms ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <div className="text-[11px] text-slate-600">
      <div className="font-bold text-slate-700">Điều khoản</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
