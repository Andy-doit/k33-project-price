import type { AssistantDiffCounts, BatchSummaryResponse, ClarificationQuestionItem } from '@/types/pricing';

/**
 * Trợ lý bảng giá: chia việc thành phần làm ngay trong hội thoại và phần mở màn chi tiết.
 * Không quyết định gì về dữ liệu: chỉ sắp xếp những gì máy chủ đã trả về.
 */

export type TaxCategory = 'FUEL' | 'VAT';

export interface QuestionPlan {
  /** Hỏi chung VAT / xăng dầu cho nhiều sheet một lần */
  taxGroups: Array<{ category: TaxCategory; questions: ClarificationQuestionItem[] }>;
  /** Trả lời ngay bằng nút hoặc câu gõ tay */
  inline: ClarificationQuestionItem[];
  /** Cần màn chi tiết: đối chiếu lưới ô gốc, mã vùng xa, tỷ giá, mức phí gõ tay */
  detail: ClarificationQuestionItem[];
}

const DETAIL_KEY = /^(UNREAD_CELLS|UNREAD_TEXT|READBACK_MISMATCH|REMOTE_ZIP_GROUP):/;

/** Câu hỏi bắt buộc còn mở, chia theo cách trả lời */
export function planQuestions(questions: ClarificationQuestionItem[]): QuestionPlan {
  const open = questions.filter((q) => q.status === 'OPEN' && q.severity === 'BLOCKER');
  const plan: QuestionPlan = { taxGroups: [], inline: [], detail: [] };
  const byTax = new Map<TaxCategory, ClarificationQuestionItem[]>();
  for (const q of open) {
    if (DETAIL_KEY.test(q.question_key || '') || q.category === 'FX') {
      plan.detail.push(q);
    } else if (q.category === 'VAT' || q.category === 'FUEL') {
      const list = byTax.get(q.category) ?? [];
      list.push(q);
      byTax.set(q.category, list);
    } else if (q.category === 'EFFECTIVE_DATE' || q.suggested_options.length > 0) {
      plan.inline.push(q);
    } else {
      plan.detail.push(q);
    }
  }
  byTax.forEach((list, category) => {
    if (list.length > 1) plan.taxGroups.push({ category, questions: list });
    else plan.inline.push(...list);
  });
  return plan;
}

/** Câu trả lời gõ tay được: cần AI diễn giải và người dùng bấm xác nhận */
export const acceptsFreeText = (q: ClarificationQuestionItem) => q.category !== 'EFFECTIVE_DATE';

type Finding = NonNullable<BatchSummaryResponse['validator_findings']>[number];

/** Chỗ phải xác nhận mà chưa ai xác nhận (gồm giá đổi so với bản đang dùng) */
export function pendingFindings(summary: BatchSummaryResponse | undefined): Finding[] {
  return (summary?.validator_findings ?? []).filter((f) => f.must_confirm && !f.reviewed && !f.answered);
}

/** Câu tóm tắt giá đổi, để ở tin nhắn đầu */
export function diffChips(diff: AssistantDiffCounts | null): Array<{ text: string; tone: 'ok' | 'warn' | 'info' }> {
  if (!diff) return [{ text: 'Đại lý lần đầu: chưa có bản cũ để so', tone: 'info' }];
  const chips: Array<{ text: string; tone: 'ok' | 'warn' | 'info' }> = [];
  const n = (v: number) => v.toLocaleString('vi-VN');
  if (diff.same) chips.push({ text: `${n(diff.same)} giá không đổi`, tone: 'ok' });
  if (diff.down) chips.push({ text: `${n(diff.down)} giá giảm`, tone: 'ok' });
  const normalUp = diff.up - diff.up_strong;
  if (normalUp) chips.push({ text: `${n(normalUp)} giá tăng`, tone: 'info' });
  if (diff.up_strong) chips.push({ text: `${n(diff.up_strong)} giá tăng từ ${diff.strong_threshold_percent}%`, tone: 'warn' });
  if (diff.added) chips.push({ text: `${n(diff.added)} dòng mới`, tone: 'info' });
  if (diff.removed) chips.push({ text: `${n(diff.removed)} dòng không còn`, tone: 'warn' });
  if (diff.currency_changed) chips.push({ text: `${n(diff.currency_changed)} giá đổi loại tiền`, tone: 'warn' });
  return chips;
}

const REVIEWERS_KEY = 'k33.reviewers';

/** Tên người duyệt đã dùng trên máy này, mới nhất trước (chưa có đăng nhập) */
export function loadReviewers(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string[] {
  try {
    const list = JSON.parse(storage?.getItem(REVIEWERS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function rememberReviewer(name: string, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
  const clean = name.trim();
  if (!clean || !storage) return;
  const next = [clean, ...loadReviewers(storage).filter((n) => n !== clean)].slice(0, 10);
  storage.setItem(REVIEWERS_KEY, JSON.stringify(next));
}
