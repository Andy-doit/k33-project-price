import type { QuoteAssumption } from './models';

/**
 * Giới hạn cân/kích thước viết thành chữ trong file.
 * Câu do code đọc ra là "không nhận / tối đa" thì khóa báo giá; câu do AI ghi chú,
 * hoặc câu nói vượt mức thì phụ thu, chỉ cảnh báo.
 */
export interface LimitRule {
  ruleCategory: string;
  sourceSheetName: string | null;
  notes: string | null;
}

export interface Parcel {
  weightKg: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  packageCount?: number;
}

// Khoảng cách tối đa giữa từ khóa và con số, đủ cho "không nhận ... thể tích chia 5000 vượt quá 30kgs"
const MAX_KG = /(?:tối đa|không nhận|không quá|giới hạn(?!\s*DIM))[^.;]{0,100}?(\d+(?:[.,]\d+)?)\s*kgs?/i;
const MAX_SIDE_CM = /(?:\bA\s*>|dài[^.;+]{0,25}?(?:không quá|tối đa))\s*(\d{2,3})\s*cm/i;
const MAX_SUM_CM = /tổng[^.;]{0,40}?(?:không quá|tối đa)\s*(\d{2,3})\s*cm/i;
const COMPENSATION = /đền bù|bồi thường|hoàn cước/i;

const num = (text: string) => Number(text.replace(',', '.'));

export function checkFileLimits(
  rules: LimitRule[],
  parcel: Parcel,
  divisor: number,
  sheetName: string,
): { assumptions: QuoteAssumption[]; blockReason: string | null } {
  const { weightKg, lengthCm = 0, widthCm = 0, heightCm = 0 } = parcel;
  const pieces = parcel.packageCount || 1;
  const dimPerBox = (lengthCm * widthCm * heightCm) / divisor;
  const found = new Map<string, { message: string; blocks: boolean }>();

  for (const { ruleCategory, notes } of rules) {
    if (!notes || COMPENSATION.test(notes)) continue;
    const blocks = ruleCategory === 'LIMIT' && !/phụ thu/i.test(notes);
    const add = (key: string, limit: string) => {
      if (found.get(key)?.blocks) return;
      found.set(key, { message: `Vượt mức ${limit} ghi trong file ("${notes}").`, blocks });
    };
    const kg = MAX_KG.exec(notes);
    if (kg) {
      const max = num(kg[1]);
      const perBill = /bill/i.test(notes) && !/kiện/i.test(notes);
      const actual = perBill ? Math.max(weightKg, dimPerBox * pieces) : Math.max(weightKg / pieces, dimPerBox);
      if (actual > max) add(`kg:${perBill}:${max}`, `${max}kg/${perBill ? 'bill' : 'kiện'}`);
    }
    const side = MAX_SIDE_CM.exec(notes);
    if (side && Math.max(lengthCm, widthCm, heightCm) > num(side[1])) add(`side:${side[1]}`, `cạnh dài ${side[1]}cm`);
    const sum = MAX_SUM_CM.exec(notes);
    if (sum && lengthCm + widthCm + heightCm > num(sum[1])) add(`sum:${sum[1]}`, `tổng 3 cạnh ${sum[1]}cm`);
  }

  const all = [...found.values()];
  const blocking = all.find((f) => f.blocks);
  return {
    assumptions: all.map((f) => ({
      code: 'OVER_FILE_LIMIT',
      messageVi: `${f.message} Hãng có thể không nhận, kiểm tra trước khi gửi khách.`,
      priceImpact: 'UNKNOWN' as const,
      sourceRef: `Sheet ${sheetName}`,
    })),
    blockReason: blocking ? `${blocking.message} Đổi dịch vụ hoặc tách kiện.` : null,
  };
}
