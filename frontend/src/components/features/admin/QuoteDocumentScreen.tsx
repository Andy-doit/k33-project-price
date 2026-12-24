'use client';

import React, { useEffect, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button, Input, TextArea } from '@/components/ui';
import { QuoteLetterhead, QuoteTerms } from '@/components/blocks/QuoteLetterhead';
import { useQuoteDocument, useSaveQuoteDocument, type QuoteDocumentSettings } from '@/hooks/useWorkspace';
import type { ToastNotice } from '@/types/pricing';
import { Field, fieldMessageId } from './UsersScreen';

const LOGO_MAX_BYTES = 300 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const EMPTY: QuoteDocumentSettings = {
  company_name: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  tax_code: '',
  logo_data_url: '',
  terms: '',
};

const TEXT_FIELDS: Array<{ key: Exclude<keyof QuoteDocumentSettings, 'logo_data_url' | 'terms'>; label: string; hint?: string }> = [
  { key: 'company_name', label: 'Tên công ty' },
  { key: 'address', label: 'Địa chỉ' },
  { key: 'phone', label: 'Điện thoại' },
  { key: 'email', label: 'Email' },
  { key: 'website', label: 'Website' },
  { key: 'tax_code', label: 'Mã số thuế' },
];

/** Quản trị nhập thông tin công ty in trên mọi phiếu báo giá. Ô để trống thì phiếu không in. */
export function QuoteDocumentScreen({ onNotify }: { onNotify: (n: ToastNotice) => void }) {
  const { data, isPending, isError } = useQuoteDocument();
  const save = useSaveQuoteDocument();
  const [form, setForm] = useState<QuoteDocumentSettings>(EMPTY);
  const [logoError, setLogoError] = useState('');

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const set = (key: keyof QuoteDocumentSettings, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = data ? JSON.stringify(data) !== JSON.stringify(form) : false;

  const pickLogo = (file: File | undefined) => {
    setLogoError('');
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) return setLogoError('Chỉ nhận ảnh PNG, JPG hoặc WebP.');
    if (file.size > LOGO_MAX_BYTES) return setLogoError('Ảnh lớn hơn 300 KB. Hãy thu nhỏ ảnh rồi chọn lại.');
    const reader = new FileReader();
    reader.onload = () => set('logo_data_url', String(reader.result ?? ''));
    reader.onerror = () => setLogoError('Không đọc được ảnh này.');
    reader.readAsDataURL(file);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.company_name.trim()) return;
    save.mutate(form, {
      onSuccess: () => onNotify({ type: 'success', message: 'Đã lưu thông tin trên phiếu báo giá.' }),
      onError: (err) => onNotify({ type: 'error', message: err instanceof Error ? err.message : 'Lưu không được.' }),
    });
  };

  if (isError) {
    return <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">Chưa tải được thông tin phiếu. Thử tải lại trang.</p>;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 text-xs" aria-busy={isPending}>
        <p className="text-slate-600">In ở đầu và cuối mọi phiếu báo giá. Ô nào để trống thì phiếu không in ô đó.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {TEXT_FIELDS.map((f) => (
            <Field key={f.key} id={`doc-${f.key}`} label={f.label} error={f.key === 'company_name' && !form.company_name.trim() && data ? 'Tên công ty không được để trống.' : undefined}>
              <Input id={`doc-${f.key}`} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} disabled={isPending} />
            </Field>
          ))}
        </div>

        <Field id="doc-logo" label="Logo" hint="PNG, JPG hoặc WebP, tối đa 300 KB." error={logoError || undefined}>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-500">
              <ImagePlus className="size-4" aria-hidden="true" />
              {form.logo_data_url ? 'Đổi logo' : 'Chọn ảnh logo'}
              <input
                id="doc-logo"
                aria-describedby={fieldMessageId('doc-logo')}
                aria-invalid={logoError ? true : undefined}
                type="file"
                accept={LOGO_TYPES.join(',')}
                className="sr-only"
                onChange={(e) => {
                  pickLogo(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {form.logo_data_url && (
              <Button variant="softDanger" type="button" size="1" onClick={() => set('logo_data_url', '')}>
                <Trash2 className="size-3.5" /> Bỏ logo
              </Button>
            )}
          </div>
        </Field>

        <Field id="doc-terms" label="Điều khoản cuối phiếu" hint="Mỗi dòng một ý. Ví dụ: cách thanh toán, hàng cấm gửi, cách tính cân thể tích.">
          <TextArea id="doc-terms" rows={5} value={form.terms} onChange={(e) => set('terms', e.target.value)} disabled={isPending} />
        </Field>

        <div className="flex items-center gap-3">
          <Button variant="primary" type="submit" disabled={!dirty || !form.company_name.trim() || save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </Button>
          {dirty && (
            <Button variant="secondary" type="button" onClick={() => data && setForm(data)}>
              Hoàn tác
            </Button>
          )}
        </div>
      </form>

      <section aria-label="Xem trước đầu và cuối phiếu" className="flex flex-col gap-4 self-start rounded-lg border border-slate-200 bg-white p-4">
        <div className="text-xs font-semibold text-slate-500">Xem trước</div>
        <div className="border-b border-slate-200 pb-3">
          <QuoteLetterhead doc={form} />
          <div className="mt-2 text-lg font-bold text-slate-900">PHIẾU BÁO GIÁ VẬN CHUYỂN QUỐC TẾ</div>
          <div className="text-xs text-slate-500">Mã phiếu, ngày lập, khách, hạn hiệu lực và chi tiết giá in ở đây.</div>
        </div>
        <QuoteTerms terms={form.terms} />
        {!form.terms.trim() && <p className="text-[11px] italic text-slate-500">Chưa có điều khoản nên phiếu không in phần này.</p>}
      </section>
    </div>
  );
}
