/**
 * Quy tắc tính giá nhìn theo từng sheet: sheet nào đã chốt, còn câu nào, đang chờ đại lý hay đang khóa báo giá.
 * Kèm hai lối tắt: xác nhận mọi gợi ý có sẵn của đại lý, và chép câu trả lời từ sheet giống nhất ("Giống AIR US").
 */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { newSheetsOf, ruleLockedSheets } from '@modules/candidate/sheet-novelty';
import { SuggestedOption } from '../skill.types';
import { SkillContext } from './context';
import { ASK_SUPPLIER, RULE_CATEGORY } from './pricing-rules';
import { safeJsonParse } from './shared';
import { answerClarification } from './clarification-answer';
import { syncAndListClarifications } from './clarification-sync';

export type SheetRuleStatus = 'OPEN' | 'WAITING_SUPPLIER' | 'DONE';

export interface RuleAnswer {
  question_id: string;
  selected_option_value?: string;
  /** Câu không có lựa chọn sẵn (mức % VAT/PPXD) */
  payload?: Record<string, unknown>;
}

export interface SheetRuleQuestion {
  id: string;
  kind: string;
  question_vi: string;
  context_vi: string | null;
  status: string;
  answer_raw: string | null;
  answered_at: string | null;
  /** Lựa chọn đang được chọn (null nếu chưa trả lời) */
  chosen_value: string | null;
  options: SuggestedOption[];
}

export interface SheetRuleEntry {
  sheet: string;
  is_new: boolean;
  locked: boolean;
  status: SheetRuleStatus;
  open_count: number;
  questions: SheetRuleQuestion[];
  /** Sheet đã chốt giống nhất, kèm đúng các câu trả lời sẽ chép sang */
  copy_from: { sheet: string; answers: RuleAnswer[] } | null;
}

export interface SheetRulesView {
  editable: boolean;
  total: number;
  done: number;
  waiting: number;
  locked: number;
  suggested_answers: RuleAnswer[];
  source_label: string | null;
  sheets: SheetRuleEntry[];
}

const kindOf = (key: string) => key.split(':')[0];
const modeOf = (sheet: string) => sheet.normalize('NFC').trim().split(/\s+/)[0].toUpperCase();

