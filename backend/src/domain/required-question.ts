import type { Prisma } from '@prisma/client';

/**
 * Câu phải trả lời trước khi duyệt: câu mức BLOCKER, và câu quy tắc tính giá của một sheet
 * (RULE_*: làm tròn cân, bước cân...). Màn trợ lý đếm "còn N câu" theo đúng định nghĩa này,
 * nên số trên màn và số máy chủ dùng để chặn duyệt luôn bằng nhau.
 */
const RULE_PREFIX = 'RULE_';

export function isRequiredQuestion(q: { severity: string; questionKey: string; targetSheet: string | null }): boolean {
  return q.severity === 'BLOCKER' || (q.questionKey.startsWith(RULE_PREFIX) && Boolean(q.targetSheet));
}

export const OPEN_REQUIRED_QUESTIONS: Prisma.ClarificationQuestionWhereInput = {
  status: 'OPEN',
  OR: [{ severity: 'BLOCKER' }, { questionKey: { startsWith: RULE_PREFIX }, AND: [{ targetSheet: { not: null } }, { targetSheet: { not: '' } }] }],
};
