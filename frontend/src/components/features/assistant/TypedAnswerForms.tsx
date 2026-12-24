'use client';

import { useState } from 'react';
import { Button, Input, Select } from '@/components/ui';
import { parseMoney } from '@/lib/money';
import type { ClarificationQuestionItem } from '@/types/pricing';

type Payload = Record<string, unknown>;

interface Props {
  question: ClarificationQuestionItem;
  busy: boolean;
  /** Ghi câu trả lời dạng payload; trả về false khi không ghi được */
  onSend: (payload: Payload, done: string) => Promise<boolean>;
  onError: (message: string) => void;
}

/**
 * Các câu phải gõ số do đại lý báo: tỷ giá, mức % VAT/PPXD, mức phí.
 * Chỉ ghi khi người dùng bấm nút; số sai thì báo ngay cạnh ô.
 */
export function TypedAnswerForms({ question, busy, onSend, onError }: Props) {
  if (question.question_key === 'BATCH_FOREIGN_CURRENCY') return <FxForm question={question} busy={busy} onSend={onSend} onError={onError} />;
  if (question.status !== 'OPEN') return null;
  if (question.category === 'FUEL' || question.category === 'VAT') return <PercentForm question={question} busy={busy} onSend={onSend} onError={onError} />;
  if (question.category === 'SURCHARGE_AMOUNT' || question.category === 'REMOTE_ZIP') {
    return <AmountForm busy={busy} onSend={onSend} onError={onError} question={question} />;
  }
  return null;
}

function FxForm({ question, busy, onSend, onError }: Props) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const currencies = (question.target_cell_or_ref || '').split(',').map((c) => c.trim()).filter(Boolean);
  const submit = async () => {
    // Đọc kiểu Việt như ô tỷ giá ở Tính giá nhanh: "25.450" là hai mươi lăm nghìn, "165,5" là một trăm sáu lăm rưỡi
    const typed = Object.entries(draft)
      .filter(([, text]) => text.trim() !== '')
      .map(([cur, text]) => [cur, parseMoney(text)] as const);
    const bad = typed.find(([, value]) => !(value > 0));
    if (bad) return onError(`Tỷ giá ${bad[0]} không đọc được. Nhập số lớn hơn 0, VD: 25.450 hoặc 165,5.`);
    const rates = Object.fromEntries(typed);
    if (Object.keys(rates).length === 0) return onError('Nhập ít nhất một tỷ giá lớn hơn 0.');
    await onSend({ rates }, `Đã lưu tỷ giá ${Object.keys(rates).join(', ')}.`);
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {currencies.map((cur) => (
        <label key={cur} className="flex flex-col gap-1 text-xs text-slate-700">
          1 {cur} = ? đ
          <Input inputMode="decimal" value={draft[cur] || ''} onChange={(e) => setDraft((d) => ({ ...d, [cur]: e.target.value }))} className="w-28" />
        </label>
      ))}
      <Button variant="dark" type="submit" disabled={busy}>
        Lưu tỷ giá
      </Button>
    </form>
  );
}

function PercentForm({ question, busy, onSend, onError }: Props) {
  const [value, setValue] = useState('');
  const key = question.category === 'FUEL' ? 'fuel' : 'vat';
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const rate = Number(value.replace(',', '.'));
        if (!value.trim() || !(rate >= 0 && rate <= 100)) return onError('Nhập mức % từ 0 đến 100, đúng số đại lý báo.');
        void onSend({ [`${key}_status`]: 'EXCL', [`${key}_rate_percent`]: rate }, `Đã ghi: chưa gồm, cộng thêm ${rate}%.`);
      }}
    >
      <span className="text-xs text-slate-700">Chưa gồm, cộng thêm</span>
      <Input aria-label="Mức % đại lý báo" inputMode="decimal" className="w-20" value={value} onChange={(e) => setValue(e.target.value)} placeholder="%" />
      <Button variant="dark" type="submit" disabled={busy || !value.trim()}>
        Ghi mức %
      </Button>
    </form>
  );
}

function AmountForm({ busy, onSend, onError }: Props) {
  const [typed, setTyped] = useState({ value: '', unit: '', currency: '' });
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const amount = parseMoney(typed.value);
        if (!(amount > 0) || !typed.unit || !typed.currency) {
          return onError('Nhập mức phí lớn hơn 0, chọn đơn vị và loại tiền theo đúng file hoặc lời đại lý.');
        }
        // Ngoại tệ "4.500" hay "4,500": bốn nghìn năm trăm hay bốn phẩy năm? Không đoán, hỏi lại (như khi đọc ô trong file)
        const raw = typed.value.replace(/\s/g, '');
        if (typed.currency !== 'VND' && /^\d{1,3}[.,]\d{3}$/.test(raw)) {
          const asDecimal = Number(raw.replace(',', '.')).toLocaleString('vi-VN');
          return onError(
            `"${typed.value} ${typed.currency}" chưa rõ là ${amount} hay ${asDecimal} ${typed.currency}. Gõ không dấu (VD: ${amount}) hoặc dùng dấu phẩy cho số lẻ (VD: ${asDecimal}).`,
          );
        }
        void onSend(
          { surcharge_amount: amount, surcharge_unit: typed.unit, currency: typed.currency, rule_status: 'APPROVED' },
          `Đã ghi mức phí ${amount.toLocaleString('vi-VN')} ${typed.currency}.`,
        );
      }}
    >
      <span className="text-xs text-slate-700">Mức phí đại lý báo</span>
      <Input aria-label="Mức phí" inputMode="decimal" className="w-28" value={typed.value} onChange={(e) => setTyped((t) => ({ ...t, value: e.target.value }))} placeholder="VD: 200.000" />
      <Select aria-label="Loại tiền" value={typed.currency} onChange={(e) => setTyped((t) => ({ ...t, currency: e.target.value }))}>
        <option value="">Loại tiền</option>
        {['VND', 'USD', 'AUD', 'EUR', 'CAD'].map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </Select>
      <Select aria-label="Đơn vị tính" value={typed.unit} onChange={(e) => setTyped((t) => ({ ...t, unit: e.target.value }))}>
        <option value="">Tính theo</option>
        <option value="PER_SHIPMENT">mỗi lô</option>
        <option value="PER_PACKAGE">mỗi kiện</option>
        <option value="PER_KG">mỗi kg</option>
      </Select>
      <Button variant="dark" type="submit" disabled={busy || !typed.value.trim()}>
        Ghi mức phí
      </Button>
    </form>
  );
}
