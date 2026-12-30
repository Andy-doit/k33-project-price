'use client';

import { Button, Input, Modal, ModalTitle, Select } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useState, useEffect } from 'react';
import { Search, Printer, Eye, X } from 'lucide-react';
import { useQuoteSnapshots } from '@/hooks/usePricingQueries';
import { useCustomers } from '@/hooks/useCustomers';
import { useQuoteDocument } from '@/hooks/useWorkspace';
import { QuoteLetterhead, QuoteTerms } from '@/components/blocks/QuoteLetterhead';
import { QuoteSharePanel } from '@/components/blocks/QuoteSharePanel';
import { TableSkeletonRows, QueryErrorRow } from '@/components/primitives/TableSkeletonRows';
import { formatRegionName } from '@/lib/labels';
import { formatAmount } from '@/lib/money';
import { formatKg } from '@/lib/weight';
import type { QuoteSnapshotItem } from '@/types/pricing';
import { estimateNote, exportInputOf, missingForFinalPrice } from '@/lib/export-gate';
import { formatPlainDate, formatStoredUtc } from '@/lib/datetime';

/** Máy chủ trả tối đa chừng này phiếu mới nhất mỗi lần (GET /quotes/snapshots, take: 50) */
const SNAPSHOT_LIST_LIMIT = 50;

/** Lý do máy tính giá khóa phiếu; phiếu nháp cũng phải nói ra, không chỉ "chưa duyệt" (góp ý v1 F-001) */
function lockReasonOf(s: QuoteSnapshotItem): string | null {
  if (s.is_quotable) return null;
  return s.unquotable_reason ?? 'Bản lưu cũ không ghi lý do';
}

/** Nước người báo giá đã nhập; phiếu bị chặn không có phần phiếu khách nên lấy từ dữ liệu nhập (S-01) */
function destinationOf(s: QuoteSnapshotItem): string | null {
  if (s.customer_view?.destination_country) return s.customer_view.destination_country;
  const typed = s.request_payload?.countryHint;
  return typeof typed === 'string' && typed.trim() ? typed.trim() : null;
}

/** Nút "Xem & In PDF" của một phiếu trong danh sách; phiếu bị lọc mất thì về ô tìm kiếm. */
function findSnapshotButton(code: string): HTMLElement | null {
  const row = Array.from(document.querySelectorAll<HTMLElement>('button[data-snapshot-code]')).find((b) => b.dataset.snapshotCode === code);
  return row ?? document.querySelector<HTMLElement>('input[data-snapshot-search]');
}

interface QuoteSnapshotsTabProps {
  initialSnapshotCode?: string;
  onConsumedInitialCode?: () => void;
  /** Mở sẵn bộ lọc theo khách (từ màn Khách hàng) */
  initialCustomerId?: string;
  onConsumedInitialCustomer?: () => void;
}

