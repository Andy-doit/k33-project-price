'use client';

import React, { useState } from 'react';
import { ArrowLeft, KeyRound, LogOut, Send } from 'lucide-react';
import { Button, Input, TextArea } from '@/components/ui';
import { ChangePasswordDialog } from '@/components/features/admin/ChangePasswordDialog';
import { CustomerQuoteView } from '@/components/features/PublicQuote';
import { usePortalQuote, usePortalSummary, useSendQuoteRequest, type QuoteRequest } from '@/hooks/useQuoteRequests';
import type { CurrentUser } from '@/hooks/useAuth';
import { formatDateTime } from '@/lib/datetime';
import { formatKg, MAX_PACKAGES, MIN_WEIGHT_KG, parsePackageCount, parseSizeCm, parseWeightKg, WEIGHT_HINT } from '@/lib/weight';
import type { ToastNotice } from '@/types/pricing';

const STATUS: Record<QuoteRequest['status'], { label: string; cls: string }> = {
  OPEN: { label: 'Đang chờ báo giá', cls: 'bg-amber-100 text-amber-900' },
  QUOTED: { label: 'Đã có báo giá', cls: 'bg-emerald-100 text-emerald-800' },
  CLOSED: { label: 'Đã đóng', cls: 'bg-slate-100 text-slate-700' },
};

/** Số kiện: chỉ nhận số nguyên viết liền ("1000"); "1.000" hay "2,5" không đoán mà bắt gõ lại */
const EMPTY = { country: '', zip: '', weight: '', length: '', width: '', height: '', packages: '', goods: '', note: '' };

