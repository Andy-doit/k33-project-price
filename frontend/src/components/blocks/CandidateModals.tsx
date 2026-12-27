'use client';

import { Button, Input, Select, TextArea, Modal, ModalTitle } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useRef, useEffect, useState } from 'react';
import { Eye, History, Image as ImageIcon, Download, Edit2 } from 'lucide-react';
import { useSheetPreview } from '@/hooks/usePricingQueries';
import type { CandidateItem, CandidateEditLog } from '@/types/pricing';
import { reasonTexts } from '@/components/blocks/PriceMatrix';
import { formatEditField, formatEditReason, formatEditValue, perStepLabel } from '@/lib/labels';
import { formatStoredUtc } from '@/lib/datetime';
import { formatAmount } from '@/lib/money';
import { formatKg, kgNumber } from '@/lib/weight';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '';

interface EditModalProps {
  item: CandidateItem | null;
  editRate: string;
  editFuel: string;
  editFuelPercent: string;
  editVat: string;
  editVatPercent: string;
  editNotes: string;
  editError: string | null;
  isSaving: boolean;
  onChangeRate: (val: string) => void;
  onChangeFuel: (val: string) => void;
  onChangeFuelPercent: (val: string) => void;
  onChangeVat: (val: string) => void;
  onChangeVatPercent: (val: string) => void;
  onChangeNotes: (val: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export function EditCandidateModal({
  item,
  editRate,
  editFuel,
  editFuelPercent,
  editVat,
  editVatPercent,
  editNotes,
  editError,
  isSaving,
  onChangeRate,
  onChangeFuel,
  onChangeFuelPercent,
  onChangeVat,
  onChangeVatPercent,
  onChangeNotes,
  onSave,
  onClose,
}: EditModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (item) inputRef.current?.focus();
  }, [item]);

  if (!item) return null;

