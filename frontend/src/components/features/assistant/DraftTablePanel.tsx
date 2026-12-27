'use client';

import { ExternalLink } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Input } from '@/components/ui';
import { useBatchDiff, useBatchItems, useBatchSheets } from '@/hooks/usePricingQueries';
import { reasonTexts } from '@/components/blocks/PriceMatrix';
import type { BatchItemDiff, CandidateItem } from '@/types/pricing';
import { formatKg, kgNumber } from '@/lib/weight';

/** Chỗ hội thoại muốn chỉ tới (bấm "Xem trong bảng"); đổi `n` để chỉ lại cùng chỗ */
export interface TableFocus {
  sheet: string;
  cell?: string;
  n: number;
}

interface Props {
  batchId: string;
  batchStatus: string;
  focus?: TableFocus;
  onOpenDetail: () => void;
  /** Có thì hiện nút đóng (bảng nằm trong khung trượt) */
  onClose?: () => void;
  /** Thẻ tiêu đề; trong hộp thoại phải là tiêu đề của hộp thoại */
  Title?: React.ComponentType<{ className?: string; children: React.ReactNode }>;
  className?: string;
}

const H2 = ({ className, children }: { className?: string; children: React.ReactNode }) => <h2 className={className}>{children}</h2>;

const PAGE = 200;

const money = (v: number | null | undefined, currency?: string) =>
  v == null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}${currency && currency !== 'VND' ? ` ${currency}` : ''}`;

const weight = (it: CandidateItem) =>
  it.weight_from === it.weight_to ? formatKg(it.weight_from) : `${kgNumber(it.weight_from)}–${kgNumber(it.weight_to)} kg`;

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
export function DraftTablePanel({ batchId, batchStatus, focus, onOpenDetail, onClose, Title = H2, className = '' }: Props) {
  const { data: sheets = [] } = useBatchSheets(batchId);
  const [sheet, setSheet] = useState(focus?.sheet ?? '');
  const [offset, setOffset] = useState(0);
  const [changedOnly, setChangedOnly] = useState(false);
  const [openRow, setOpenRow] = useState('');
  const [typed, setTyped] = useState(focus?.cell ?? '');
  const [search, setSearch] = useState(focus?.cell ?? '');
  const { data: diff } = useBatchDiff(batchId, true);
  const { data: page, isLoading } = useBatchItems(batchId, 'ALL', search, sheet, offset, PAGE);
  const focusCell = focus?.cell?.toUpperCase() ?? '';
  const focusRef = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    if (!focus?.sheet) return;
    setSheet(focus.sheet);
    setOffset(0);
    setTyped(focus.cell ?? '');
    setSearch(focus.cell ?? '');
  }, [focus?.sheet, focus?.cell, focus?.n]);
  useEffect(() => {
    if (!sheet && sheets[0]) setSheet(sheets[0].sheetName);
  }, [sheet, sheets]);
  // Gõ xong mới tìm, không gọi máy chủ theo từng phím
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(typed.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [typed]);
  // Ô được chỉ tới: mở sẵn chi tiết và cuộn tới
  useEffect(() => {
    const hit = focusCell && page?.items.find((it) => it.source_cell_address === focusCell);
    if (!hit) return;
    setOpenRow(hit.id);
    focusRef.current?.scrollIntoView({ block: 'center' });
  }, [focusCell, page]);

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
  // Cột so bản cũ chỉ có nghĩa khi đại lý có bản trước
  const hasBaseline = Boolean(diff?.baselineBatchCode);
  const cols = hasBaseline ? 5 : 4;
  const total = page?.total ?? 0;

  return (
    <section aria-label="Bảng giá đọc từ file" className={`flex min-h-0 flex-col rounded-xl border border-slate-200 bg-white ${className}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5">
        <Title className="text-sm font-bold text-slate-900">Bảng giá đọc từ file</Title>
        {draft && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">BẢN NHÁP · chưa dùng để báo giá</span>}
        {diff?.baselineBatchCode && (
          <span className="text-xs text-slate-500">so với {diff.baselineBatchCode}{diff.baselineVersion ? ` (bản ${diff.baselineVersion})` : ''}</span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <Input
            aria-label="Tìm trong bảng"
            placeholder="Tìm vùng, dịch vụ hoặc ô (vd. E20)"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="w-64"
          />
          {hasBaseline && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
              <Checkbox checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
              Chỉ giá đổi
            </label>
          )}
          {onClose && (
            <Button variant="secondary" type="button" onClick={onClose}>
              Đóng
            </Button>
          )}
        </div>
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
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-slate-600">
            <tr>
              <th className="px-2 py-1.5 font-semibold">Vùng</th>
              <th className="px-2 py-1.5 font-semibold">Cân</th>
              <th className="px-2 py-1.5 text-right font-semibold">Giá file</th>
              {hasBaseline && <th className="px-2 py-1.5 text-right font-semibold">So bản cũ</th>}
              <th className="px-2 py-1.5 font-semibold">Ô gốc</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={cols} className="px-2 py-6 text-center text-slate-500">
                  <span role="status">Đang tải…</span>
                </td>
              </tr>
            )}
            {!isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={cols} className="px-2 py-6 text-center text-slate-500">
                  {search ? `Không thấy "${search}" trong sheet này.` : changedOnly ? 'Trang này không có giá nào đổi.' : 'Sheet này chưa có giá.'}
                </td>
              </tr>
            )}
            {rows.map((it) => {
              const d = diff?.diffs[it.id];
              const mark = changeLabel(d);
              const isOpen = openRow === it.id;
              const pointed = Boolean(focusCell) && it.source_cell_address === focusCell;
              return (
                <Fragment key={it.id}>
                  <tr
                    ref={pointed ? focusRef : undefined}
                    className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${isOpen ? 'bg-blue-50' : ''} ${pointed ? 'outline outline-2 -outline-offset-2 outline-amber-400' : ''} ${
                      it.rule_check_status === 'ERROR' ? 'bg-rose-50' : ''
                    }`}
                    onClick={() => setOpenRow(isOpen ? '' : it.id)}
                  >
                    <td className="px-2 py-1.5 text-slate-800">{it.dest_zone}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-slate-700">{weight(it)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums font-semibold text-slate-900">{money(it.base_rate, it.currency)}</td>
                    {hasBaseline && (
                      <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${mark?.cls ?? 'text-slate-500'}`}>{mark?.text ?? ''}</td>
                    )}
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono text-xs text-slate-500">{it.source_cell_address}</td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-blue-50">
                      <td colSpan={cols} className="px-3 pb-2.5 pt-1 text-sm text-slate-700">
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
                              {reasonTexts(it.rule_violation_reasons, it.currency).join('; ') || 'Cần kiểm tra'}
                            </span>
                          )}
                        </div>
                        {draft && (
                          <Button variant="link" type="button" className="mt-1" onClick={onOpenDetail}>
                            Sửa ô này ở màn chi tiết <ExternalLink aria-hidden className="size-3.5" />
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
