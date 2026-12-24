/**
 * Đổi ý ở câu AI hỏi: trả các dòng giá mà câu trả lời trước đã đổi về đúng giá trị cũ, rồi mới áp câu trả lời mới.
 * Nhận ra thay đổi của câu trả lời trước bằng lịch sử sửa ghi cùng thời điểm trả lời (answeredAt).
 * Dòng đã bị người khác sửa tiếp (giá trị hiện tại khác giá trị câu trả lời trước ghi) thì để nguyên.
 */
import type { Prisma } from '@prisma/client';
import { randomUUID as uuidv4 } from 'crypto';
import { computeViolationReasons } from './clarification-sync';
import { addPercent } from '@domain/percent';

export const REVERT_PREFIX = 'Hoàn tác câu AI:';
/** Hành động của câu AI có đổi số trong dòng giá */
export const AI_NUMERIC_ACTIONS = ['SET_SHEET_DIM', 'SET_VAT', 'SET_FUEL', 'SET_WEIGHT_STEP'];
const FIELDS = ['dim_divisor', 'vat_status', 'fuel_status', 'weight_step'];

/** "EXCL (8%)" → { status: 'EXCL', pct: 8 } */
function parseTax(text: string): { status: string; pct: number | null } {
  const m = text.match(/^(\w+)\s*\(([^)%]*)%?\)/);
  if (!m) return { status: text.trim() || 'UNKNOWN', pct: null };
  const pct = m[2].trim() === 'null' || m[2].trim() === '' ? null : Number(m[2]);
  return { status: m[1], pct: Number.isFinite(pct) ? pct : null };
}
const num = (text: string): number | null => (text === 'null' || text === '' ? null : Number(text));

export async function revertAiAnswer(
  tx: Prisma.TransactionClient,
  input: { batchId: string; previousAnsweredAt: string; editor: string; nowIso: string; question: string },
): Promise<number> {
  const logs = await tx.candidateEditLog.findMany({
    where: {
      batchId: input.batchId,
      editedAt: input.previousAnsweredAt,
      fieldName: { in: FIELDS },
      NOT: { reason: { startsWith: REVERT_PREFIX } },
    },
  });
  if (logs.length === 0) return 0;
  const items = new Map(
    (
      await tx.candidateItem.findMany({
        where: { id: { in: [...new Set(logs.map((l) => l.itemId))] } },
        select: {
          id: true, baseRate: true, currency: true, dimDivisor: true, weightStep: true,
          fuelStatus: true, fuelRatePercent: true, vatStatus: true, vatRatePercent: true,
        },
      })
    ).map((i) => [i.id, i]),
  );

  const undo: Prisma.CandidateEditLogCreateManyInput[] = [];
  for (const log of logs) {
    const item = items.get(log.itemId);
    if (!item) continue;
    const now = (() => {
      switch (log.fieldName) {
        case 'dim_divisor': return String(item.dimDivisor ?? 'null');
        case 'weight_step': return String(item.weightStep ?? 'null');
        case 'fuel_status': return `${item.fuelStatus} (${item.fuelRatePercent ?? 'null'}%)`;
        default: return `${item.vatStatus} (${item.vatRatePercent ?? 'null'}%)`;
      }
    })();
    // Người khác đã sửa tiếp dòng này: không ghi đè
    if (now !== log.newValue) continue;

    const oldText = log.oldValue ?? '';
    let data: Prisma.CandidateItemUpdateInput;
    if (log.fieldName === 'dim_divisor') data = { dimDivisor: num(oldText) };
    else if (log.fieldName === 'weight_step') data = { weightStep: num(oldText) ?? undefined };
    else {
      const old = parseTax(oldText);
      const fuel = log.fieldName === 'fuel_status' ? old : { status: item.fuelStatus || 'UNKNOWN', pct: item.fuelRatePercent };
      const vat = log.fieldName === 'vat_status' ? old : { status: item.vatStatus || 'UNKNOWN', pct: item.vatRatePercent };
      const { reasons, ruleCheckStatus } = computeViolationReasons(fuel.status, vat.status, fuel.pct, vat.pct);
      data =
        log.fieldName === 'fuel_status'
          ? {
              fuelStatus: old.status,
              fuelRatePercent: old.pct,
              // Giá All-in theo PPXD cũ, tính như lúc trả lời PPXD
              baselineAllinRate:
                old.status === 'INCLUDED'
                  ? item.baseRate
                  : old.status === 'EXCL' && old.pct !== null
                    ? item.currency && item.currency !== 'VND'
                      ? addPercent(item.baseRate, old.pct, 2)
                      : addPercent(item.baseRate, old.pct)
                    : null,
              ruleViolationReasons: JSON.stringify(reasons),
              ruleCheckStatus,
            }
          : { vatStatus: old.status, vatRatePercent: old.pct, ruleViolationReasons: JSON.stringify(reasons), ruleCheckStatus };
    }
    await tx.candidateItem.update({ where: { id: item.id }, data });
    undo.push({
      id: uuidv4(),
      itemId: item.id,
      batchId: input.batchId,
      editedBy: input.editor,
      fieldName: log.fieldName,
      oldValue: log.newValue,
      newValue: log.oldValue,
      reason: `${REVERT_PREFIX} đổi câu trả lời cho "${input.question.slice(0, 80)}"`,
      editedAt: input.nowIso,
    });
  }
  for (let i = 0; i < undo.length; i += 500) await tx.candidateEditLog.createMany({ data: undo.slice(i, i + 500) });
  return undo.length;
}
