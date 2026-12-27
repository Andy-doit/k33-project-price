import { SuggestedOption } from '../skill.types';
import { SkillContext } from './context';
import { safeJsonParse } from './shared';

type Tax = 'FUEL' | 'VAT';
const FIELDS = { FUEL: ['fuel_status', 'fuel_rate_percent'], VAT: ['vat_status', 'vat_rate_percent'] } as const;

export interface PreviousAnswer {
  status: 'INCLUDED' | 'EXCL';
  ratePercent: number;
  filename: string;
  answeredOn: string;
}

/** Câu trả lời người dùng đã chọn ở file trước của đúng nhà cung cấp, theo khóa "SHEET_VAT:<tên sheet>". */
export async function previousSheetAnswers(
  ctx: SkillContext,
  partnerId: string,
  batchId: string,
): Promise<Map<string, PreviousAnswer>> {
  const batches = await ctx.prisma.candidateBatch.findMany({
    where: { id: { not: batchId }, batchStatus: { not: 'REJECTED' }, receipt: { partnerId } },
    select: { id: true, receipt: { select: { sourceFilename: true } } },
  });
  const filenames = new Map(batches.map((b) => [b.id, b.receipt?.sourceFilename || '']));
  const rows = await ctx.prisma.clarificationQuestion.findMany({
    where: { batchId: { in: batches.map((b) => b.id) }, status: 'ANSWERED', category: { in: ['FUEL', 'VAT'] } },
    orderBy: { answeredAt: 'desc' },
  });
  const answers = new Map<string, PreviousAnswer>();
  for (const row of rows) {
    // Câu hệ thống tự đóng không phải quyết định của người
    if (answers.has(row.questionKey) || row.answeredBy === 'SYSTEM_EXTRACTOR') continue;
    const [statusKey, rateKey] = FIELDS[row.category as Tax];
    const payload = safeJsonParse<Record<string, unknown>>(row.answerPayloadJson, {});
    const status = payload[statusKey];
    const rate = status === 'INCLUDED' ? 0 : payload[rateKey];
    if ((status !== 'INCLUDED' && status !== 'EXCL') || typeof rate !== 'number') continue;
    answers.set(row.questionKey, {
      status,
      ratePercent: rate,
      filename: filenames.get(row.batchId) || '',
      answeredOn: (row.answeredAt || '').slice(0, 10),
    });
  }
  return answers;
}

/** Đưa đáp án lần trước lên đầu và ghi rõ nguồn. Người duyệt vẫn phải bấm chọn. */
export function withPreviousAnswer(
  category: Tax,
  options: SuggestedOption[],
  previous: PreviousAnswer | undefined,
  fileSaysExcluded: boolean,
): SuggestedOption[] {
  // File mới ghi "chưa gồm" mà lần trước chọn "đã gồm" thì không gợi ý
  if (!previous || (fileSaysExcluded && previous.status === 'INCLUDED')) return options;
  const [statusKey, rateKey] = FIELDS[category];
  const same = options.find((o) => {
    const payload = o.payload as Record<string, unknown>;
    return payload[statusKey] === previous.status && payload[rateKey] === previous.ratePercent;
  });
  const base: SuggestedOption = same ?? {
    label: previous.status === 'INCLUDED' ? 'Đã bao gồm' : `Chưa gồm, cộng ${previous.ratePercent.toLocaleString('vi-VN')}%`,
    value: `${category}_PREVIOUS`,
    action: category === 'FUEL' ? 'SET_FUEL' : 'SET_VAT',
    payload: { [statusKey]: previous.status, [rateKey]: previous.ratePercent },
  };
  const marked = { ...base, label: `${base.label} (giống lần trước: ${previous.filename}, ${previous.answeredOn})` };
  return [marked, ...options.filter((o) => o !== same)];
}
