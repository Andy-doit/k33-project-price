'use client';

import { Button, Checkbox, Input, Select } from '@/components/ui';
import { useState } from 'react';
import type { BatchSummaryResponse } from '@/types/pricing';
import { ambiguousForeignAmount, parseMoney } from '@/lib/money';

type PolicyRule = BatchSummaryResponse['mandatory_surcharges'][number];

export interface RuleEdits {
  surcharge_amount?: number;
  surcharge_unit?: string;
  currency?: string;
  min_surcharge_amount?: number;
  /** Phí đọc từ ảnh/PDF: cộng cho mọi lô của bảng, hay chỉ khi chọn ở "Loại hàng & phụ thu" */
  charge_for?: 'ALL_SHIPMENTS' | 'WHEN_SELECTED';
  tier_amounts?: {
    weight?: number[];
    item?: number[];
    range_min?: number;
    range_max?: number;
    extra_per_piece?: number;
  };
}

interface StoredTiers {
  weightTiers?: Array<{ minKg?: number | null; maxKg?: number | null; amount: number }>;
  itemTiers?: Array<{ minCount?: number | null; maxCount?: number | null; amount: number }>;
  rangeMin?: number;
  rangeMax?: number;
  extraPerPiece?: { amount: number; unitLabel?: string };
  requiresItemCount?: boolean;
}

const UNITS: Array<[string, string]> = [
  ['PER_SHIPMENT', '/lô'],
  ['PER_KG', '/kg'],
  ['PER_ITEM', '/món, chai, cái (theo số món)'],
  ['PER_PACKAGE', '/kiện (theo số kiện)'],
  ['PERCENT', '%'],
  ['NOTE_ONLY', 'Chỉ ghi chú'],
];
const CURRENCIES = ['VND', 'USD', 'AUD', 'CAD', 'EUR', 'GBP', 'NZD'];
const FIELD = 'rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums';

function readTiers(json?: string | null): StoredTiers {
  if (!json) return {};
  try {
    return (JSON.parse(json) as StoredTiers) || {};
  } catch {
    return {};
  }
}

// Ô gợi ý số theo kiểu Việt (25.000): đọc như vậy, "25.000" là hai mươi lăm nghìn, "1,5" là một rưỡi
const toNumber = (text: string) => parseMoney(text);

/** Máy đọc thấy số dễ nhầm trong câu của file (nhiều số tiền, khoảng giá...): lý do sau dấu "⚠ Cần kiểm số:" */
export const CHECK_NUMBER_MARK = '⚠ Cần kiểm số:';
export const checkNumberReason = (notes?: string | null) => {
  const at = notes?.indexOf(CHECK_NUMBER_MARK) ?? -1;
  return at < 0 ? null : notes!.slice(at + CHECK_NUMBER_MARK.length).trim() || 'câu trong file có số dễ nhầm';
};

const NOT_NUMBERS = ['unit', 'currency', 'chargeFor'];

