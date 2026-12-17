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
  /** SPLIT_BILLS: người duyệt chốt vượt mức kg/bill thì tính theo tổng lô, chia nhiều bill */
  combinationMode?: string | null;
}

export const SPLIT_BILLS = 'SPLIT_BILLS';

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

/** "Trọng Lượng Tối Đa /Bill/Địa Chỉ : 70Kg" → 70. Giới hạn theo kiện không phải giới hạn bill. */
export function perBillLimitKg(notes: string | null): number | null {
  if (!notes || COMPENSATION.test(notes)) return null;
  const kg = MAX_KG.exec(notes);
  return kg && /bill/i.test(notes) && !/kiện/i.test(notes) ? num(kg[1]) : null;
}

// "21-30kg /kiện", ">90.0kg/ kiện", ">70KG/KIỆN": cột giá chỉ dành cho kiện đúng mức cân đó
const PACKAGE_RANGE = /(\d+(?:[.,]\d+)?)\s*(?:kgs?)?\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*kgs?\s*\/\s*(?:1\s*)?kiện/i;
const PACKAGE_ABOVE = /(>=|≥|>|trên|từ)\s*(\d+(?:[.,]\d+)?)\s*kgs?\s*\/\s*(?:1\s*)?kiện/i;

/** Lý do không áp được cột giá có điều kiện cân mỗi kiện, ghi ngay ở tên cột. */
export function packageConditionBlock(label: string, weightKg: number, packageCount?: number): string | null {
  const pieces = packageCount && packageCount > 1 ? packageCount : 1;
  const each = Math.round((weightKg / pieces) * 100) / 100;
  const range = PACKAGE_RANGE.exec(label);
  const above = range ? null : PACKAGE_ABOVE.exec(label);
  let condition: string;
  if (range) {
    if (each >= num(range[1]) && each <= num(range[2])) return null;
    condition = `kiện ${range[1]}–${range[2]}kg`;
  } else if (above) {
    const inclusive = /^(>=|≥|từ)$/i.test(above[1]);
    if (inclusive ? each >= num(above[2]) : each > num(above[2])) return null;
    condition = `kiện ${inclusive ? 'từ' : 'trên'} ${above[2]}kg`;
  } else {
    return null;
  }
  return `Cột giá này chỉ dành cho ${condition}, còn lô này ${each}kg/kiện (${weightKg}kg, ${pieces} kiện). Nhập đúng số kiện hoặc chọn dịch vụ khác.`;
}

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
  const split: QuoteAssumption[] = [];

  for (const { ruleCategory, notes, combinationMode } of rules) {
    if (!notes || COMPENSATION.test(notes)) continue;
    const billMax = perBillLimitKg(notes);
    if (billMax !== null && combinationMode === SPLIT_BILLS) {
      const lot = Math.max(weightKg, dimPerBox * pieces);
      if (lot > billMax) {
        split.push({
          code: 'SPLIT_INTO_BILLS',
          messageVi: `Lô ${lot}kg vượt ${billMax}kg/bill: giá tính theo tổng lô, gửi thành ${Math.ceil(lot / billMax)} bill (đã chốt cho sheet này).`,
          priceImpact: 'NEUTRAL',
          sourceRef: `Sheet ${sheetName}`,
        });
      }
      continue;
    }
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
    assumptions: [
      ...split,
      ...all.map((f) => ({
        code: 'OVER_FILE_LIMIT',
        messageVi: `${f.message} Hãng có thể không nhận, kiểm tra trước khi gửi khách.`,
        priceImpact: 'UNKNOWN' as const,
        sourceRef: `Sheet ${sheetName}`,
      })),
    ],
    blockReason: blocking ? `${blocking.message} Đổi dịch vụ hoặc tách kiện.` : null,
  };
}
