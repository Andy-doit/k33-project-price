'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Button, Checkbox } from '@/components/ui';
import { useBatchDiff, useBatchItems, useBatchSheets } from '@/hooks/usePricingQueries';
import { reasonTexts } from '@/components/blocks/PriceMatrix';
import type { BatchItemDiff, CandidateItem } from '@/types/pricing';

interface Props {
  batchId: string;
  batchStatus: string;
  /** Sheet muốn xem, do hội thoại yêu cầu (bấm "Xem trong bảng") */
  focusSheet: string;
  onOpenDetail: () => void;
  className?: string;
}

const PAGE = 200;

const money = (v: number | null | undefined, currency?: string) =>
  v == null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}${currency && currency !== 'VND' ? ` ${currency}` : ''}`;

const weight = (it: CandidateItem) =>
  it.weight_from === it.weight_to ? `${it.weight_from} kg` : `${it.weight_from}–${it.weight_to} kg`;

function changeLabel(d: BatchItemDiff | undefined): { text: string; cls: string } | null {
  if (!d || d.changeType === 'SAME') return null;
  if (d.changeType === 'NEW') return { text: 'mới', cls: 'text-blue-700' };
  const pct = `${d.diffPercent > 0 ? '+' : ''}${d.diffPercent.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
  return d.changeType === 'UP' ? { text: `▲ ${pct}`, cls: 'text-rose-700 font-semibold' } : { text: `▼ ${pct}`, cls: 'text-emerald-700 font-semibold' };
}

/**
 * Bảng giá nháp đọc từ file. Mọi con số do máy chủ trả về, hiển thị nguyên;
 * bấm một dòng để xem ô gốc và giá cũ. Sửa thì sang màn chi tiết (có kiểm tra xung đột).
 */
export function DraftTablePanel({ batchId, batchStatus, focusSheet, onOpenDetail, className = '' }: Props) {
  const { data: sheets = [] } = useBatchSheets(batchId);
  const [sheet, setSheet] = useState('');
  const [offset, setOffset] = useState(0);
  const [changedOnly, setChangedOnly] = useState(false);
  const [openRow, setOpenRow] = useState('');
  const { data: diff } = useBatchDiff(batchId, true);
  const { data: page, isLoading } = useBatchItems(batchId, 'ALL', '', sheet, offset, PAGE);

  useEffect(() => {
    if (focusSheet) {
      setSheet(focusSheet);
      setOffset(0);
    }
  }, [focusSheet]);
  useEffect(() => {
    if (!sheet && sheets[0]) setSheet(sheets[0].sheetName);
  }, [sheet, sheets]);

  const rows = useMemo(() => {
    const items = page?.items ?? [];
    if (!changedOnly || !diff) return items;
    return items.filter((it) => {
      const d = diff.diffs[it.id];
      return d && d.changeType !== 'SAME';
    });
  }, [page, changedOnly, diff]);

  const draft = batchStatus === 'PENDING_REVIEW';
  // Tên dịch vụ dài và lặp ý cột "Vùng": chỉ hiện khi mở một dòng
  const cols = 4;
  const total = page?.total ?? 0;

  return (
    <section aria-label="Bảng giá đọc từ file" className={`flex min-h-0 flex-col rounded-xl border border-slate-200 bg-white ${className}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5">
        <h2 className="text-sm font-bold text-slate-900">Bảng giá đọc từ file</h2>
        {draft && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">BẢN NHÁP · chưa dùng để báo giá</span>}
        {diff?.baselineBatchCode && (
          <span className="text-xs text-slate-500">so với {diff.baselineBatchCode}{diff.baselineVersion ? ` (bản ${diff.baselineVersion})` : ''}</span>
        )}
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
          <Checkbox checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
          Chỉ giá đổi
        </label>
      </header>

      {sheets.length > 1 && (
        <nav aria-label="Sheet" className="flex gap-1 overflow-x-auto border-b border-slate-100 px-2 py-1.5">
          {sheets.map((s) => (
            <button
              key={s.sheetName}
              type="button"
              aria-pressed={s.sheetName === sheet}
              onClick={() => {
                setSheet(s.sheetName);
                setOffset(0);
                setOpenRow('');
              }}
              className={`shrink-0 rounded-md px-2 py-1 text-xs ${
                s.sheetName === sheet ? 'bg-slate-900 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {s.sheetName} <span className="tabular-nums opacity-70">{s.total}</span>
              {s.errorCount > 0 && <span className="ml-1 text-rose-500">●</span>}
            </button>
          ))}
        </nav>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-slate-50 text-left text-slate-600">
            <tr>
              <th className="px-2 py-1.5 font-semibold">Vùng</th>
              <th className="px-2 py-1.5 font-semibold">Cân</th>
              <th className="px-2 py-1.5 text-right font-semibold">Giá file</th>
              <th className="px-2 py-1.5 text-right font-semibold">Đổi</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={cols} className="px-2 py-6 text-center text-slate-500">
                  Đang tải…
                </td>
              </tr>
            )}
            {!isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={cols} className="px-2 py-6 text-center text-slate-500">
                  {changedOnly ? 'Trang này không có giá nào đổi.' : 'Sheet này chưa có giá.'}
                </td>
              </tr>
            )}
            {rows.map((it) => {
              const d = diff?.diffs[it.id];
              const mark = changeLabel(d);
              const isOpen = openRow === it.id;
              return (
                <Fragment key={it.id}>
                  <tr
                    className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${isOpen ? 'bg-blue-50' : ''} ${
                      it.rule_check_status === 'ERROR' ? 'bg-rose-50' : ''
                    }`}
                    onClick={() => setOpenRow(isOpen ? '' : it.id)}
                  >
                    <td className="max-w-[22rem] truncate px-2 py-1.5 text-slate-800" title={it.dest_zone}>{it.dest_zone}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-slate-700">{weight(it)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums font-semibold text-slate-900">{money(it.base_rate, it.currency)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${mark?.cls ?? 'text-slate-400'}`}>{mark?.text ?? ''}</td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-blue-50">
                      <td colSpan={cols} className="px-3 pb-2.5 pt-1 text-xs text-slate-700">
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          <span>
                            Dịch vụ: <b>{it.service_name || it.service_code}</b>
                          </span>
                          <span>
                            Ô gốc: <b>{it.source_sheet_name}!{it.source_cell_address}</b>
                          </span>
                          {d?.previousRate != null && <span>Giá bản cũ: <b className="tabular-nums">{money(d.previousRate, it.currency)}</b></span>}
                          {it.raw_text_value && <span>Chữ trong file: “{it.raw_text_value}”</span>}
                          {it.rule_check_status !== 'VALID' && (
                            <span className="text-rose-700">
                              {reasonTexts(it.rule_violation_reasons).join('; ') || 'Cần kiểm tra'}
                            </span>
                          )}
                        </div>
                        {draft && (
                          <Button variant="link" type="button" className="mt-1" onClick={onOpenDetail}>
                            Sửa ô này ở màn chi tiết ↗
                          </Button>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {total > PAGE && (
        <footer className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
          <span className="tabular-nums">
            {offset + 1}–{Math.min(offset + PAGE, total)} / {total}
          </span>
          <span className="flex gap-2">
            <Button variant="secondary" type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
              Trước
            </Button>
            <Button variant="secondary" type="button" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
              Sau
            </Button>
          </span>
        </footer>
      )}
    </section>
  );
}