/** Cổng khách: gửi yêu cầu báo giá và xem báo giá K33 đã trả lời. Không có giá vốn, không có màn nội bộ. */
export function CustomerPortal({ me, onLogout }: { me: CurrentUser; onLogout: () => void }) {
  const { data, isPending, isError, error } = usePortalSummary();
  const send = useSendQuoteRequest();
  const [form, setForm] = useState(EMPTY);
  const [notice, setNotice] = useState<ToastNotice | null>(null);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const quote = usePortalQuote(openCode);

  const set = (k: keyof typeof EMPTY, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const weight = parseWeightKg(form.weight) ?? undefined;
  /** Đã gõ mà không đọc được thành số > 0 thì nói ngay cạnh ô, không chỉ khóa nút */
  // Cùng giới hạn với màn tính giá của Sales: gửi được thì báo giá được đúng số đó
  const weightBad = form.weight.trim() !== '' && (!weight || weight < MIN_WEIGHT_KG);
  const dimTexts = [form.length, form.width, form.height];
  const dims = dimTexts.map((t) => parseSizeCm(t) ?? undefined);
  /** Đã gõ mà không đọc được ("50cm", "1.200") thì báo, không gửi thiếu kích thước mà không nói */
  const dimsBad = dimTexts.some((t, i) => t.trim() !== '' && !dims[i]);
  const dimsPartial = !dimsBad && dims.some(Boolean) && !dims.every(Boolean);
  const parsedPackages = parsePackageCount(form.packages);
  const packages = parsedPackages ?? undefined;
  const packagesBad = parsedPackages === null;
  const canSend = Boolean(form.country.trim()) && Boolean(weight) && !weightBad && !dimsBad && !dimsPartial && !packagesBad && !send.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || !weight) return;
    send.mutate(
      {
        country: form.country.trim(),
        destination_zip: form.zip.trim() || undefined,
        weight_kg: weight,
        ...(dims.every(Boolean) ? { length_cm: dims[0], width_cm: dims[1], height_cm: dims[2] } : {}),
        package_count: packages,
        goods: form.goods.trim() || undefined,
        note: form.note.trim() || undefined,
      },
      {
        onSuccess: (r) => {
          setForm(EMPTY);
          setNotice({ type: 'success', message: `Đã gửi yêu cầu ${r.code}. K33 sẽ báo giá sớm.` });
        },
        onError: (err) => setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Gửi không được.' }),
      },
    );
  };

  if (openCode) {
    return (
      <main className="min-h-dvh bg-slate-50 p-4">
        <div className="mx-auto max-w-2xl print:hidden">
          <Button variant="secondary" type="button" onClick={() => setOpenCode(null)}>
            <ArrowLeft className="size-4" aria-hidden="true" /> Quay lại
          </Button>
        </div>
        {quote.isPending ? (
          <p role="status" className="mx-auto mt-4 max-w-2xl text-sm text-slate-500">Đang mở báo giá…</p>
        ) : quote.data ? (
          <CustomerQuoteView q={quote.data} />
        ) : (
          <p role="alert" className="mx-auto mt-4 max-w-2xl rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {quote.error instanceof Error ? quote.error.message : 'Không mở được báo giá này.'}
          </p>
        )}
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-slate-900">Báo giá vận chuyển K33</h1>
            <p className="text-xs text-slate-500">
              {data ? (
                <>
                  {data.customer.name} · {me.display_name}
                  {data.sales_name ? ` · Nhân viên phụ trách: ${data.sales_name}` : ''}
                </>
              ) : (
                me.display_name
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="1" type="button" onClick={() => setPasswordOpen(true)}>
              <KeyRound className="size-3.5" aria-hidden="true" /> Đổi mật khẩu
            </Button>
            <Button variant="secondary" size="1" type="button" onClick={onLogout}>
              <LogOut className="size-3.5" aria-hidden="true" /> Đăng xuất
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-4xl gap-6 p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <form onSubmit={submit} aria-labelledby="req-title" className="flex flex-col gap-3 self-start rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <h2 id="req-title" className="text-sm font-bold text-slate-900">Gửi yêu cầu báo giá</h2>
          {data && !data.customer.active && (
            <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900">
              Tài khoản khách đang tạm khóa, chưa gửi yêu cầu mới được. Liên hệ K33 để được hỗ trợ.
            </p>
          )}
          <PortalField id="req-country" label="Nước nhận *">
            <Input id="req-country" value={form.country} onChange={(e) => set('country', e.target.value)} placeholder="VD: Mỹ, Úc, Nhật" required />
          </PortalField>
          <div className="grid grid-cols-2 gap-3">
            <PortalField id="req-weight" label="Cân nặng (kg) *">
              <Input
                id="req-weight"
                inputMode="decimal"
                value={form.weight}
                onChange={(e) => set('weight', e.target.value)}
                required
                aria-invalid={weightBad || undefined}
                aria-describedby={weightBad ? 'req-weight-error' : undefined}
              />
              {weightBad && (
                <p id="req-weight-error" className="text-[11px] text-rose-700">
                  Cân nặng phải là số từ 0,1 kg trở lên. {WEIGHT_HINT}
                </p>
              )}
            </PortalField>
            <PortalField id="req-packages" label="Số kiện">
              <Input
                id="req-packages"
                inputMode="numeric"
                value={form.packages}
                onChange={(e) => set('packages', e.target.value)}
                aria-invalid={packagesBad || undefined}
                aria-describedby={packagesBad ? 'req-packages-error' : undefined}
              />
              {packagesBad && (
                <p id="req-packages-error" className="text-[11px] text-rose-700">
                  Số kiện là số nguyên từ 1 đến {MAX_PACKAGES}, viết liền (1000), không viết 1.000.
                </p>
              )}
            </PortalField>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-semibold text-slate-700">Kích thước một kiện (cm)</legend>
            <div className="grid grid-cols-3 gap-2">
              <Input aria-label="Dài (cm)" placeholder="Dài" inputMode="decimal" value={form.length} onChange={(e) => set('length', e.target.value)} aria-invalid={(dimsBad && form.length.trim() !== '' && !dims[0]) || undefined} aria-describedby={dimsBad ? 'req-dims-error' : undefined} />
              <Input aria-label="Rộng (cm)" placeholder="Rộng" inputMode="decimal" value={form.width} onChange={(e) => set('width', e.target.value)} aria-invalid={(dimsBad && form.width.trim() !== '' && !dims[1]) || undefined} aria-describedby={dimsBad ? 'req-dims-error' : undefined} />
              <Input aria-label="Cao (cm)" placeholder="Cao" inputMode="decimal" value={form.height} onChange={(e) => set('height', e.target.value)} aria-invalid={(dimsBad && form.height.trim() !== '' && !dims[2]) || undefined} aria-describedby={dimsBad ? 'req-dims-error' : undefined} />
            </div>
            {dimsBad && <p id="req-dims-error" className="text-[11px] text-rose-700">Kích thước gõ số cm, không kèm chữ. {WEIGHT_HINT}</p>}
            {dimsPartial && <p className="text-[11px] text-rose-700">Nhập đủ dài, rộng, cao hoặc để trống cả ba.</p>}
          </fieldset>
          <PortalField id="req-zip" label="Mã bưu chính nơi nhận">
            <Input id="req-zip" value={form.zip} onChange={(e) => set('zip', e.target.value)} />
          </PortalField>
          <PortalField id="req-goods" label="Loại hàng">
            <Input id="req-goods" value={form.goods} onChange={(e) => set('goods', e.target.value)} placeholder="VD: quần áo, mỹ phẩm" />
          </PortalField>
          <PortalField id="req-note" label="Ghi chú">
            <TextArea id="req-note" rows={3} value={form.note} onChange={(e) => set('note', e.target.value)} />
          </PortalField>
          <p className="text-[11px] text-slate-500">Có đủ kích thước và mã bưu chính thì báo giá chính xác hơn.</p>
          <Button variant="primary" type="submit" disabled={!canSend || data?.customer.active === false}>
            <Send className="size-4" aria-hidden="true" />
            {send.isPending ? 'Đang gửi…' : 'Gửi yêu cầu'}
          </Button>
          {notice && (
            <p role={notice.type === 'error' ? 'alert' : 'status'} className={notice.type === 'error' ? 'text-rose-700' : 'text-emerald-700'}>
              {notice.message}
            </p>
          )}
        </form>

        <section aria-labelledby="list-title" className="flex flex-col gap-3">
          <h2 id="list-title" className="text-sm font-bold text-slate-900">Yêu cầu của bạn</h2>
          {isError ? (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {error instanceof Error ? error.message : 'Chưa tải được danh sách.'}
            </p>
          ) : isPending ? (
            <p role="status" className="text-xs text-slate-500">Đang tải…</p>
          ) : data.requests.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-xs text-slate-500">
              Chưa có yêu cầu nào. Điền thông tin hàng bên cạnh rồi bấm Gửi yêu cầu.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 tabular-nums">{r.code}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                    </div>
                    <div className="text-slate-700">
                      Đi {r.country} · {formatKg(r.weight_kg)}
                      {r.package_count ? ` · ${r.package_count} kiện` : ''}
                      {r.goods ? ` · ${r.goods}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">Gửi {formatDateTime(r.created_at)}</div>
                    {r.status === 'CLOSED' && r.close_reason && <div className="text-slate-600">Lý do: {r.close_reason}</div>}
                  </div>
                  {r.status === 'QUOTED' && r.snapshot_code && (
                    <Button variant="primary" size="1" type="button" onClick={() => setOpenCode(r.snapshot_code)}>
                      Xem báo giá
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {passwordOpen && <ChangePasswordDialog onClose={() => setPasswordOpen(false)} onNotify={setNotice} />}
    </div>
  );
}

function PortalField({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold text-slate-700">
        {label}
      </label>
      {children}
    </div>
  );
}