export function QuoteSnapshotsTab({
  initialSnapshotCode,
  onConsumedInitialCode,
  initialCustomerId,
  onConsumedInitialCustomer,
}: QuoteSnapshotsTabProps = {}) {
  const [search, setSearch] = useState<string>('');
  const [debounced, setDebounced] = useState<string>('');
  const [activeSnap, setActiveSnap] = useState<QuoteSnapshotItem | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!activeSnap) return;
    const onKey = (e: KeyboardEvent) => {
      // Radix đã dùng phím này (vd. đóng danh sách chọn trong hộp) thì không đóng cả phiếu
      if (e.key === 'Escape' && !e.defaultPrevented) setActiveSnap(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSnap]);

  const [customerId, setCustomerId] = useState(initialCustomerId ?? '');
  useEffect(() => {
    if (!initialCustomerId) return;
    setCustomerId(initialCustomerId);
    onConsumedInitialCustomer?.();
  }, [initialCustomerId, onConsumedInitialCustomer]);
  const { data: doc } = useQuoteDocument();
  const { data: customers = [] } = useCustomers(true);
  const { data: snapshots = [], isLoading, isError, error, refetch } = useQuoteSnapshots(debounced, customerId);

  useEffect(() => {
    if (!initialSnapshotCode || snapshots.length === 0) return;
    const found = snapshots.find((s) => s.snapshot_code === initialSnapshotCode);
    if (found) {
      setActiveSnap(found);
      onConsumedInitialCode?.();
    }
  }, [initialSnapshotCode, snapshots, onConsumedInitialCode]);

  // Nội dung được phép gửi khách của phiếu đang mở (null khi bị chặn)
  const view = activeSnap?.customer_view ?? null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden print:hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            Mỗi phiếu tạo ở <strong>So sánh giá</strong> hoặc <strong>Tính giá nhanh</strong> được lưu nguyên như lúc tạo, không bị đổi khi bảng giá thay đổi.
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Lọc theo khách hàng" value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-56">
            <option value="">Mọi khách</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.code}
              </option>
            ))}
          </Select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Tìm phiếu báo giá"
              data-snapshot-search
              placeholder="Tìm mã QT-..., tên khách, tuyến..."
              className="pl-8 w-64"
            />
          </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[540px]" aria-busy={isLoading}>
          <Table.Root size="1" variant="surface">
            <Table.Header className="bg-slate-50 text-slate-600 font-bold sticky top-0 border-b border-slate-200">
              <Table.Row>
                <Table.ColumnHeaderCell scope="col">Mã Báo Giá</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col">Tuyến & Dịch Vụ</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-center">Cân Tính Cước</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-right">Tổng Báo Giá</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-center">Trạng Thái</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col">Thời Gian Lưu</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-right">Thao Tác</Table.ColumnHeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body className="divide-y divide-slate-100">
              {isError ? (
                <QueryErrorRow
                  colSpan={7}
                  message={error instanceof Error ? error.message : undefined}
                  onRetry={() => void refetch()}
                />
              ) : isLoading ? (
                <TableSkeletonRows columns={7} rows={6} />
              ) : snapshots.length === 0 ? (
                <Table.Row>
                  <Table.Cell colSpan={7} className="text-center text-slate-500 italic">
                    {customerId || debounced.trim()
                      ? 'Không có phiếu khớp bộ lọc.'
                      : 'Chưa có phiếu báo giá nào. Bấm "Tạo phiếu" ở màn So sánh giá để lưu phiếu đầu tiên.'}
                  </Table.Cell>
                </Table.Row>
              ) : (
                snapshots.map((s) => (
                  <Table.Row key={s.id} className="hover:bg-slate-50">
                    <Table.Cell className="font-bold text-blue-700 whitespace-nowrap tabular-nums">
                      {s.snapshot_code}
                      {s.is_preview && (
                        <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-bold text-red-800">
                          NHÁP
                        </span>
                      )}
                      <div className="text-[11px] font-normal text-slate-600">{s.customer_name ?? 'Khách lẻ'}</div>
                    </Table.Cell>
                    <Table.Cell>
                      {/* Tên dễ đọc như trên phiếu; mã dịch vụ nội bộ để tra lại */}
                      <div className="font-semibold text-slate-800">
                        {s.customer_view
                          ? [s.customer_view.service_name, s.customer_view.delivery_time].filter(Boolean).join(' · ')
                          : s.service_name ?? formatRegionName(s.region)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {destinationOf(s) || formatRegionName(s.region)}
                        {s.service_code && <span className="font-mono"> · {s.service_code}</span>}
                      </div>
                    </Table.Cell>
                    <Table.Cell className="text-center font-semibold tabular-nums whitespace-nowrap">
                      {formatKg(s.chargeable_weight_kg)}
                    </Table.Cell>
                    <Table.Cell className="text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {s.is_quotable && s.level3_final !== null
                        ? formatAmount(s.level3_final, s.currency)
                        : 'Tạm khóa'}
                    </Table.Cell>
                    <Table.Cell className="text-center whitespace-nowrap">
                      {s.is_preview ? (
                        <div className="mx-auto max-w-[220px] whitespace-normal">
                          <span className="text-[11px] font-bold text-red-700">Không gửi khách</span>
                          {lockReasonOf(s) && (
                            <div className="text-[11px] text-slate-500">Tạm khóa: {lockReasonOf(s)}</div>
                          )}
                        </div>
                      ) : s.is_quotable && !s.export_block_reason ? (
                        <span className="text-[11px] font-medium text-emerald-700">Hợp lệ</span>
                      ) : s.is_quotable ? (
                        <div className="mx-auto max-w-[220px] whitespace-normal">
                          <span className="text-[11px] font-medium text-amber-800">Chưa gửi khách được</span>
                          <div className="text-[11px] text-slate-500">{s.export_block_reason}</div>
                        </div>
                      ) : (
                        <div className="mx-auto max-w-[220px] whitespace-normal">
                          <span className="text-[11px] font-medium text-rose-700">Tạm khóa</span>
                          <div className="text-[11px] text-slate-500">
                            {lockReasonOf(s)}
                          </div>
                        </div>
                      )}
                    </Table.Cell>
                    <Table.Cell className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                      {formatStoredUtc(s.created_at)}
                      {s.created_by && <div>bởi {s.created_by_name || s.created_by}</div>}
                    </Table.Cell>
                    <Table.Cell className="text-right whitespace-nowrap">
                      <Button variant="secondary" size="1"
                        type="button"
                        data-snapshot-code={s.snapshot_code}
                        onClick={() => setActiveSnap(s)}
                      >
                        <Eye className="w-3.5 h-3.5" /> Xem &amp; In PDF
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                ))
              )}
            </Table.Body>
          </Table.Root>
        </div>
        {!isLoading && !isError && snapshots.length >= SNAPSHOT_LIST_LIMIT && (
          <p className="px-4 py-2.5 border-t border-slate-200 text-xs text-slate-600" data-snapshot-limit-note>
            Đang hiện {SNAPSHOT_LIST_LIMIT} phiếu mới nhất{customerId || debounced.trim() ? ' khớp bộ lọc' : ''}. Phiếu cũ hơn vẫn được lưu: gõ mã
            QT-…, tên khách hoặc tuyến vào ô tìm, hoặc chọn khách ở ô lọc để thấy.
          </p>
        )}
      </div>

      {/* Printable Snapshot Modal */}
      {activeSnap && (
        <Modal
          onClose={() => setActiveSnap(null)}
          // Phiếu vừa tạo tự mở ở đây (nút "Tạo phiếu" ở màn So sánh đã mất): đóng thì về dòng của phiếu đó
          returnFocus={() => findSnapshotButton(activeSnap.snapshot_code)}
          className="print-sheet max-w-2xl space-y-5 overflow-x-hidden"
        >
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <QuoteLetterhead doc={doc} />
                <ModalTitle className="text-lg font-bold text-slate-900 mt-3">
                  {activeSnap.is_preview ? 'BẢN TÍNH THỬ NỘI BỘ' : 'PHIẾU BÁO GIÁ VẬN CHUYỂN QUỐC TẾ'}
                </ModalTitle>
                {activeSnap.is_preview && (
                  <div role="alert" className="mt-1 text-sm font-extrabold uppercase text-red-700">
                    Nháp từ bảng giá chưa duyệt — không gửi khách
                  </div>
                )}
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  Mã phiếu: <strong>{activeSnap.snapshot_code}</strong> · Ngày lập: {formatStoredUtc(activeSnap.created_at)}
                  {(activeSnap.created_by_name || activeSnap.created_by) && <> · Người lập: {activeSnap.created_by_name || activeSnap.created_by}</>}
                </div>
                {activeSnap.customer_name && (
                  <div className="text-sm text-slate-900 mt-1">
                    Kính gửi: <strong>{activeSnap.customer_name}</strong>
                  </div>
                )}
                {view?.valid_until && (
                  <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
                    Báo giá có hiệu lực đến: {formatPlainDate(view.valid_until)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <Button variant="dark"
                  type="button"
                  onClick={handlePrint}
                  disabled={activeSnap.export_block_reason !== null}
                >
                  <Printer className="w-4 h-4" /> In / Xuất PDF
                </Button>
                <Button variant="icon"
                  type="button"
                  onClick={() => setActiveSnap(null)}
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            {lockReasonOf(activeSnap) && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 print:hidden">
                <div className="font-bold">Giá đang bị khóa</div>
                <div className="mt-0.5">{lockReasonOf(activeSnap)}</div>
              </div>
            )}
            {activeSnap.export_block_reason && (
              <>
                <p className="text-xs font-semibold text-rose-700 print:hidden">{activeSnap.export_block_reason}</p>
                {/* Ctrl+P trên phiếu bị chặn chỉ in ra dòng này */}
                <p className="hidden print:block text-sm font-bold text-red-700">
                  Báo giá này chưa được phép gửi khách: {activeSnap.export_block_reason}
                </p>
              </>
            )}
            {!activeSnap.export_block_reason && missingForFinalPrice(exportInputOf(activeSnap.request_payload)).length > 0 && (
              <p className="text-sm font-bold text-amber-800">
                {estimateNote(missingForFinalPrice(exportInputOf(activeSnap.request_payload)))}
              </p>
            )}

            <div className={`grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-slate-50 p-3.5 rounded-lg border border-slate-200 ${activeSnap.export_block_reason ? 'print:hidden' : ''}`}>
              <div>
                <div className="text-slate-500">Nước nhận</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {destinationOf(activeSnap) ?? (view ? '—' : formatRegionName(activeSnap.region))}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Dịch vụ</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {activeSnap.customer_view?.service_name ?? 'Chuyển phát quốc tế'}
                  {activeSnap.customer_view?.delivery_time ? ` · ${activeSnap.customer_view.delivery_time}` : ''}
                </div>
                {activeSnap.customer_view?.area_note && (
                  <div className="text-[11px] text-amber-800">{activeSnap.customer_view.area_note}</div>
                )}
              </div>
              {view?.origin && (
                <div>
                  <div className="text-slate-500">Nhận hàng tại</div>
                  <div className="font-bold text-slate-900 mt-0.5">Kho {view.origin}</div>
                </div>
              )}
              <div>
                <div className="text-slate-500">Cân tính cước</div>
                <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                  {formatKg(activeSnap.chargeable_weight_kg)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">
                  Tổng cước{view ? ((view.vat_included ?? activeSnap.request_payload?.requireVat !== false) ? ' (đã gồm VAT)' : ' (chưa gồm VAT)') : ''}
                </div>
                <div className="font-bold text-emerald-700 mt-0.5 tabular-nums">
                  {activeSnap.is_quotable && activeSnap.level3_final !== null
                    ? formatAmount(activeSnap.level3_final, activeSnap.currency)
                    : 'Tạm khóa'}
                </div>
              </div>
            </div>

            <div className={`border border-slate-200 rounded-lg overflow-hidden text-xs ${activeSnap.export_block_reason ? 'print:hidden' : ''}`}>
              <div className="bg-slate-50 px-3 py-2 font-bold text-slate-700 border-b border-slate-200">
                Chi tiết khoản mục
              </div>
              <div className="divide-y divide-slate-100">
                {(activeSnap.customer_view?.lines
                  ?? (activeSnap.breakdown ?? []).filter((b) => ['CHARGED', 'INCLUDED', 'UNKNOWN'].includes(b.status)).map((b) => ({
                    label: b.labelVi ?? b.label_vi,
                    amount: b.status === 'CHARGED' ? b.amount : null,
                    note: b.status === 'INCLUDED' ? 'Đã gồm trong cước' : 'Chưa xác nhận',
                  }))
                ).map((line, i) => (
                  <div key={i} className="px-3 py-2 flex items-center justify-between gap-3">
                    <div className="font-medium text-slate-800">{line.label}</div>
                    <div className="font-bold text-slate-900 tabular-nums">
                      {line.amount === null ? (
                        <span className="font-medium text-slate-500">{line.note ?? '—'}</span>
                      ) : (
                        formatAmount(line.amount, activeSnap.currency)
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {view?.extra_costs_possible && (
              <p className="text-xs text-slate-600">
                * Chưa gồm phụ phí phát sinh theo hàng hóa, kích thước và địa chỉ nhận (nếu có).
              </p>
            )}
            {!activeSnap.export_block_reason && <QuoteTerms terms={doc?.terms} />}
            {!activeSnap.export_block_reason && !activeSnap.is_preview && activeSnap.is_quotable && activeSnap.customer_view && (
              <QuoteSharePanel code={activeSnap.snapshot_code} />
            )}
          </Modal>
      )}
    </div>
  );
}
