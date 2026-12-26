'use client';

import { useCallback } from 'react';
import { useSheetPreview } from '@/hooks/usePricingQueries';

/** "O5" -> { col: 15, row: 5 }; không phải địa chỉ ô thì trả null. */
export function parseCellAddress(address: string): { col: number; row: number } | null {
  const match = address.trim().match(/^([A-Za-z]{1,3})(\d{1,6})$/);
  if (!match) return null;
  const col = match[1].toUpperCase().split('').reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0);
  return { col, row: Number(match[2]) };
}

/** Lưới Excel thật quanh một ô, để người duyệt tự nhìn file gốc mà không phải mở Excel. */
export function SourceGrid({ batchId, sheet, cell }: { batchId: string; sheet: string; cell: string }) {
  const pos = parseCellAddress(cell);
  const { data, isLoading, isError } = useSheetPreview(batchId, sheet, cell, pos?.row ?? 0, pos?.col ?? 0, Boolean(pos));

  // Ô cần xem nằm xa bên phải thì cuộn riêng khung lưới tới đó, không cuộn cả trang
  const showTarget = useCallback((el: HTMLTableCellElement | null) => {
    const box = el?.closest<HTMLElement>('[data-grid-scroll]');
    if (!el || !box) return;
    const offset = el.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
    box.scrollLeft = offset - (box.clientWidth - el.offsetWidth) / 2;
  }, []);

  if (!pos) return null;
  if (isLoading) return <p role="status" className="text-[11px] text-slate-500">Đang đọc lưới ô từ file gốc…</p>;
  if (isError || !data || !data.is_spreadsheet || data.rows.length === 0) {
    return <p className="text-[11px] text-slate-500">{data?.message || 'Không xem được lưới ô của file gốc.'}</p>;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
        File gốc · sheet <strong>{sheet}</strong> · ô <strong className="text-blue-700">{cell}</strong>
      </div>
      <div className="overflow-x-auto" data-grid-scroll>
        <table className="w-full border-collapse text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
              <th scope="col" className="w-10 border-r border-slate-200 px-2 py-1 text-center">#</th>
              {data.col_headers.map((col) => (
                <th key={col.colIndex} scope="col" className="border-r border-slate-200 px-2.5 py-1 text-center font-bold">
                  {col.colLetter}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.rowNumber} className="border-b border-slate-100">
                <th scope="row" className="border-r border-slate-200 bg-slate-50 px-2 py-1 text-center font-semibold text-slate-500">
                  {row.rowNumber}
                </th>
                {row.cells.map((c) => (
                  <td
                    key={c.address}
                    ref={c.isTarget ? showTarget : undefined}
                    title={c.address}
                    className={`whitespace-nowrap border-r border-slate-100 px-2.5 py-1 ${
                      c.isTarget ? 'bg-amber-100 font-bold text-slate-900 ring-2 ring-inset ring-amber-500' : 'text-slate-700'
                    }`}
                  >
                    {c.value || <span className="text-slate-300">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
