/**
 * Khoảng hở cân nặng giữa hai dòng giá (vd 21–44kg rồi 45–70kg: hàng 44,5kg nằm ở đâu?).
 * Cảnh báo lưu lúc đọc file, khi chưa ai trả lời quy tắc làm tròn; sau khi Ops chọn "làm tròn lên 1 kg"
 * thì 44,5kg thành 45kg và khoảng hở đó không còn. Màn hình phải tính lại theo bước làm tròn đang lưu.
 */

export interface GapRow {
  sheetName: string;
  serviceCode: string;
  destZone: string | null;
  rateUnit: string;
  weightFrom: number;
  weightTo: number;
  /** Bước làm tròn của dòng; null = mặc định 0,5 kg như máy tính giá */
  weightStep: number | null;
}

/** Bước làm tròn của dòng phía trên đưa mọi cân lẻ trong khoảng hở lên tới dòng đó (giống cách máy tính giá chọn dòng). */
export function gapCoveredByStep(from: number, to: number, upper: Pick<GapRow, 'rateUnit' | 'weightStep'>): boolean {
  if (upper.rateUnit !== 'PER_KG' && upper.rateUnit !== 'PER_STEP') return false;
  const step = upper.weightStep && upper.weightStep > 0 ? upper.weightStep : 0.5;
  // Cân nhỏ nhất lớn hơn `from` sau khi làm tròn
  const next = (Math.floor(from / step + 1e-9) + 1) * step;
  return next >= to - 1e-9;
}

/** Hai dòng liền nhau cách nhau từ 0,9 kg trở lên là khoảng hở (cùng ngưỡng với bước đọc file). */
export function isWeightGap(prev: Pick<GapRow, 'rateUnit' | 'weightTo'>, curr: Pick<GapRow, 'rateUnit' | 'weightFrom'>): boolean {
  return curr.rateUnit !== 'PER_CBM' && prev.rateUnit !== 'PER_CBM' && prev.weightTo < 500 && curr.weightFrom - prev.weightTo >= 0.9;
}

/** Các khoảng hở còn mở của từng sheet, theo bước làm tròn hiện tại. */
export function openWeightGaps(rows: GapRow[]): Map<string, Array<[number, number]>> {
  const series = new Map<string, GapRow[]>();
  for (const r of rows) {
    const key = `${r.sheetName}::${r.serviceCode}::${r.destZone ?? ''}`;
    series.set(key, [...(series.get(key) ?? []), r]);
  }
  const bySheet = new Map<string, Array<[number, number]>>();
  for (const list of series.values()) {
    const sorted = [...list].sort((a, b) => a.weightFrom - b.weightFrom);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (!isWeightGap(prev, curr) || gapCoveredByStep(prev.weightTo, curr.weightFrom, curr)) continue;
      const gaps = bySheet.get(curr.sheetName) ?? [];
      if (!gaps.some(([a, b]) => a === prev.weightTo && b === curr.weightFrom)) gaps.push([prev.weightTo, curr.weightFrom]);
      bySheet.set(curr.sheetName, gaps);
    }
  }
  return bySheet;
}

export function weightGapText(sheetName: string, gaps: Array<[number, number]>): { titleVi: string; detailVi: string } {
  const [from, to] = gaps[0];
  const list = gaps.slice(0, 6).map(([x, y]) => `${x}–${y}kg`).join(', ');
  const more = gaps.length > 6 ? ` và ${gaps.length - 6} khoảng khác` : '';
  return {
    titleVi: `Khoảng hở cân nặng ${from}–${to}kg${gaps.length > 1 ? ` và ${gaps.length - 1} khoảng khác` : ''} (${sheetName})`,
    detailVi: `Bảng không có dòng cho cân nặng lẻ nằm giữa các mốc: ${list}${more} (VD: ${from + 0.5}kg). Chưa có quy tắc tự làm tròn lên hay lấy mốc dưới — cần xác nhận với hãng. Các mức cân này đang bị khoá khi báo giá.`,
  };
}

/**
 * Bỏ cảnh báo khoảng hở đã lưu khi sheet không còn khoảng hở nào theo bước làm tròn hiện tại.
 * Còn khoảng hở thì giữ nguyên câu chữ: khóa "đã kiểm" của Ops tính theo nội dung cảnh báo (finding-key.ts).
 */
export function refreshWeightGapFindings<F extends { code: string; sheetName: string }>(findings: F[], rows: GapRow[]): F[] {
  if (!findings.some((f) => f.code === 'WEIGHT_GAP')) return findings;
  const open = openWeightGaps(rows);
  return findings.filter((f) => f.code !== 'WEIGHT_GAP' || (open.get(f.sheetName)?.length ?? 0) > 0);
}
