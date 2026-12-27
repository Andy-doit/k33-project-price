'use client';

import React, { useState } from 'react';
import { Table } from '@radix-ui/themes';
import { Trash2 } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui';
import { useDeletePolicy, useSavePolicy } from '@/hooks/useAdmin';
import { usePricingPolicies, useQuoteRegions } from '@/hooks/usePricingQueries';
import { useCustomers } from '@/hooks/useCustomers';
import { formatRegionName } from '@/lib/labels';
import { formatDateTime } from '@/lib/datetime';
import { formatPercent } from '@/lib/money';
import type { ToastNotice } from '@/types/pricing';
import { Field } from './UsersScreen';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Lỗi không xác định');

/**
 * Mức lời theo tầng. Giá bán = giá vốn trọn gói × (1 + mức lời).
 * Sales không xem giá vốn không báo được thấp hơn mức này; người xem được giá vốn không nhập % thì dùng mức này.
 */
export function PoliciesScreen({ onNotify }: { onNotify: (n: ToastNotice) => void }) {
  const { data: tiers = [], isPending } = usePricingPolicies();
  const { data: regions = [] } = useQuoteRegions();
  const save = useSavePolicy();
  const remove = useDeletePolicy();
  const confirm = useConfirm();
  const { data: customers = [] } = useCustomers(true);
  const customerName = (id: string) => customers.find((c) => c.id === id)?.name ?? 'khách đã xóa';
  const [customerId, setCustomerId] = useState('');
  const [region, setRegion] = useState('');
  const [percent, setPercent] = useState('');
  const [note, setNote] = useState('');
  const value = Number(percent.replace(',', '.'));
  const valid = percent.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 300;
  const hasDefault = tiers.some((t) => t.customer_id === null && t.region === null);

  const scopeOf = (t: { customer_id: string | null; region: string | null }) =>
    [t.customer_id ? `Khách ${customerName(t.customer_id)}` : null, t.region ? formatRegionName(t.region) : t.customer_id ? 'mọi tuyến' : null]
      .filter(Boolean)
      .join(' · ') || 'Mọi khách, mọi tuyến (mặc định)';

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(
      { customer_id: customerId || undefined, region: region || undefined, markup_percent: value, note: note.trim() || undefined },
      {
        onSuccess: (t) => {
          onNotify({ type: 'success', message: `Đã đặt mức lời ${formatPercent(t.markup_percent)} cho ${scopeOf(t)}.` });
          setPercent('');
          setNote('');
        },
        onError: (err) => onNotify({ type: 'error', message: errorText(err) }),
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {!isPending && !hasDefault && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Chưa có mức lời mặc định. Sales không xem giá vốn phải tự nhập % mỗi lần báo giá. Nên đặt mức mặc định trước.
        </p>
      )}

      <form onSubmit={submit} className="flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4 text-xs">
        <Field id="policy-customer" label="Áp cho khách">
          <Select id="policy-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="min-w-48">
            <option value="">Mọi khách</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.code}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="policy-region" label="Áp cho tuyến">
          <Select id="policy-region" value={region} onChange={(e) => setRegion(e.target.value)} className="min-w-48">
            <option value="">Mọi tuyến</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {formatRegionName(r)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="policy-percent" label="Mức lời (%)" error={percent && !valid ? 'Nhập số từ 0 đến 300.' : undefined}>
          <Input id="policy-percent" inputMode="decimal" className="w-24" value={percent} onChange={(e) => setPercent(e.target.value)} />
        </Field>
        <Field id="policy-note" label="Ghi chú (không bắt buộc)">
          <Input id="policy-note" className="w-64" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button variant="primary" type="submit" disabled={!valid || save.isPending}>
          {save.isPending ? 'Đang lưu…' : 'Lưu mức lời'}
        </Button>
      </form>
      <p className="text-[11px] text-slate-500">
        Thứ tự dùng: mức của khách + tuyến → của khách → của tuyến → mặc định. Mức riêng của khách được dùng cả khi thấp hơn mức mặc định. Lưu
        lại một tầng đã có mà để trống ô ghi chú thì giữ ghi chú cũ; muốn bỏ ghi chú thì bấm &quot;Xóa ghi chú&quot; ở dòng đó.
      </p>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <Table.Root size="1">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Áp cho</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">
                Mức lời
              </Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Ghi chú</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Sửa lần cuối</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">
                <span className="sr-only">Thao tác</span>
              </Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {tiers.length === 0 && (
              <Table.Row>
                <Table.Cell colSpan={5} className="text-center text-slate-500">
                  {isPending ? <span role="status">Đang tải…</span> : 'Chưa đặt mức lời nào.'}
                </Table.Cell>
              </Table.Row>
            )}
            {tiers.map((t) => {
              const scope = scopeOf(t);
              return (
                <Table.Row key={t.id}>
                  <Table.Cell className="font-semibold text-slate-800">{scope}</Table.Cell>
                  <Table.Cell className="text-right font-bold tabular-nums">{formatPercent(t.markup_percent)}</Table.Cell>
                  <Table.Cell className="text-xs text-slate-600">
                    {t.note ?? '—'}
                    {t.note && (
                      <Button
                        variant="link"
                        size="1"
                        type="button"
                        className="ml-2"
                        aria-label={`Xóa ghi chú của mức lời ${scope}`}
                        disabled={save.isPending}
                        onClick={() =>
                          // Chuỗi rỗng mới xoá ghi chú; không gửi ghi chú thì máy chủ giữ ghi chú cũ (F282)
                          save.mutate(
                            { customer_id: t.customer_id ?? undefined, region: t.region ?? undefined, markup_percent: t.markup_percent, note: '' },
                            {
                              onSuccess: () => onNotify({ type: 'success', message: `Đã xóa ghi chú của mức lời ${scope}.` }),
                              onError: (err) => onNotify({ type: 'error', message: errorText(err) }),
                            },
                          )
                        }
                      >
                        Xóa ghi chú
                      </Button>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-xs text-slate-500">
                    {formatDateTime(t.updated_at)}
                    {t.updated_by ? ` · ${t.updated_by}` : ''}
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    <Button
                      variant="icon"
                      type="button"
                      aria-label={`Xóa mức lời ${scope}`}
                      disabled={remove.isPending}
                      onClick={async () => {
                        const pct = formatPercent(t.markup_percent);
                        const question =
                          t.customer_id === null && t.region === null
                            ? `Xóa mức lời mặc định ${pct}? Khi chưa có mức mặc định, Sales không xem giá vốn phải tự nhập % mỗi lần báo giá.`
                            : `Xóa mức lời ${pct} của ${scope}? Báo giá cho phạm vi này sẽ dùng mức của tầng chung hơn.`;
                        if (!(await confirm(question, { title: 'Xóa mức lời', confirmLabel: 'Xóa', danger: true }))) return;
                        remove.mutate(t.id, {
                          onSuccess: () => onNotify({ type: 'success', message: `Đã xóa mức lời ${scope}.` }),
                          onError: (err) => onNotify({ type: 'error', message: errorText(err) }),
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </Table.Cell>
                </Table.Row>
              );
            })}
          </Table.Body>
        </Table.Root>
      </div>
    </div>
  );
}
