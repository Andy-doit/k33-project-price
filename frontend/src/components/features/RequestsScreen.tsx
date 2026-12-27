'use client';

import React, { useState } from 'react';
import { Table } from '@radix-ui/themes';
import { Calculator, XCircle } from 'lucide-react';
import { Button, Modal, ModalTitle, Select, TextArea } from '@/components/ui';
import { TableSkeletonRows, QueryErrorRow } from '@/components/primitives/TableSkeletonRows';
import { useCloseQuoteRequest, useQuoteRequests, type QuoteRequest, type RequestStatus } from '@/hooks/useQuoteRequests';
import { formatDateTime } from '@/lib/datetime';
import { formatKg, kgNumber } from '@/lib/weight';
import type { ToastNotice } from '@/types/pricing';

const STATUS: Record<RequestStatus, { label: string; cls: string }> = {
  OPEN: { label: 'Chờ báo giá', cls: 'bg-amber-100 text-amber-900' },
  QUOTED: { label: 'Đã báo giá', cls: 'bg-emerald-100 text-emerald-800' },
  CLOSED: { label: 'Đã đóng', cls: 'bg-slate-100 text-slate-700' },
};

const shipment = (r: QuoteRequest) =>
  [
    formatKg(r.weight_kg),
    r.package_count ? `${r.package_count} kiện` : null,
    // Số kiểu Việt như cân nặng: 30,5×20×10 cm (F263)
    r.length_cm && r.width_cm && r.height_cm ? `${kgNumber(r.length_cm)}×${kgNumber(r.width_cm)}×${kgNumber(r.height_cm)} cm` : null,
    r.destination_zip ? `mã bưu chính ${r.destination_zip}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** Hộp yêu cầu báo giá khách gửi. Sales chỉ thấy yêu cầu của khách mình phụ trách. */
export function RequestsScreen({
  onNotify,
  onQuote,
  onOpenSnapshot,
}: {
  onNotify: (n: ToastNotice) => void;
  onQuote: (r: QuoteRequest) => void;
  onOpenSnapshot: (code: string) => void;
}) {
  const [status, setStatus] = useState<RequestStatus | 'ALL'>('OPEN');
  const { data: rows = [], isPending, isError, error, refetch } = useQuoteRequests(status);
  const [closing, setClosing] = useState<QuoteRequest | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs">
        <p className="text-slate-600">
          Khách gửi yêu cầu từ cổng khách. Bấm <strong>Báo giá</strong> để mở So sánh giá đã điền sẵn; phiếu bạn tạo sẽ hiện ở cổng của khách.
        </p>
        <Select aria-label="Lọc theo trạng thái" value={status} onChange={(e) => setStatus(e.target.value as RequestStatus | 'ALL')} className="w-44">
          <option value="OPEN">Chờ báo giá</option>
          <option value="QUOTED">Đã báo giá</option>
          <option value="CLOSED">Đã đóng</option>
          <option value="ALL">Tất cả</option>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <Table.Root size="1" variant="surface">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Yêu cầu</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Hàng gửi</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Trạng thái</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">Thao tác</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {isError ? (
              <QueryErrorRow colSpan={4} message={error instanceof Error ? error.message : undefined} onRetry={() => void refetch()} />
            ) : isPending ? (
              <TableSkeletonRows columns={4} rows={4} />
            ) : rows.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={4} className="text-center italic text-slate-500">
                  {status === 'OPEN' ? 'Không có yêu cầu nào đang chờ.' : 'Không có yêu cầu nào.'}
                </Table.Cell>
              </Table.Row>
            ) : (
              rows.map((r) => (
                <Table.Row key={r.id}>
                  <Table.Cell className="whitespace-nowrap">
                    <div className="font-bold text-slate-900 tabular-nums">{r.code}</div>
                    <div className="text-[11px] text-slate-600">{r.customer_name ?? '—'}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">{formatDateTime(r.created_at)}</div>
                  </Table.Cell>
                  <Table.Cell className="text-xs">
                    <div className="font-semibold text-slate-800">Đi {r.country}</div>
                    <div className="text-slate-600 tabular-nums">{shipment(r)}</div>
                    {r.goods && <div className="text-slate-600">Hàng: {r.goods}</div>}
                    {r.note && <div className="text-slate-500">Ghi chú: {r.note}</div>}
                  </Table.Cell>
                  <Table.Cell className="text-xs">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                    {r.status === 'CLOSED' && r.close_reason && <div className="mt-1 text-slate-500">{r.close_reason}</div>}
                    {r.status === 'QUOTED' && r.snapshot_code && (
                      <div className="mt-1">
                        <Button variant="link" size="1" type="button" onClick={() => onOpenSnapshot(r.snapshot_code as string)}>
                          {r.snapshot_code}
                        </Button>
                      </div>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    {r.status !== 'CLOSED' && (
                      <div className="inline-flex gap-2">
                        <Button variant={r.status === 'OPEN' ? 'primary' : 'secondary'} size="1" type="button" onClick={() => onQuote(r)}>
                          <Calculator className="size-3.5" aria-hidden="true" />
                          {r.status === 'OPEN' ? 'Báo giá' : 'Báo lại'}
                        </Button>
                        {r.status === 'OPEN' && (
                          <Button variant="softDanger" size="1" type="button" onClick={() => setClosing(r)} aria-label={`Đóng yêu cầu ${r.code}`}>
                            <XCircle className="size-3.5" aria-hidden="true" />
                            Đóng
                          </Button>
                        )}
                      </div>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))
            )}
          </Table.Body>
        </Table.Root>
      </div>

      {closing && <CloseDialog request={closing} onClose={() => setClosing(null)} onNotify={onNotify} />}
    </div>
  );
}

function CloseDialog({ request, onClose, onNotify }: { request: QuoteRequest; onClose: () => void; onNotify: (n: ToastNotice) => void }) {
  const close = useCloseQuoteRequest();
  const [reason, setReason] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    close.mutate(
      { id: request.id, reason: reason.trim() },
      {
        onSuccess: () => {
          onNotify({ type: 'success', message: `Đã đóng yêu cầu ${request.code}.` });
          onClose();
        },
        onError: (err) => onNotify({ type: 'error', message: err instanceof Error ? err.message : 'Đóng không được.' }),
      },
    );
  };
  return (
    <Modal onClose={onClose} closeOnOutside={false} className="max-w-md space-y-4">
      <form onSubmit={submit} className="flex flex-col gap-4 text-xs">
        <ModalTitle className="text-base font-bold">Đóng yêu cầu {request.code}</ModalTitle>
        <div className="flex flex-col gap-1">
          <label htmlFor="close-reason" className="font-semibold text-slate-700">
            Lý do (khách sẽ thấy)
          </label>
          <TextArea id="close-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Chưa có tuyến đi nước này" />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="danger" type="submit" disabled={!reason.trim() || close.isPending}>
            {close.isPending ? 'Đang đóng…' : 'Đóng yêu cầu'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