  return (
    <Modal onClose={onClose} dismissable={!isSaving} closeOnOutside={false} className="max-w-md space-y-4">
        <ModalTitle className="font-bold text-base text-slate-900">
          Chỉnh Sửa Ô Cước
        </ModalTitle>
        <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-0.5">
          <div className="font-bold text-slate-800">{item.service_name}</div>
          <div>
            Mức cân: {formatKg(item.weight_to)} · Sheet {item.source_sheet_name} (Ô {item.source_cell_address})
          </div>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label htmlFor="edit-rate-input" className="font-bold text-slate-700 block mb-1">
              Cước Gốc ({item.currency || 'VND'}):
            </label>
            <Input
              ref={inputRef}
              id="edit-rate-input"
              inputMode="decimal"
              aria-invalid={Boolean(editError)}
              aria-describedby={editError ? 'edit-rate-error' : undefined}
              value={editRate}
              onChange={(e) => onChangeRate(e.target.value)}
              className="w-full"
            />
            {editError && (
              <p id="edit-rate-error" role="alert" className="text-[11px] text-rose-600 font-semibold mt-1">
                {editError}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="edit-fuel-select" className="font-bold text-slate-700 block mb-1">
              Phụ phí xăng dầu (PPXD):
            </label>
            <Select
              id="edit-fuel-select"
              value={editFuel}
              onChange={(e) => onChangeFuel(e.target.value)}
              className="w-full"
            >
              <option value="INCLUDED">Đã gồm PPXD</option>
              <option value="EXCL">Chưa gồm PPXD (cộng thêm %)</option>
              <option value="UNKNOWN">Chưa rõ PPXD — bảng chưa duyệt được</option>
            </Select>
          </div>

          {editFuel === 'EXCL' && (
            <div>
              <label htmlFor="edit-fuel-pct-input" className="font-bold text-slate-700 block mb-1">
                Tỷ lệ % PPXD áp dụng (để tính All-In Lần 1):
              </label>
              <Input
                id="edit-fuel-pct-input"
                type="text"
                inputMode="decimal"
                placeholder="VD: 18"
                value={editFuelPercent}
                onChange={(e) => onChangeFuelPercent(e.target.value)}
                className="w-full"
              />
            </div>
          )}

          <div>
            <label htmlFor="edit-vat-select" className="font-bold text-slate-700 block mb-1">
              Thuế GTGT (VAT):
            </label>
            <Select
              id="edit-vat-select"
              value={editVat}
              onChange={(e) => onChangeVat(e.target.value)}
              className="w-full"
            >
              <option value="INCLUDED">Đã gồm VAT</option>
              <option value="EXCL">Chưa gồm VAT (cộng thêm %)</option>
              <option value="UNKNOWN">Chưa rõ VAT — bảng chưa duyệt được</option>
            </Select>
          </div>

          {editVat === 'EXCL' && (
            <div>
              <label htmlFor="edit-vat-pct-input" className="font-bold text-slate-700 block mb-1">
                Tỷ lệ % VAT (để trống nếu chưa xác định %):
              </label>
              <Input
                id="edit-vat-pct-input"
                type="text"
                inputMode="decimal"
                placeholder="VD: 8 hoặc 10"
                value={editVatPercent}
                onChange={(e) => onChangeVatPercent(e.target.value)}
                className="w-full"
              />
            </div>
          )}

          <div>
            <label htmlFor="edit-notes-input" className="font-bold text-slate-700 block mb-1">
              Ghi Chú Kiểm Duyệt:
            </label>
            <TextArea
              id="edit-notes-input"
              value={editNotes}
              onChange={(e) => onChangeNotes(e.target.value)}
              rows={2}
              className="w-full"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary"
            type="button"
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button variant="primary"
            type="button"
            onClick={onSave}
            disabled={isSaving}
          >
            {isSaving ? 'Đang lưu...' : 'Lưu Thay Đổi'}
          </Button>
        </div>
      </Modal>
  );
}

/** Bỏ các thẻ kỹ thuật [XXX:...] trong ghi chú; chỉ giữ phần người đọc hiểu được. */
function cleanFootnote(raw: string, currency?: string | null): string {
  const cliff = /\[TIER_CLIFF:(\d+(?:\.\d+)?)kg=(\d+(?:\.\d+)?)->(\d+(?:\.\d+)?)kg=(\d+(?:\.\d+)?)\]/.exec(raw);
  const note = cliff
    ? ` Giá nhảy bậc: ${cliff[1]}kg là ${formatAmount(Number(cliff[2]), currency)}, ${cliff[3]}kg là ${formatAmount(Number(cliff[4]), currency)}.`
    : '';
  const text = raw
    .replace(/\[[A-Z_]+:[^\]]*\]/g, ' ')
    .replace(/\[[A-Z_]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s|·-]+|[\s|·-]+$/g, '');
  return (text + note).trim();
}

/** Ảnh gốc của bảng giá; bấm để phóng to rồi cuộn xem số. */
function SourceImage({ src }: { src: string }) {
  const [zoomed, setZoomed] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
        Không mở được ảnh gốc. Bấm &quot;Tải file gốc&quot; để xem.
      </div>
    );
  }
  return (
    <div className="max-h-[55vh] overflow-auto rounded-lg border border-slate-200 bg-slate-50">
      <button
        type="button"
        onClick={() => setZoomed((z) => !z)}
        aria-label={zoomed ? 'Thu nhỏ ảnh gốc' : 'Phóng to ảnh gốc'}
        className={`block ${zoomed ? 'w-[220%] cursor-zoom-out' : 'w-full cursor-zoom-in'}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- file gốc tải từ API, không tối ưu lại */}
        <img src={src} alt="Ảnh bảng giá gốc" className="w-full" onError={() => setFailed(true)} />
      </button>
    </div>
  );
}

export function ProvenanceModal({
  item,
  isBatchLocked,
  onEditItem,
  onClose,
}: {
  item: CandidateItem | null;
  isBatchLocked?: boolean;
  onEditItem?: (item: CandidateItem) => void;
  onClose: () => void;
}) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (item) closeBtnRef.current?.focus();
  }, [item]);

  const { data: preview, isLoading: isLoadingPreview } = useSheetPreview(
    item?.batch_id || '',
    item?.source_sheet_name || '',
    item?.source_cell_address || '',
    item?.source_row_index || 0,
    item?.source_col_index || 0,
    Boolean(item),
  );

  if (!item) return null;

  const isImage = item.provenance_type === 'IMAGE_BBOX' || /\.(jpe?g|png|webp)$/i.test(preview?.source_filename ?? '');
  const fileUrl = `${API_BASE}/api/v1/intake/batches/${item.batch_id}/download`;

  return (
    <Modal onClose={onClose} className={`${isImage ? 'max-w-5xl' : 'max-w-3xl'} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <ModalTitle className="font-bold text-base text-slate-900 flex items-center gap-2">
              <Eye className="w-5 h-5 text-blue-600" aria-hidden="true" />
              {isImage ? 'Đối chiếu ảnh gốc ↔ giá đọc được' : 'Đối Chiếu Lưới Excel Gốc ↔ Dữ Liệu Bóc Tách'}
            </ModalTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              {item.service_name} · {isImage ? (
                <strong>
                  {item.weight_to >= 99999 ? `từ ${formatKg(item.weight_from)} trở lên` : `${kgNumber(item.weight_from)}–${kgNumber(item.weight_to)} kg`}
                </strong>
              ) : (
                <>
                  Sheet <strong>{item.source_sheet_name}</strong> · Ô <strong>{item.source_cell_address}</strong>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={fileUrl}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition"
            >
              <Download className="w-3.5 h-3.5" /> Tải file gốc
            </a>
            <span className="text-[11px] font-bold bg-blue-100 text-blue-800 px-2.5 py-1 rounded">
              {item.provenance_type === 'IMAGE_BBOX' ? 'Ảnh / AI OCR' : 'Ô Excel'}
            </span>
          </div>
        </div>

        {isImage ? (
          <SourceImage src={fileUrl} />
        ) : (
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-3 text-[11px] text-slate-600">
            {/* Tên file dài liền (không khoảng trắng) thì xuống dòng, không tràn khỏi hộp */}
            <span className="font-semibold min-w-0 break-all">
              Lưới Excel thật quanh ô <strong className="text-blue-700">{item.source_cell_address}</strong>
              {preview?.source_filename ? ` (${preview.source_filename})` : ''}
            </span>
            {preview?.file_sha256 && (
              <span className="text-slate-500 tabular-nums shrink-0">SHA-256: {preview.file_sha256.slice(0, 12)}…</span>
            )}
          </div>
          {isLoadingPreview ? (
            <div role="status" className="p-6 text-center text-xs text-slate-500">Đang đọc lưới ô từ file Excel gốc...</div>
          ) : !preview || !preview.is_spreadsheet || preview.rows.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 bg-slate-50">
              {preview?.message || 'Không có dữ liệu lưới ô Excel cho dòng này.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table.Root size="1" variant="surface" className="text-[11px] tabular-nums">
                <Table.Header>
                  <Table.Row className="bg-slate-100 text-slate-600 border-b border-slate-200">
                    <Table.ColumnHeaderCell className="border-r border-slate-200 w-10 text-center">#</Table.ColumnHeaderCell>
                    {preview.col_headers.map((col) => (
                      <Table.ColumnHeaderCell key={col.colIndex} className="border-r border-slate-200 text-center font-bold">
                        {col.colLetter}
                      </Table.ColumnHeaderCell>
                    ))}
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {preview.rows.map((r) => (
                    <Table.Row key={r.rowNumber} className="border-b border-slate-100">
                      <Table.Cell className="border-r border-slate-200 bg-slate-50 text-center font-semibold text-slate-500">
                        {r.rowNumber}
                      </Table.Cell>
                      {r.cells.map((c) => (
                        <Table.Cell
                          key={c.address}
                          title={c.address}
                          className={`max-w-[220px] truncate border-r border-slate-100 whitespace-nowrap ${
                            c.isTarget
                              ? 'bg-amber-100 text-slate-900 font-bold ring-2 ring-inset ring-amber-500'
                              : 'text-slate-700'
                          }`}
                        >
                          {c.value || <span className="text-slate-300">—</span>}
                        </Table.Cell>
                      ))}
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Root>
            </div>
          )}
        </div>
        )}

        {reasonTexts(item.rule_violation_reasons, item.currency).length > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950">
            <div className="font-bold">Vì sao ô này cần kiểm</div>
            <ul className="mt-1 list-disc pl-4 space-y-0.5">
              {reasonTexts(item.rule_violation_reasons, item.currency).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Parsed Comparison */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 p-3.5 rounded-lg border border-slate-200">
          <div>
            <div className="text-slate-500">{isImage ? 'Chữ AI đọc trên ảnh' : `Chữ gốc ô ${item.source_cell_address}`}</div>
            <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
              {item.raw_text_value || item.base_rate.toLocaleString('vi-VN')}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Hệ thống đọc (Cước gốc)</div>
            <div className="font-bold text-blue-700 mt-0.5 tabular-nums">
              {formatAmount(item.base_rate, item.currency)} ({item.rate_unit === 'PER_KG' ? `${item.currency === 'VND' ? 'đ' : item.currency || '?'}/kg` : item.rate_unit === 'PER_STEP' ? perStepLabel(item.weight_step) : 'Theo mốc'})
            </div>
          </div>
          <div>
            <div className="text-slate-500">Giá All-In dự kiến (Lần 1)</div>
            <div className="font-bold text-emerald-700 mt-0.5 tabular-nums">
              {item.baseline_allin_rate !== null && item.baseline_allin_rate !== undefined
                ? formatAmount(item.baseline_allin_rate, item.currency)
                : 'Chờ bổ sung % PPXD'}
            </div>
          </div>
        </div>

        {!isImage && item.source_bounding_box && (
          <div className="p-2.5 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900">
            <div className="flex items-center gap-1 font-bold text-purple-800 mb-0.5">
              <ImageIcon className="w-4 h-4" aria-hidden="true" /> Tọa độ vùng nhận diện ảnh:
            </div>
            {item.source_bounding_box}
          </div>
        )}

        {item.footnote_text && cleanFootnote(item.footnote_text, item.currency) && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
            <strong>{isImage ? 'Ghi chú:' : 'Ghi chú trích từ Excel:'}</strong> {cleanFootnote(item.footnote_text, item.currency)}
          </div>
        )}

        <div className="flex justify-end gap-2">
          {!isBatchLocked && onEditItem && (
            <Button variant="primary"
              type="button"
              onClick={() => {
                onClose();
                onEditItem(item);
              }}
            >
              <Edit2 className="w-3.5 h-3.5" /> Sửa ô này
            </Button>
          )}
          <Button variant="dark"
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
          >
            Đóng
          </Button>
        </div>
      </Modal>
  );
}

export function AuditLogModal({
  itemId,
  logs,
  isLoading,
  onClose,
}: {
  itemId: string | null;
  logs: CandidateEditLog[];
  isLoading: boolean;
  onClose: () => void;
}) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (itemId) closeBtnRef.current?.focus();
  }, [itemId]);

  if (!itemId) return null;

  return (
    <Modal onClose={onClose} className="max-w-lg space-y-4">
        <ModalTitle className="font-bold text-base text-slate-900 flex items-center gap-2">
          <History className="w-5 h-5 text-blue-600" aria-hidden="true" />
          Lịch Sử Chỉnh Sửa
        </ModalTitle>
        {isLoading ? (
          <div role="status" className="text-xs text-slate-500 py-4 text-center">Đang tải lịch sử...</div>
        ) : logs.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded border border-slate-200">
            Ô cước này chưa có chỉnh sửa thủ công nào (giữ nguyên 100% giá trị bóc tách từ file).
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
            {logs.map((log) => (
              <div key={log.id} className="p-3 space-y-1">
                <div className="flex justify-between font-bold text-slate-800">
                  <span>{formatEditField(log.fieldName)}</span>
                  <span className="text-slate-500 text-[11px] tabular-nums">{formatStoredUtc(log.editedAt)}</span>
                </div>
                <div className="text-slate-600">
                  <span className="line-through text-rose-600">{formatEditValue(log.fieldName, log.oldValue)}</span> →{' '}
                  <span className="font-bold text-emerald-700">{formatEditValue(log.fieldName, log.newValue)}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Người sửa: {log.editedBy} · Lý do: {formatEditReason(log.reason)}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end">
          <Button variant="dark"
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
          >
            Đóng
          </Button>
        </div>
      </Modal>
  );
}
