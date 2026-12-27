'use client';

import { SegmentedControl } from '@radix-ui/themes';
import { Input } from '@/components/ui';
import React, { useEffect, useRef, useState } from 'react';
import { formatPercent, parsePercent } from '@/lib/money';

const PRESETS = [
  { label: '0%', value: 0 },
  { label: '+8%', value: 8 },
  { label: '+15%', value: 15 },
  { label: '+20%', value: 20 },
] as const;

const STORAGE_KEY = 'k33_markup_percent';

interface MarkupControlProps {
  id: string;
  value: number;
  onChange: (next: number) => void;
  label?: string;
}

export function MarkupControl({ id, value, onChange, label = 'Biên lãi (%)' }: MarkupControlProps) {
  const hydratedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const parsed = parsePercent(saved);
        if (parsed !== null) {
          onChangeRef.current(parsed);
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Ô giữ chữ người gõ: ô số của trình duyệt biến "12,5" thành 125, xoá trắng thì thành 0%.
  // Chữ chưa đọc được thì giữ mức cũ và tô đỏ ô; bấm nút mức có sẵn thì ô theo mức mới.
  const [text, setText] = useState(String(value));
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    if (parsePercent(text) !== value) setText(String(value));
  }
  const textInvalid = parsePercent(text) === null;

  const updateValue = (next: number) => {
    const safe = Number.isNaN(next) || next < 0 ? 0 : next;
    onChange(safe);
    try {
      sessionStorage.setItem(STORAGE_KEY, String(safe));
    } catch {
      // Ignore storage access errors
    }
  };

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <label htmlFor={id} className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
        {label}:
      </label>
      <SegmentedControl.Root size="1" value={String(value)} onValueChange={(next) => updateValue(Number(next))}>
        {PRESETS.map((p) => (
          <SegmentedControl.Item key={p.value} value={String(p.value)}>
            {p.label}
          </SegmentedControl.Item>
        ))}
      </SegmentedControl.Root>
      <div className="relative inline-flex items-center">
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const parsed = parsePercent(e.target.value);
            if (parsed !== null) updateValue(parsed);
          }}
          // Rời ô khi chữ chưa đọc được: hiện lại mức đang dùng, để ô luôn khớp mức tính giá
          onBlur={() => {
            if (textInvalid) setText(String(value));
          }}
          aria-invalid={textInvalid || undefined}
          aria-label="Nhập % biên lãi tùy chỉnh"
          className="w-16"
        />
        <span className="text-[11px] text-slate-500 font-semibold -ml-4 pointer-events-none">%</span>
      </div>
    </div>
  );
}

/**
 * Mức lời theo chính sách cạnh ô nhập %: người không xem giá vốn không báo được thấp hơn mức này
 * (máy chủ tự nâng lên); chưa có chính sách thì phải nhập % lớn hơn 0.
 */
export function MarkupPolicyNote({ policyPercent, restricted, chosen }: { policyPercent: number | null; restricted: boolean; chosen: number }) {
  if (policyPercent === null) {
    if (!restricted) return null;
    return (
      <p className="text-[11px] text-amber-800">
        Chưa có mức lời mặc định: nhập mức lời lớn hơn 0%{chosen > 0 ? '' : ' trước khi so sánh'}.
      </p>
    );
  }
  const below = chosen < policyPercent;
  return (
    <p className={`text-[11px] ${below ? 'text-amber-800' : 'text-slate-500'}`}>
      {restricted ? 'Mức lời tối thiểu theo chính sách' : 'Mức lời theo chính sách'}: {formatPercent(policyPercent)}
      {below ? (restricted ? ' — giá sẽ tính theo mức này.' : ' — bạn đang chọn thấp hơn mức này.') : ''}
    </p>
  );
}
