'use client';

import { Button } from '@/components/ui';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Info } from 'lucide-react';
import type { BatchItemDiff, CandidateItem } from '@/types/pricing';
import { perStepLabel } from '@/lib/labels';
import { formatPercent, percentNumber } from '@/lib/money';
import { formatKg, kgNumber } from '@/lib/weight';

/** Mã lý do cảnh báo của một dòng giá. */
export function reasonCodes(raw: string[] | string | null | undefined): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      list = Array.isArray(parsed) ? parsed.map(String) : [raw];
    } catch {
      list = [raw];
    }
  }
  return list;
}

/** Lý do thuộc về cả sheet (trả lời một lần ở bước Việc cần làm), không tô riêng từng ô. */
const SHEET_LEVEL_REASONS = new Set(['UNKNOWN_FUEL_SURCHARGE', 'UNKNOWN_VAT']);

export function cellSpecificReasons(raw: string[] | string | null | undefined): string[] {
  return reasonCodes(raw).filter((c) => !SHEET_LEVEL_REASONS.has(c));
}

/** Lý do cảnh báo của một dòng giá, viết bằng lời người dùng hiểu. Mức sàn tính theo loại tiền của dòng đó. */
export function reasonTexts(raw: string[] | string | null | undefined, currency?: string | null): string[] {
  const unit = currency && currency !== 'VND' ? currency : 'đ';
  return reasonCodes(raw).map((r) => {
    const drop = /^PRICE_DROP_FLOOR_(\d+(?:\.\d+)?)$/.exec(r);
    if (drop) {
      return `Nặng hơn nhưng rẻ hơn mốc nhẹ trước đó — báo giá tạm áp sàn ${Number(drop[1]).toLocaleString('vi-VN')} ${unit}, chờ xác nhận với nhà cung cấp`;
    }
    if (r === 'UNKNOWN_FUEL_SURCHARGE') return 'Chưa rõ phụ phí xăng dầu (PPXD)';
    if (r === 'UNKNOWN_VAT') return 'Chưa rõ VAT';
    return r;
  });
}

const toLetters = (n: number): string => (n > 0 ? toLetters(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)) : '');

/** Cột/hàng của một ô: Excel ghi "B5", CSV ghi "R5C2" (hàng 5, cột 2) — cả hai đều ra cột B. */
export function cellColumn(address: string): { letters: string; number: number; row: number } {
  const rc = /^R(\d+)C(\d+)$/.exec(address);
  if (rc) return { letters: toLetters(Number(rc[2])), number: Number(rc[2]), row: Number(rc[1]) };
  const a1 = /^([A-Z]+)(\d*)/.exec(address);
  if (!a1) return { letters: '', number: 0, row: 0 };
  const number = a1[1].split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  return { letters: a1[1], number, row: Number(a1[2]) || 0 };
}

const colLetters = (address: string): string => cellColumn(address).letters;
const colNumber = (address: string): number => cellColumn(address).number;

// Dựng một lần rồi dùng lại: toLocaleString có options dựng Intl.NumberFormat mới mỗi lần gọi (MDN),
// sheet 1.500 ô mất cả trăm ms chỉ để định dạng số khi mở "Xem giá". Kết quả giống hệt toLocaleString.
const MONEY_VND = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const MONEY_FOREIGN = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export function money(value: number, currency?: string): string {
  return (currency && currency !== 'VND' ? MONEY_FOREIGN : MONEY_VND).format(value);
}

/** Tên mốc cân. Giá theo kg mà file chỉ ghi một điểm thì nói thẳng là chưa rõ áp đến đâu. */
function rowLabel(i: CandidateItem): { text: string; unclear: boolean } {
  const perKg = i.rate_unit === 'PER_KG';
  if (i.weight_to >= 9999) return { text: `từ ${formatKg(i.weight_from)} trở lên`, unclear: false };
  if (i.weight_from === i.weight_to) {
    return perKg ? { text: `từ ${formatKg(i.weight_from)}`, unclear: true } : { text: formatKg(i.weight_to), unclear: false };
  }
  return { text: `${kgNumber(i.weight_from)}–${kgNumber(i.weight_to)} kg`, unclear: false };
}

