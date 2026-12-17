/**
 * "Chưa rõ PPXD/VAT — giữ khóa sheet": người dùng được chốt bảng giá mà không phải đoán số.
 * Dòng của sheet đó vẫn là UNKNOWN nên không bao giờ ra được báo giá.
 */
export const FUEL_HOLD_VALUE = 'FUEL_HOLD';
export const VAT_HOLD_VALUE = 'VAT_HOLD';
export const TAX_HOLD_VALUES = [FUEL_HOLD_VALUE, VAT_HOLD_VALUE];

type HeldQuestion = {
  questionKey: string;
  status: string;
  targetSheet: string | null;
  answerPayloadJson: string | null;
  answeredBy: string | null;
};

/** Sheet người dùng đã chọn giữ khóa vì chưa rõ PPXD (FUEL) hoặc VAT */
export function heldTaxSheets(questions: HeldQuestion[], tax: 'FUEL' | 'VAT'): string[] {
  const prefix = tax === 'FUEL' ? 'SHEET_FUEL:' : 'SHEET_VAT:';
  const field = tax === 'FUEL' ? 'fuel_status' : 'vat_status';
  return questions.flatMap((q) => {
    if (!q.questionKey.startsWith(prefix) || q.status !== 'ANSWERED' || !q.targetSheet) return [];
    if (!q.answeredBy || q.answeredBy === 'SIMULATION_TEST') return [];
    const payload = JSON.parse(q.answerPayloadJson || '{}') as Record<string, unknown>;
    return payload[field] === 'UNKNOWN' ? [q.targetSheet] : [];
  });
}

export const heldFuelSheets = (questions: HeldQuestion[]) => heldTaxSheets(questions, 'FUEL');
