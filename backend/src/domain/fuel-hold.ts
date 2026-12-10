/**
 * "Chưa biết PPXD — giữ khóa sheet": người dùng được chốt bảng giá mà không phải đoán số.
 * Dòng của sheet đó vẫn là UNKNOWN nên không bao giờ ra được báo giá.
 */
export const FUEL_HOLD_VALUE = 'FUEL_HOLD';

export function heldFuelSheets(
  questions: Array<{
    questionKey: string;
    status: string;
    targetSheet: string | null;
    answerPayloadJson: string | null;
    answeredBy: string | null;
  }>,
): string[] {
  return questions.flatMap((q) => {
    if (!q.questionKey.startsWith('SHEET_FUEL:') || q.status !== 'ANSWERED' || !q.targetSheet) return [];
    if (!q.answeredBy || q.answeredBy === 'SIMULATION_TEST') return [];
    const payload = JSON.parse(q.answerPayloadJson || '{}') as { fuel_status?: string };
    return payload.fuel_status === 'UNKNOWN' ? [q.targetSheet] : [];
  });
}
