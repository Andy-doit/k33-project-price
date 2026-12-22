'use client';

import { SegmentedControl } from '@radix-ui/themes';
import { Input } from '@/components/ui';
import React, { useEffect, useRef } from 'react';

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
        const parsed = parseFloat(saved);
        if (!Number.isNaN(parsed) && parsed >= 0) {
          onChangeRef.current(parsed);
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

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
          type="number"
          min="0"
          step="0.5"
          value={value}
          onChange={(e) => updateValue(parseFloat(e.target.value))}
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
      {restricted ? 'Mức lời tối thiểu theo chính sách' : 'Mức lời theo chính sách'}: {policyPercent}%
      {below ? (restricted ? ' — giá sẽ tính theo mức này.' : ' — bạn đang chọn thấp hơn mức này.') : ''}
    </p>
  );
}