export function PolicyRuleActions({
  rule,
  pending,
  onReview,
  allowChargeChange = true,
}: {
  rule: PolicyRule;
  pending: boolean;
  onReview: (status: 'APPROVED' | 'HOLD', edits?: RuleEdits) => Promise<boolean>;
  /** Bảng đã chốt duyệt thì không đổi cách cộng của phí ảnh (phải tạo bản chỉnh sửa) */
  allowChargeChange?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const checkReason = checkNumberReason(rule.notes);
  const tiers = readTiers(rule.tiers_json);
  const tiered = Boolean(tiers.weightTiers?.length || tiers.itemTiers?.length || tiers.rangeMax);
  const name = rule.commodity_name_vi || rule.commodity_code || 'quy tắc';
  // Phí đọc từ ảnh/PDF chỉ là loại hàng để chọn; người duyệt đổi được thành phí cộng mọi lô của bảng
  const imageFee =
    allowChargeChange &&
    Boolean(rule.commodity_code?.startsWith('IMG_')) &&
    ['COMMODITY', 'MANDATORY_FEE'].includes(rule.rule_category || '');
  const chargesAll = rule.rule_category === 'MANDATORY_FEE';
  // Phí bắt buộc không có ô số món và không tính theo nấc: phí theo món hay theo nấc chỉ cộng khi chọn
  const itemBound = tiered || Boolean(tiers.rangeMin || tiers.extraPerPiece || tiers.requiresItemCount);
  const allowsAll = (draft.unit || rule.surcharge_unit) !== 'PER_ITEM' && !itemBound;

  const amountFields: Array<{ key: string; label: string; current: number }> = [
    ...(tiers.weightTiers || []).map((t, i) => ({
      key: `w${i}`,
      label: `${t.minKg ?? 0}–${t.maxKg ?? '∞'} kg`,
      current: t.amount,
    })),
    ...(tiers.itemTiers || []).map((t, i) => ({
      key: `i${i}`,
      label: `${t.minCount ?? 1}–${t.maxCount ?? '∞'} món`,
      current: t.amount,
    })),
    ...(tiers.rangeMin !== undefined ? [{ key: 'rmin', label: 'Khoảng: từ', current: tiers.rangeMin }] : []),
    ...(tiers.rangeMax !== undefined ? [{ key: 'rmax', label: 'Khoảng: đến', current: tiers.rangeMax }] : []),
    ...(tiers.extraPerPiece
      ? [{ key: 'extra', label: `Cộng thêm/${tiers.extraPerPiece.unitLabel || 'món'}`, current: tiers.extraPerPiece.amount }]
      : []),
    ...(!tiered ? [{ key: 'amount', label: 'Số tiền', current: rule.surcharge_amount }] : []),
  ];

  /** Chỉ gửi những ô người duyệt đã gõ. Trả null khi có số không hợp lệ. */
  const collect = (): RuleEdits | null => {
    const typed = Object.entries(draft).filter(([, v]) => v.trim() !== '');
    for (const [key, value] of typed) {
      if (!NOT_NUMBERS.includes(key) && !(toNumber(value) >= 0)) return null;
    }
    const get = (key: string) => (draft[key]?.trim() ? toNumber(draft[key]) : undefined);
    const edits: RuleEdits = {
      surcharge_amount: get('amount'),
      surcharge_unit: draft.unit && draft.unit !== rule.surcharge_unit ? draft.unit : undefined,
      currency: draft.currency && draft.currency !== (rule.currency || 'VND') ? draft.currency : undefined,
      min_surcharge_amount: get('min'),
      charge_for: draft.chargeFor ? (draft.chargeFor as RuleEdits['charge_for']) : undefined,
    };
    const list = (prefix: string, values: Array<{ amount: number }> | undefined) =>
      values?.some((_, i) => get(`${prefix}${i}`) !== undefined)
        ? values.map((t, i) => get(`${prefix}${i}`) ?? t.amount)
        : undefined;
    const tierEdits = {
      weight: list('w', tiers.weightTiers),
      item: list('i', tiers.itemTiers),
      range_min: get('rmin'),
      range_max: get('rmax'),
      extra_per_piece: get('extra'),
    };
    if (Object.values(tierEdits).some((v) => v !== undefined)) edits.tier_amounts = tierEdits;
    return edits;
  };

  const submit = async (status: 'APPROVED' | 'HOLD', confirmed = false) => {
    // Số dễ nhầm mà chưa sửa số nào (chỉ tích "cộng mọi lô" không tính): hỏi lại trước khi duyệt, để không duyệt luôn số máy đọc sai
    const numberDraft = Object.entries(draft).some(([key, value]) => key !== 'chargeFor' && value.trim() !== '');
    if (status === 'APPROVED' && checkReason && !numberDraft && !confirmed) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    // Tiền ngoại tệ "4.500": hàng nghìn hay số lẻ? Hỏi lại, không đoán (ô khoảng/đơn vị/tiền tệ không phải số tiền)
    const currency = draft.currency || rule.currency || 'VND';
    const ask = Object.entries(draft)
      .filter(([key, value]) => ![...NOT_NUMBERS, 'rmin', 'rmax'].includes(key) && value.trim() !== '')
      .map(([, value]) => ambiguousForeignAmount(value, currency))
      .find(Boolean);
    if (ask) {
      setError(ask);
      return;
    }
    const edits = collect();
    if (!edits) {
      setError('Số không hợp lệ. Chỉ nhập số, ví dụ 800000 hoặc 800.000.');
      return;
    }
    // Phí bắt buộc chưa duyệt khóa báo giá cả bảng (cả khi đang cộng mọi lô mà bấm Giữ lại)
    const allAfter = draft.chargeFor ? draft.chargeFor === 'ALL_SHIPMENTS' : chargesAll;
    if (imageFee && status === 'HOLD' && allAfter) {
      setError(
        edits.charge_for === 'ALL_SHIPMENTS'
          ? 'Chọn "Cộng cho mọi lô của bảng này" thì bấm Duyệt. Muốn giữ lại thì bỏ tích trước.'
          : 'Phí này đang cộng cho mọi lô của bảng: giữ lại sẽ khóa báo giá cả bảng. Bỏ tích "Cộng cho mọi lô của bảng này" rồi bấm Giữ lại.',
      );
      return;
    }
    if (imageFee && status === 'APPROVED' && allAfter && !allowsAll) {
      setError('Phí tính theo món / chai / cái hoặc theo nấc không cộng cho mọi lô được. Bỏ tích "Cộng cho mọi lô của bảng này".');
      return;
    }
    setError('');
    if (await onReview(status, edits)) {
      setDraft({});
      setOpen(false);
    }
  };

  const hasDraft = Object.values(draft).some((v) => v.trim() !== '');
  const set = (key: string, value: string) => setDraft((prev) => ({ ...prev, [key]: value }));
  const wantsAll = draft.chargeFor ? draft.chargeFor === 'ALL_SHIPMENTS' : chargesAll;
  // Tích về đúng như đang lưu thì không còn là thay đổi
  const setChargeAll = (all: boolean) => set('chargeFor', all === chargesAll ? '' : all ? 'ALL_SHIPMENTS' : 'WHEN_SELECTED');

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1">
        <Button variant="secondary" size="1"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Đóng' : 'Sửa'}
        </Button>
        <Button variant="success" size="1"
          type="button"
          disabled={pending || (rule.rule_status === 'APPROVED' && !hasDraft)}
          onClick={() => void submit('APPROVED')}
        >
          Duyệt
        </Button>
        <Button variant="secondary" size="1"
          type="button"
          disabled={pending || (rule.rule_status === 'HOLD' && !hasDraft)}
          onClick={() => void submit('HOLD')}
        >
          Giữ lại
        </Button>
      </div>
      {imageFee && (
        <label className="flex max-w-md items-start justify-end gap-1.5 text-right text-[11px] text-slate-700">
          <span>
            Cộng cho mọi lô của bảng này
            <span className="block text-slate-500">
              {allowsAll
                ? 'Không tích: chỉ cộng khi chọn ở "Loại hàng & phụ thu"'
                : 'Phí theo món / chai / cái hoặc theo nấc: chỉ cộng khi chọn ở "Loại hàng & phụ thu"'}
            </span>
          </span>
          <Checkbox
            checked={wantsAll}
            disabled={pending || (!wantsAll && !allowsAll)}
            aria-label={`Cộng cho mọi lô của bảng này — ${name}`}
            onChange={(e) => setChargeAll(e.target.checked)}
          />
        </label>
      )}
      {open && (
        <div className="flex max-w-md flex-wrap justify-end gap-1.5 rounded border border-slate-200 bg-slate-50 p-2">
          {amountFields.map((field) => (
            <label key={field.key} className="flex items-center gap-1 text-[11px] text-slate-600">
              {field.label}
              <Input
                type="text"
                inputMode="decimal"
                value={draft[field.key] ?? ''}
                onChange={(e) => set(field.key, e.target.value)}
                placeholder={field.current.toLocaleString('vi-VN')}
                aria-label={`${field.label} — ${name}`}
                className={`${FIELD} w-24 text-right`}
              />
            </label>
          ))}
          <Select
            aria-label={`Đơn vị — ${name}`}
            value={draft.unit ?? rule.surcharge_unit}
            onChange={(e) => set('unit', e.target.value)}
            className={FIELD}
          >
            {!UNITS.some(([value]) => value === rule.surcharge_unit) && (
              <option value={rule.surcharge_unit}>{rule.surcharge_unit}</option>
            )}
            {UNITS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select
            aria-label={`Tiền tệ — ${name}`}
            value={draft.currency ?? rule.currency ?? 'VND'}
            onChange={(e) => set('currency', e.target.value)}
            className={FIELD}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1 text-[11px] text-slate-600">
            Tối thiểu
            <Input
              type="text"
              inputMode="decimal"
              value={draft.min ?? ''}
              onChange={(e) => set('min', e.target.value)}
              placeholder={rule.min_surcharge_amount?.toLocaleString('vi-VN') ?? 'không'}
              aria-label={`Mức tối thiểu — ${name}`}
              className={`${FIELD} w-24 text-right`}
            />
          </label>
          <span className="w-full text-right text-[11px] text-slate-500">Sửa xong bấm Duyệt hoặc Giữ lại để lưu.</span>
        </div>
      )}
      {confirming && (
        <div role="alert" className="flex max-w-md flex-col items-end gap-1.5 rounded border border-amber-300 bg-amber-50 p-2 text-right text-[11px] text-amber-900">
          <span>
            Số của dòng này dễ nhầm ({checkReason}). Đã đối chiếu với file gốc chưa?
          </span>
          <div className="flex gap-1">
            <Button variant="success" size="1" type="button" disabled={pending} onClick={() => void submit('APPROVED', true)}>
              Đã đối chiếu, duyệt
            </Button>
            <Button variant="secondary" size="1" type="button" onClick={() => { setConfirming(false); setOpen(true); }}>
              Sửa số
            </Button>
          </div>
        </div>
      )}
      {error && (
        <span role="alert" className="text-[11px] font-semibold text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
