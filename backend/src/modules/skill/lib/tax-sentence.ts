import { BadRequestException } from '@nestjs/common';
import { SkillContext } from './context';

export type TaxCategory = 'FUEL' | 'VAT';

export interface SheetRate {
  sheet: string;
  status: 'INCLUDED' | 'EXCL';
  rate_percent: number;
}

/**
 * Giữ lại phần AI tách đúng: sheet phải nằm trong danh sách đang hỏi, và mức % phải là
 * con số người dùng đã gõ. AI không được thêm số.
 */
export function keepTypedRates(raw: unknown, sheets: string[], text: string): SheetRate[] {
  const typed = new Set((text.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => Number(n.replace(',', '.'))));
  const rows = Array.isArray((raw as { rows?: unknown })?.rows) ? (raw as { rows: unknown[] }).rows : [];
  const result = new Map<string, SheetRate>();
  for (const row of rows) {
    const { sheet, status, rate_percent: rate } = (row || {}) as Record<string, unknown>;
    if (typeof sheet !== 'string' || !sheets.includes(sheet)) continue;
    if (status === 'INCLUDED') result.set(sheet, { sheet, status, rate_percent: 0 });
    else if (status === 'EXCL' && typeof rate === 'number' && rate >= 0 && rate <= 100 && typed.has(rate)) {
      result.set(sheet, { sheet, status, rate_percent: rate });
    }
  }
  return Array.from(result.values());
}

/** Tách một câu thành mức cho từng sheet. Chỉ đề xuất để điền bảng, không ghi gì. */
export async function splitTaxSentence(ctx: SkillContext, batchId: string, category: TaxCategory, text: string) {
  const questions = await ctx.prisma.clarificationQuestion.findMany({
    where: { batchId, category, status: 'OPEN', questionKey: { startsWith: `SHEET_${category}:` } },
  });
  const sheets = questions.map((q) => q.targetSheet).filter((s): s is string => Boolean(s));
  if (sheets.length === 0) return { rows: [] };
  if (!ctx.aiGateway.isConfigured()) {
    throw new BadRequestException('Chưa cấu hình AI. Hãy chọn mức trực tiếp trong bảng bên dưới.');
  }
  const raw = await ctx.aiGateway.splitSheetRates(category, sheets, text.trim());
  if (!raw) throw new BadRequestException('AI chưa đọc được câu này. Hãy chọn mức trực tiếp trong bảng.');
  return { rows: keepTypedRates(raw, sheets, text) };
}
