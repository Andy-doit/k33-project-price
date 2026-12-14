'use client';

import { useState } from 'react';
import { Button, Input, Select, Modal, ModalTitle } from '@/components/ui';
import { useSourceSearch } from '@/hooks/usePricingQueries';

const columnOf = (address: string) => address.replace(/\d+$/, '');
/** Cột "AA" đứng sau "Z" */
const byColumn = (a: string, b: string) => a.length - b.length || a.localeCompare(b);
const START = { q: '', sheet: '', offset: 0, row: 0 };

/** Tra file Excel gốc ngay trên app, kể cả bảng máy chưa chuyển thành giá (container, phí phát, vùng xa). */
export function SourceBrowser({ batchId, fileName, onClose }: { batchId: string; fileName: string; onClose: () => void }) {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState(START);
  const { data, isFetching, error } = useSourceSearch(batchId, query);

  const searching = query.q.trim() !== '';
  const shownSheet = query.sheet || (searching ? '' : data?.sheets[0]?.name ?? '');
  const results = data?.results ?? [];
  const columns = Array.from(new Set(results.flatMap((r) => r.cells.map((c) => columnOf(c.address))))).sort(byColumn);
  const from = data && data.total > 0 ? data.offset + 1 : 0;
  const to = data ? data.offset + results.length : 0;
  const page = (offset: number) => setQuery({ ...query, offset: Math.max(0, offset), row: 0 });

  return (
    <Modal onClose={onClose} className="w-[min(72rem,95vw)] space-y-3">
      <ModalTitle className="text-base font-bold text-slate-900">Tra file gốc</ModalTitle>
      <p className="text-xs text-slate-600">
        {fileName} · đọc thẳng từ file Excel, gồm cả bảng chưa đưa vào giá. Số ở đây chưa được tính vào báo giá.
      </p>

      <form
        role="search"
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ ...START, q: draft.trim(), sheet: query.sheet });
        }}
      >
        <Input
          type="search"
          autoFocus
          aria-label="Chữ cần tìm trong file"
          placeholder="Ví dụ: container, phí phát, Mindanao"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-72"
        />
        <Select
          aria-label="Chọn sheet"
          value={shownSheet}
          onChange={(e) => setQuery({ ...START, q: query.q, sheet: e.target.value })}
          className="max-w-xs"
        >
          {searching && <option value="">Mọi sheet</option>}
          {data?.sheets.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} ({s.rows.toLocaleString('vi-VN')} dòng)
            </option>
          ))}
        </Select>
        <Button variant="primary" type="submit">
          Tìm
        </Button>
        {searching && (
          <Button variant="link" type="button" onClick={() => { setDraft(''); setQuery({ ...START, sheet: query.sheet }); }}>
            Bỏ từ khóa
          </Button>
        )}
      </form>

      <p role="status" className="text-xs text-slate-600 tabular-nums">
        {error
          ? error.message
          : !data
            ? 'Đang đọc file gốc, file lớn có thể mất vài giây…'
            : data.total === 0
              ? 'Không dòng nào chứa đủ các từ này. Thử bớt từ hoặc chọn "Mọi sheet".'
              : `Dòng ${from.toLocaleString('vi-VN')}–${to.toLocaleString('vi-VN')} trên ${data.total.toLocaleString('vi-VN')}${isFetching ? ' · đang tải…' : ''}`}
      </p>

      {!error && results.length > 0 && (
        <div className="max-h-[55vh] overflow-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-[11px] tabular-nums">
            <thead className="sticky top-0 bg-slate-100 text-slate-600">
              <tr>
                <th scope="col" className="px-2 py-1 text-left">{searching ? 'Sheet · dòng' : 'Dòng'}</th>
                {columns.map((column) => (
                  <th key={column} scope="col" className="border-l border-slate-200 px-2 py-1 text-center">{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results.map((result) => (
                <tr key={`${result.sheet}!${result.row}`} className="border-t border-slate-100">
                  <th scope="row" className="whitespace-nowrap bg-slate-50 px-2 py-1 text-left font-semibold text-slate-600">
                    {searching ? (
                      <Button
                        variant="link"
                        size="1"
                        type="button"
                        title="Mở sheet tại dòng này để xem các dòng xung quanh"
                        onClick={() => { setDraft(''); setQuery({ ...START, sheet: result.sheet, row: Math.max(1, result.row - 8) }); }}
                      >
                        {result.sheet} · {result.row}
                      </Button>
                    ) : (
                      result.row
                    )}
                  </th>
                  {columns.map((column) => (
                    <td key={column} className="max-w-xs border-l border-slate-100 px-2 py-1 align-top text-slate-700">
                      {result.cells.find((c) => columnOf(c.address) === column)?.value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button variant="secondary" type="button" disabled={!data || data.offset === 0} onClick={() => page((data?.offset ?? 0) - (data?.limit ?? 50))}>
            ← Trước
          </Button>
          <Button variant="secondary" type="button" disabled={!data || to >= data.total} onClick={() => page(to)}>
            Sau →
          </Button>
        </div>
        <Button variant="secondary" type="button" onClick={onClose}>
          Đóng
        </Button>
      </div>
    </Modal>
  );
}