export async function listSheetRules(ctx: SkillContext, batchId: string): Promise<SheetRulesView> {
  const batch = await ctx.prisma.candidateBatch.findUnique({ where: { id: batchId }, select: { batchStatus: true } });
  if (!batch) throw new NotFoundException('Không tìm thấy đợt bảng giá!');
  // Câu quy tắc được tạo lúc đồng bộ; đọc trước khi đồng bộ thì danh sách có thể còn trống
  await syncAndListClarifications(ctx, batchId);
  const [rows, order, fresh, locked] = await Promise.all([
    ctx.prisma.clarificationQuestion.findMany({ where: { batchId, category: RULE_CATEGORY } }),
    ctx.prisma.candidateItem.groupBy({ by: ['sourceSheetName'], where: { batchId }, _min: { sourceSheetIndex: true } }),
    newSheetsOf(ctx.prisma, batchId),
    ruleLockedSheets(ctx.prisma, batchId),
  ]);
  const sheetIndex = new Map(order.map((o) => [o.sourceSheetName, o._min.sourceSheetIndex ?? 0]));

  const bySheet = new Map<string, SheetRuleQuestion[]>();
  let sourceLabel: string | null = null;
  const suggested: RuleAnswer[] = [];
  for (const row of rows) {
    if (!row.targetSheet) continue;
    const options = safeJsonParse<SuggestedOption[]>(row.suggestedOptionsJson, []);
    const payload = safeJsonParse<{ option_value?: string }>(row.answerPayloadJson, {});
    const chosen = row.status === 'OPEN' ? null : payload.option_value ?? options.find((o) => o.label === row.answerRaw)?.value ?? null;
    const hint = options.find((o) => o.suggested);
    if (hint && row.status === 'OPEN') {
      suggested.push({ question_id: row.id, selected_option_value: hint.value });
      sourceLabel ??= /\(([^()]+)\)$/.exec(hint.label)?.[1] ?? null;
    }
    const list = bySheet.get(row.targetSheet) ?? [];
    list.push({
      id: row.id,
      kind: kindOf(row.questionKey),
      question_vi: row.questionVi,
      context_vi: row.contextVi,
      status: row.status,
      answer_raw: row.answerRaw,
      answered_at: row.answeredAt,
      chosen_value: chosen,
      options,
    });
    bySheet.set(row.targetSheet, list);
  }

  const lockedSet = new Set(locked);
  const sheets: SheetRuleEntry[] = [...bySheet].map(([sheet, questions]) => {
    const open = questions.filter((q) => q.status === 'OPEN').length;
    const waiting = questions.some((q) => q.chosen_value === ASK_SUPPLIER);
    questions.sort((a, b) => a.kind.localeCompare(b.kind));
    return {
      sheet,
      is_new: fresh.has(sheet),
      locked: lockedSet.has(sheet),
      status: open > 0 ? 'OPEN' : waiting ? 'WAITING_SUPPLIER' : 'DONE',
      open_count: open,
      questions,
      copy_from: null,
    };
  });
  // Thứ tự như trong file để thẻ không nhảy chỗ sau mỗi lần trả lời; sheet vùng xa (không có dòng giá) xếp cuối
  sheets.sort((a, b) => (sheetIndex.get(a.sheet) ?? 1e6) - (sheetIndex.get(b.sheet) ?? 1e6) || a.sheet.localeCompare(b.sheet));
  for (const entry of sheets) if (entry.status === 'OPEN') entry.copy_from = similarSheet(entry, sheets);

  return {
    editable: ['PENDING_REVIEW', 'APPROVED', 'ACTIVE'].includes(batch.batchStatus || ''),
    total: sheets.length,
    done: sheets.filter((s) => s.status === 'DONE').length,
    waiting: sheets.filter((s) => s.status === 'WAITING_SUPPLIER').length,
    locked: sheets.filter((s) => s.locked).length,
    suggested_answers: suggested,
    source_label: sourceLabel,
    sheets,
  };
}

/**
 * Sheet đã chốt mà mọi câu của sheet đích đều có câu cùng loại để chép, và lựa chọn đó có ở sheet đích.
 * Ưu tiên cùng đường bay/biển (AIR với AIR), rồi theo thứ tự trong file.
 */
function similarSheet(target: SheetRuleEntry, sheets: SheetRuleEntry[]): SheetRuleEntry['copy_from'] {
  const ranked = sheets
    .filter((s) => s !== target && s.status === 'DONE')
    .sort((a, b) => Number(modeOf(b.sheet) === modeOf(target.sheet)) - Number(modeOf(a.sheet) === modeOf(target.sheet)));
  for (const source of ranked) {
    const answers: RuleAnswer[] = [];
    for (const q of target.questions) {
      const from = source.questions.find((s) => s.kind === q.kind && s.chosen_value);
      if (!from?.chosen_value || !q.options.some((o) => o.value === from.chosen_value)) break;
      answers.push({ question_id: q.id, selected_option_value: from.chosen_value });
    }
    if (answers.length === target.questions.length) return { sheet: source.sheet, answers };
  }
  return null;
}

/** Trả lời nhiều câu liền nhau, chỉ đọc lại danh sách câu hỏi một lần ở cuối. Câu nào lỗi thì báo, câu khác vẫn ghi. */
export async function answerMany(ctx: SkillContext, batchId: string, answers: RuleAnswer[], editor?: string) {
  if (answers.length === 0) throw new BadRequestException('Chưa chọn câu nào để trả lời.');
  if (answers.length > 200) throw new BadRequestException('Quá nhiều câu trong một lần (tối đa 200).');
  const failed: Array<{ question_id: string; message: string }> = [];
  let answered = 0;
  for (const a of answers) {
    try {
      await answerClarification(ctx, batchId, a.question_id, { selected_option_value: a.selected_option_value, payload: a.payload, editor_name: editor }, { sync: false });
      answered += 1;
    } catch (err) {
      failed.push({ question_id: a.question_id, message: err instanceof Error ? err.message : 'Lỗi không rõ' });
    }
  }
  await syncAndListClarifications(ctx, batchId);
  return { answered, failed };
}