const SECTION_TITLE: Record<string, { title: string; hint: string }> = {
  PER_STEP: { title: 'Cộng thêm theo nấc cân', hint: 'cộng vào giá nấc đầu cho mỗi nấc tiếp theo, cỡ nấc ghi ở từng ô' },
  PER_SHIPMENT: { title: 'Giá cả kiện', hint: 'trả một lần cho cả lô, tính theo mốc cân' },
  PER_KG: { title: 'Giá theo kg', hint: 'đơn giá một kg × số kg' },
  PER_CBM: { title: 'Giá theo khối (CBM)', hint: 'đơn giá một mét khối' },
};

/** Câu mở đầu của tiêu đề dài trong file ("AIR CANADA BAO THUẾ / DOOR - DOOR ( Thịt, Fake... )" → phần trước dấu "("). */
function shortHeader(text: string): string {
  const cut = text.split(/\s\(/)[0].trim();
  return cut.length > 70 ? `${cut.slice(0, 68)}…` : cut;
}

/** Điều kiện nằm lẫn trong tiêu đề dài của file: phải hiện rõ, không để bị cắt mất. */
const NOTE_PATTERNS: RegExp[] = [
  /Chưa\s*(?:Bao\s*)?Gồm\s*(?:['"’‘]{1,2}[^'"’‘]+['"’‘]{1,2}|[^.…\n(/]{0,30})/i,
  /(?:Ko|Không)\s*Nhận\s*[^…\n(]{0,60}?(?=\.{2,}|…|$)/i,
  /Dim\s*\/?\s*\d{4}/i,
];

function describeColumn(texts: string[], destZone: string, serviceName: string): { title: string; sub: string; notes: string[] } {
  const clean = texts.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const notes: string[] = [];
  const stripped = clean.map((t) => {
    let out = t;
    for (const re of NOTE_PATTERNS) {
      const m = re.exec(out);
      if (m) {
        // file hay viết dính chữ ("Ko NhậnT.Tây"): tách ra cho dễ đọc
        const note = m[0].replace(/\s+/g, ' ').replace(/(Nhận)(?=[A-ZÀ-Ỹ])/, '$1 ').trim();
        if (!notes.some((n) => n.toLowerCase() === note.toLowerCase())) notes.push(note);
        out = out.replace(m[0], ' ');
      }
    }
    return out.replace(/\s+/g, ' ').replace(/[ ,.…\-/]+$/, '').trim();
  });
  const longText = stripped.find((t) => t.length >= 12);
  const title = longText ? shortHeader(longText.split(' / ')[0]) : destZone || serviceName;
  const seen = title.toLowerCase();
  let acc = seen;
  const pieces: string[] = [];
  const parts = [...stripped.filter((t) => t !== longText), destZone].flatMap((t) => t.split(' · '));
  for (const p of parts) {
    const k = p.trim().toLowerCase();
    if (!k || acc.includes(k)) continue;
    pieces.push(p.trim());
    acc += ' ' + k;
  }
  return { title, sub: pieces.join(' · '), notes: notes.slice(0, 3) };
}

export interface SheetFinding {
  code: string;
  titleVi: string;
  cellAddress?: string;
}

const FINDING_TEXT: Record<string, (n: number) => string> = {
  WEIGHT_GAP: (n) => `${n} khoảng hở mốc cân: file không ghi giá cho các cân nằm giữa hai mốc, báo giá cân đó sẽ bị chặn`,
  PRICE_DROP: (n) => `${n} chỗ cân nặng hơn mà giá lại rẻ hơn — nên hỏi lại nhà cung cấp`,
  TIER_CLIFF: (n) => `${n} chỗ giá nhảy bậc bất thường khi vượt mốc cân`,
  WEIGHT_OVERLAP: (n) => `${n} chỗ mốc cân chồng lên nhau`,
  MISSING_CURRENCY: () => 'Giá chưa ghi là tiền gì (USD hay VND)',
  DIM_DIVISOR_UNKNOWN: () => 'File không ghi rõ hệ số DIM (cân quy đổi) — hệ thống tạm chia 5000 (giả định, chưa phải từ file)',
  VAT_TRUNCATED: () => 'Câu nói về VAT trong file bị cụt, chưa rõ điều kiện',
  SINGLE_PRICE_CELL: () => 'Có ô giá đứng lẻ một mình — chưa chắc là giá cước',
};

/** Mã cảnh báo của Validator được nêu thành việc trong khung "Việc của sheet này". */
export const SHEET_TODO_CODES = new Set(Object.keys(FINDING_TEXT));

interface PriceMatrixProps {
  sheetName: string;
  items: CandidateItem[];
  isLoading?: boolean;
  /** Chữ tiêu đề gốc phía trên từng cột (theo chữ cái cột trong file). */
  columnHeaders?: Record<string, string[]>;
  findings?: SheetFinding[];
  /** Chênh lệch so với bản cũ, theo id dòng giá (chỉ truyền khi đang so sánh). */
  diffs?: Record<string, BatchItemDiff>;
  onInspect: (item: CandidateItem) => void;
  /** Mở bước "Việc cần làm" để trả lời các câu còn thiếu. */
  onGoTasks?: () => void;
  /** Ô cần cuộn tới và đánh dấu (khi mở từ danh sách cần kiểm). */
  focusCell?: string | null;
  /** Nút đặt cạnh tên sheet. */
  actions?: React.ReactNode;
}

/**
 * Bảng giá của một sheet dạng lưới như file Excel: hàng = mốc cân, cột = dịch vụ/vùng, một ô = một dòng giá.
 * Phần đầu nói rõ việc nào của sheet còn thiếu; giá theo kiện và giá theo kg tách thành hai phần riêng.
 */
export function PriceMatrix({ sheetName, items, isLoading, columnHeaders, findings = [], diffs, onInspect, onGoTasks, focusCell, actions }: PriceMatrixProps) {
  const [todosOpen, setTodosOpen] = useState(false);
  const [focusAddr, setFocusAddr] = useState<string | null>(null);
  const jumpIdx = useRef<Record<string, number>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const [moreRight, setMoreRight] = useState(false);

  const updateMoreRight = useCallback(() => {
    const el = scrollRef.current;
    setMoreRight(Boolean(el) && el!.scrollLeft + el!.clientWidth < el!.scrollWidth - 8);
  }, []);
  useEffect(() => {
    updateMoreRight();
    window.addEventListener('resize', updateMoreRight);
    return () => window.removeEventListener('resize', updateMoreRight);
  }, [updateMoreRight, items, columnHeaders]);
  useEffect(() => {
    setTodosOpen(false);
    setFocusAddr(null);
    jumpIdx.current = {};
  }, [sheetName]);
  useEffect(() => {
    if (!focusCell || items.length === 0) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-cell="${focusCell}"]`);
    if (!el) return;
    setFocusAddr(focusCell);
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const timer = window.setTimeout(() => setFocusAddr(null), 4000);
    return () => window.clearTimeout(timer);
  }, [focusCell, items.length, sheetName]);

  /** Cuộn tới ô thứ k trong danh sách ô liên quan tới một việc và đánh dấu nó. */
  const jumpTo = (key: string, addrs: string[]) => {
    if (addrs.length === 0) return;
    const k = (jumpIdx.current[key] ?? 0) % addrs.length;
    jumpIdx.current[key] = k + 1;
    const addr = addrs[k];
    setFocusAddr(addr);
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-cell="${addr}"]`);
    el?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    window.setTimeout(() => setFocusAddr((cur) => (cur === addr ? null : cur)), 4000);
  };

  const model = useMemo(() => {
    type Col = { code: string; destZone: string; serviceName: string; order: number; letter: string; currency?: string };
    const colMap = new Map<string, Col>();
    type Row = { key: string; text: string; unclear: boolean; from: number; unit: string; min: number | null };
    const rowMap = new Map<string, Row>();
    const cells = new Map<string, CandidateItem>();
    for (const i of items) {
      const order = colNumber(i.source_cell_address);
      const existing = colMap.get(i.service_code);
      if (!existing || order < existing.order) {
        colMap.set(i.service_code, {
          code: i.service_code,
          destZone: i.dest_zone || '',
          serviceName: i.service_name,
          order,
          letter: colLetters(i.source_cell_address),
          currency: i.currency,
        });
      }
      const unit = i.rate_unit ?? 'PER_SHIPMENT';
      const rowKey = `${unit}|${i.weight_from}|${i.weight_to}`;
      if (!rowMap.has(rowKey)) {
        const lbl = rowLabel(i);
        rowMap.set(rowKey, { key: rowKey, text: lbl.text, unclear: lbl.unclear, from: i.weight_from, unit, min: i.min_billable_weight ?? null });
      }
      const cellKey = `${rowKey}#${i.service_code}`;
      if (!cells.has(cellKey)) cells.set(cellKey, i);
    }
    const cols = Array.from(colMap.values()).sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
    const allRows = Array.from(rowMap.values()).sort((a, b) => a.from - b.from);
    const unitOrder = ['PER_SHIPMENT', 'PER_STEP', 'PER_KG', 'PER_CBM'];
    const rank = (u: string) => {
      const k = unitOrder.indexOf(u);
      return k < 0 ? 99 : k;
    };
    const units = Array.from(new Set(allRows.map((r) => r.unit))).sort((a, b) => rank(a) - rank(b));
    const sections = units.map((u) => ({ unit: u, rows: allRows.filter((r) => r.unit === u) }));
    return { cols, sections, rowCount: allRows.length, cells };
  }, [items]);

  const unclearKgRows = model.sections.flatMap((s) => (s.unit === 'PER_KG' ? s.rows.filter((r) => r.unclear) : []));
  const fuelUnknown = items.filter((i) => i.fuel_status === 'UNKNOWN').length;
  const vatUnknown = items.filter((i) => i.vat_status === 'UNKNOWN').length;
  const currencies = Array.from(new Set(items.map((i) => i.currency || 'VND')));
  const hasUnknownCurrency = currencies.includes('UNKNOWN');

  // Việc của sheet: mỗi việc một dòng, nói bằng lời thường
  const present = new Map<string, CandidateItem>();
  for (const i of items) present.set(i.source_cell_address, i);
  /** Ô thật trong bảng gần nhất với địa chỉ Validator nêu (cùng cột, hàng gần nhất). */
  const resolveAddr = (addr: string): string | null => {
    if (present.has(addr)) return addr;
    const { letters: col, row } = cellColumn(addr);
    let best: string | null = null;
    let bestD = Infinity;
    present.forEach((_v, a) => {
      const cell = cellColumn(a);
      if (cell.letters !== col) return;
      const d = Math.abs(cell.row - row);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    });
    return best;
  };
  const todos: Array<{ key: string; text: string; action?: boolean; cells?: string[] }> = [];
  if (fuelUnknown > 0) {
    todos.push({ key: 'fuel', text: `Chưa biết giá trong sheet đã gồm phụ phí xăng dầu (PPXD) hay chưa — ${fuelUnknown.toLocaleString('vi-VN')} dòng`, action: true });
  }
  if (vatUnknown > 0) {
    todos.push({ key: 'vat', text: `Chưa biết giá đã gồm VAT hay chưa — ${vatUnknown.toLocaleString('vi-VN')} dòng`, action: true });
  }
  const byCode = new Map<string, number>();
  const cellsByCode = new Map<string, string[]>();
  for (const f of findings) {
    byCode.set(f.code, (byCode.get(f.code) ?? 0) + 1);
    const a = f.cellAddress ? resolveAddr(f.cellAddress) : null;
    if (a) cellsByCode.set(f.code, [...(cellsByCode.get(f.code) ?? []), a]);
  }
  byCode.forEach((n, code) => {
    const fn = FINDING_TEXT[code];
    if (fn) {
      todos.push({
        key: `f-${code}`,
        text: fn(n),
        action: code === 'DIM_DIVISOR_UNKNOWN' || code === 'MISSING_CURRENCY',
        cells: code === 'DIM_DIVISOR_UNKNOWN' ? undefined : cellsByCode.get(code),
      });
    }
  });
  if (hasUnknownCurrency && !byCode.has('MISSING_CURRENCY')) {
    todos.push({ key: 'ccy', text: 'Giá chưa ghi là tiền gì', action: true });
  }
  if (unclearKgRows.length > 0 && !byCode.has('WEIGHT_GAP')) {
    todos.push({
      key: 'kg-unclear',
      text: `${unclearKgRows.length} mức giá theo kg chỉ ghi một mốc cân, file không nói áp dụng đến cân nào — báo giá cho cân nằm sau mốc đó sẽ bị chặn`,
    });
  }
  const warnList = items
    .filter((i) => i.rule_check_status === 'WARNING' && cellSpecificReasons(i.rule_violation_reasons).length > 0)
    .map((i) => i.source_cell_address);
  if (warnList.length > 0 && !byCode.has('PRICE_DROP')) {
    todos.push({ key: 'cells', text: `${warnList.length} ô giá cần kiểm (nền vàng trong bảng; bấm ô để xem lý do)`, cells: warnList });
  }

  // Thông tin đã đọc được từ file (không gồm giả định)
  const facts: string[] = [];
  facts.push(`tiền tệ ${currencies.filter((c) => c !== 'UNKNOWN').join('/') || '—'}`);
  if (vatUnknown === 0) {
    const vp = Array.from(new Set(items.filter((i) => i.vat_status === 'EXCL').map((i) => (typeof i.vat_rate_percent === 'number' ? percentNumber(i.vat_rate_percent) : '?'))));
    const incl = items.some((i) => i.vat_status === 'INCLUDED');
    facts.push(`VAT ${[incl ? 'đã gồm' : '', vp.length ? `chưa gồm ${vp.join('/')}%` : ''].filter(Boolean).join(' · ') || '—'}`);
  }
  if (fuelUnknown === 0) {
    const fp = Array.from(new Set(items.filter((i) => i.fuel_status === 'EXCL').map((i) => (typeof i.fuel_rate_percent === 'number' ? percentNumber(i.fuel_rate_percent) : '?'))));
    const incl = items.some((i) => i.fuel_status === 'INCLUDED');
    facts.push(`PPXD ${[incl ? 'đã gồm' : '', fp.length ? `chưa gồm ${fp.join('/')}%` : ''].filter(Boolean).join(' · ') || '—'}`);
  }

  if (isLoading) {
    return <p className="px-5 py-10 text-center text-sm text-slate-500">Đang dựng bảng giá của sheet {sheetName}…</p>;
  }
  if (items.length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-slate-500">Sheet {sheetName} không có dòng giá nào.</p>;
  }

  const colSpan = model.cols.length + 1;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-bold text-slate-900">
            {sheetName}
            <span className="ml-2 font-medium text-slate-600">
              {model.cols.length} cột giá · {model.rowCount} mốc cân · {items.length.toLocaleString('vi-VN')} giá
            </span>
          </h2>
          <p className="text-xs text-slate-700">{facts.join(' · ')}</p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {todos.length > 0 && (
              <Button variant="secondary" size="1"
                type="button"
                onClick={() => setTodosOpen((v) => !v)}
                aria-expanded={todosOpen}
              >
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                {todos.length} lưu ý
                {todosOpen ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
              </Button>
            )}
            {actions}
          </div>
        </div>
            {todosOpen && (
              <ul className="mt-2 max-h-32 space-y-1.5 overflow-y-auto rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
                {todos.map((t) => (
                  <li key={t.key} className="flex flex-wrap items-start gap-x-2 gap-y-0.5 text-xs text-amber-950">
                    <span className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-700" aria-hidden="true" />
                      {t.text}
                    </span>
                    {t.cells && t.cells.length > 0 && (
                      <Button variant="link"
                        type="button"
                        onClick={() => jumpTo(t.key, t.cells!)}
                      >
                        Xem ô {t.cells.length > 1 ? `(${t.cells.length}) →` : `${t.cells[0]} →`}
                      </Button>
                    )}
                    {t.action && onGoTasks && (
                      <Button variant="link" type="button" onClick={onGoTasks}>
                        Trả lời ngay →
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={updateMoreRight} className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 top-0 z-30 min-w-[8.5rem] border-b border-r border-slate-300 bg-slate-100 px-3 py-2 text-left font-bold text-slate-700"
              >
                Mốc cân
              </th>
              {model.cols.map((c) => {
                const texts = columnHeaders?.[c.letter] ?? [];
                const d = describeColumn(texts, c.destZone, c.serviceName);
                const title = d.title;
                return (
                  <th
                    key={c.code}
                    scope="col"
                    title={[...texts, c.serviceName].join('\n')}
                    className="sticky top-0 z-20 min-w-[9rem] border-b border-r border-slate-200 bg-slate-100 px-3 py-2 text-right align-bottom leading-tight text-slate-800"
                  >
                    <div className="line-clamp-3 font-bold">{title}</div>
                    {d.sub && <div className="mt-0.5 line-clamp-2 text-[11px] font-medium text-slate-600">{d.sub}</div>}
                    {d.notes.map((n) => (
                      <div key={n} className="mt-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold leading-snug text-amber-950">
                        {n}
                      </div>
                    ))}
                    <div className="mt-0.5 text-[11px] font-medium text-slate-600">
                      cột {c.letter}
                      {c.currency && c.currency !== 'VND' ? ` · ${c.currency}` : ''}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          {model.sections.map((sec) => {
            const meta = SECTION_TITLE[sec.unit] ?? { title: sec.unit, hint: '' };
            return (
              <tbody key={sec.unit}>
                <tr>
                  <th
                    colSpan={colSpan}
                    scope="colgroup"
                    className="border-b border-slate-300 bg-slate-200/70 px-3 py-1.5 text-left text-xs font-bold text-slate-800"
                  >
                    {meta.title} <span className="font-medium text-slate-600">— {meta.hint}</span>
                  </th>
                </tr>
                {sec.rows.map((r) => (
                  <tr key={r.key} className="hover:bg-blue-50/40">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-r border-slate-300 bg-white px-3 py-1.5 text-left font-semibold tabular-nums text-slate-800"
                    >
                      {r.text}
                      {r.min ? <span className="ml-1 text-[11px] font-bold text-indigo-700">tối thiểu {r.min}kg</span> : null}
                      {r.unclear && (
                        <span
                          title="File chỉ ghi giá ở mốc này, không nói áp dụng đến cân nào. Báo giá cho cân nằm sau mốc đang bị chặn cho tới khi xác nhận với nhà cung cấp."
                          className="ml-1.5 inline-flex align-middle text-amber-700"
                        >
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          <span className="sr-only">chưa rõ áp đến cân nào</span>
                        </span>
                      )}
                    </th>
                    {model.cols.map((c) => {
                      const item = model.cells.get(`${r.key}#${c.code}`);
                      if (!item) {
                        return (
                          <td key={c.code} className="border-b border-r border-slate-100 bg-slate-50/60 px-3 py-1.5 text-right text-slate-300">
                            —
                          </td>
                        );
                      }
                      const warn = item.rule_check_status === 'WARNING' && cellSpecificReasons(item.rule_violation_reasons).length > 0;
                      const err = item.rule_check_status === 'ERROR';
                      const tip = [
                        `Ô ${item.source_sheet_name}!${item.source_cell_address}`,
                        item.raw_text_value ? `Gốc: ${item.raw_text_value}` : '',
                        ...reasonTexts(item.rule_violation_reasons, item.currency),
                      ]
                        .filter(Boolean)
                        .join('\n');
                      const unitSuffix = item.rate_unit === 'PER_KG' ? ' /kg' : item.rate_unit === 'PER_STEP' ? ` ${perStepLabel(item.weight_step)}` : '';
                      const diff = diffs?.[item.id];
                      return (
                        <td
                          key={c.code}
                          data-cell={item.source_cell_address}
                          className={`border-b border-r p-0 ${
                            focusAddr === item.source_cell_address
                              ? 'bg-blue-100 outline outline-2 -outline-offset-2 outline-blue-600'
                              : err
                                ? 'border-rose-200 bg-rose-50'
                                : warn
                                  ? 'border-amber-200 bg-amber-100/70'
                                  : 'border-slate-100'
                          }`}
                        >
                          <Button variant="plain"
                            type="button"
                            title={tip}
                            aria-label={`${c.destZone || c.serviceName} (cột ${c.letter}),${r.text}: ${money(item.base_rate, item.currency)}${unitSuffix}${warn ? ', cần kiểm tra' : ''}`}
                            onClick={() => onInspect(item)}
                            className="block w-full px-3 py-1.5 text-right font-semibold tabular-nums text-slate-900 hover:bg-blue-100/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
                          >
                            {warn || err ? <AlertTriangle className="mr-1 inline h-3 w-3 text-amber-700" aria-hidden="true" /> : null}
                            {money(item.base_rate, item.currency)}
                            {unitSuffix && <span className="ml-0.5 text-[11px] font-medium text-indigo-700">{unitSuffix}</span>}
                            {diff && (diff.changeType === 'UP' || diff.changeType === 'DOWN') && (
                              <span className={`block text-[11px] font-bold ${diff.changeType === 'UP' ? 'text-rose-700' : 'text-emerald-700'}`}>
                                {diff.changeType === 'UP' ? '▲' : '▼'} {Math.abs(diff.diffAmount ?? 0).toLocaleString('vi-VN')} ({formatPercent(Math.abs(diff.diffPercent ?? 0))})
                              </span>
                            )}
                            {diff?.changeType === 'NEW' && <span className="block text-[11px] font-bold text-blue-700">mới</span>}
                          </Button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      {moreRight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-40 flex w-10 items-center justify-end bg-gradient-to-l from-slate-400/40 to-transparent pr-1 text-slate-700"
        >
          <ChevronRight className="h-5 w-5" />
        </div>
      )}
      </div>

      <p className="flex items-start gap-1.5 border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-600">
        <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        <span>
          {unclearKgRows.length > 0 && '⚠ cạnh mốc cân = file không nói áp đến cân nào, cân sau mốc đó chưa báo được. '}Bấm một ô để xem trong file gốc hoặc sửa. Nền vàng = cần kiểm; “—” = file không ghi giá.
        </span>
      </p>
    </div>
  );
}
