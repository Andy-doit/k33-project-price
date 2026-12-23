/**
 * Hỏi theo từng sheet, giống cách người báo giá vẫn hỏi đại lý: việc chung của file trước,
 * rồi mỗi sheet một vòng vài câu, có "Giống sheet X" và "Chưa rõ – hỏi đại lý".
 * Chỉ sắp xếp câu hỏi có sẵn; không tự trả lời gì.
 */
import type { ClarificationQuestionItem, RuleAnswer, SheetRulesView } from '@/types/pricing';

type Q = ClarificationQuestionItem;

export type StepKind = 'tax' | 'rule' | 'card';
export type SheetStatus = 'OPEN' | 'WAITING_SUPPLIER' | 'DONE';

export interface SheetStep {
  sheet: string;
  status: SheetStatus;
  isNew: boolean;
  locked: boolean;
  /** Câu còn mở của sheet (bắt buộc + quy tắc tính giá) */
  open: Q[];
  /** Câu đã trả lời: để hiện lại và để chép sang sheet giống */
  answered: Q[];
  /** Nên xem, không chặn duyệt */
  optional: Q[];
}

export interface Interview {
  /** Việc chung của cả file: ngày hiệu lực, tỷ giá... */
  general: Q[];
  /** Nhóm mã ZIP vùng xa: đối chiếu theo bảng */
  remote: Q[];
  sheets: SheetStep[];
  /** Nên xem, không chặn duyệt, nhưng không thuộc sheet nào đang hỏi (câu cả file, sheet chỉ có phụ phí): không được rơi mất */
  optional: Q[];
  doneSheets: number;
  /** Tổng câu còn phải trả lời; mọi màn dùng chung con số này */
  openCount: number;
}

const RULE = /^RULE_/;
const REMOTE = /^REMOTE_ZIP_GROUP:/;
const TAX = /^SHEET_(FUEL|VAT):/;
export const FUEL_HOLD = 'FUEL_HOLD';
export const VAT_HOLD = 'VAT_HOLD';
const HOLDS = [FUEL_HOLD, VAT_HOLD];
/** Giá trị "Chưa rõ – hỏi đại lý, giữ khóa" của câu thuế này */
export const holdValue = (q: Q) => (q.question_key.startsWith('SHEET_FUEL:') ? FUEL_HOLD : VAT_HOLD);
const ASK_SUPPLIER = 'ASK_SUPPLIER';
/** Ô có câu VAT/PPXD gốc mà máy chủ ghi trong ngữ cảnh câu hỏi ("Câu VAT trong file: Ô B58 · Sheet X.") */
export const taxSourceRef = (context?: string | null) => context?.match(/Câu (?:VAT|PPXD) trong file: ([^.]+)\./)?.[1]?.trim() ?? null;

export const kindOf = (q: Pick<Q, 'question_key'>): StepKind =>
  TAX.test(q.question_key) ? 'tax' : RULE.test(q.question_key) ? 'rule' : 'card';
const prefixOf = (q: Pick<Q, 'question_key'>) => q.question_key.split(':')[0];
const isOpen = (q: Q) => q.status === 'OPEN';
/** Câu thuộc cuộc phỏng vấn: bắt buộc, hoặc quy tắc tính giá của đại lý */
const inInterview = (q: Q) => q.severity === 'BLOCKER' || RULE.test(q.question_key);

export function buildInterview(questions: Q[], rules?: SheetRulesView | null): Interview {
  const general: Q[] = [];
  const remote: Q[] = [];
  const optional: Q[] = [];
  const bySheet = new Map<string, SheetStep>();
  const step = (sheet: string) => {
    let s = bySheet.get(sheet);
    if (!s) {
      s = { sheet, status: 'DONE', isNew: false, locked: false, open: [], answered: [], optional: [] };
      bySheet.set(sheet, s);
    }
    return s;
  };
  // Thứ tự sheet theo file (danh sách quy tắc theo thứ tự sheet), sheet khác theo thứ tự câu hỏi
  for (const r of rules?.sheets ?? []) step(r.sheet);

  for (const q of questions) {
    if (REMOTE.test(q.question_key)) {
      if (isOpen(q) && q.severity === 'BLOCKER') remote.push(q);
      continue;
    }
    if (!q.target_sheet) {
      if (isOpen(q)) (q.severity === 'BLOCKER' ? general : optional).push(q);
      continue;
    }
    if (inInterview(q)) {
      const s = step(q.target_sheet);
      (isOpen(q) ? s.open : s.answered).push(q);
    } else if (isOpen(q) && q.category !== 'PRICING_RULE') {
      step(q.target_sheet).optional.push(q);
    }
  }

  const sheets = Array.from(bySheet.values()).filter((s) => s.open.length + s.answered.length > 0);
  for (const s of Array.from(bySheet.values())) if (!sheets.includes(s)) optional.push(...s.optional);
  // Câu AI hỏi lên trước: có lựa chọn giữ khóa báo giá
  optional.sort((a, b) => Number(b.question_key.startsWith('AI_AUDIT:')) - Number(a.question_key.startsWith('AI_AUDIT:')));
  for (const s of sheets) {
    const info = rules?.sheets.find((r) => r.sheet === s.sheet);
    s.isNew = info?.is_new ?? false;
    s.locked = info?.locked ?? false;
    const waiting = info?.status === 'WAITING_SUPPLIER' || s.answered.some((q) => HOLDS.includes(String(q.answer_payload?.option_value ?? '')));
    s.status = s.open.length > 0 ? 'OPEN' : waiting ? 'WAITING_SUPPLIER' : 'DONE';
    // Câu chọn nhanh (thuế, quy tắc) lên trước, câu cần xem ô gốc ở sau
    const order: Record<StepKind, number> = { tax: 0, rule: 1, card: 2 };
    s.open.sort((a, b) => order[kindOf(a)] - order[kindOf(b)]);
  }
  return {
    general,
    remote,
    sheets,
    optional,
    doneSheets: sheets.filter((s) => s.status !== 'OPEN').length,
    openCount: general.length + remote.length + sheets.reduce((n, s) => n + s.open.length, 0),
  };
}

/** Lựa chọn đang soạn cho một câu chọn nhanh (chưa ghi) */
export interface Choice {
  /** Câu quy tắc: giá trị lựa chọn */
  value?: string;
  /** Câu VAT/PPXD */
  mode?: '' | 'INCLUDED' | 'EXCL' | 'HOLD';
  rate?: string;
}

const taxKey = (q: Q) => (q.question_key.startsWith('SHEET_FUEL:') ? 'fuel' : 'vat');

/** Chọn sẵn: câu đã trả lời giữ câu cũ; câu quy tắc lấy gợi ý của đại lý; thuế lấy "giống lần trước" hoặc điều file ghi */
export function defaultChoice(q: Q): Choice {
  if (kindOf(q) === 'rule') {
    const chosen = q.answer_payload?.option_value;
    return { value: typeof chosen === 'string' ? chosen : q.suggested_options.find((o) => o.suggested)?.value ?? '' };
  }
  if (q.status !== 'OPEN' && q.answer_payload) return choiceFromPayload(q, q.answer_payload);
  const previous = q.suggested_options.find((o) => o.label.includes('giống lần trước'))?.payload as Record<string, unknown> | undefined;
  if (previous) return choiceFromPayload(q, previous);
  return { mode: q.question_vi.includes('ghi giá chưa gồm') ? 'EXCL' : '', rate: '' };
}

function choiceFromPayload(q: Q, payload: Record<string, unknown>): Choice {
  if (HOLDS.includes(String(payload.option_value ?? ''))) return { mode: 'HOLD', rate: '' };
  const key = taxKey(q);
  const status = payload[`${key}_status`];
  if (status !== 'INCLUDED' && status !== 'EXCL') return { mode: '', rate: '' };
  return { mode: status, rate: status === 'EXCL' ? String(payload[`${key}_rate_percent`] ?? '') : '' };
}

export function isComplete(q: Q, c: Choice): boolean {
  if (kindOf(q) === 'rule') return Boolean(c.value);
  if (c.mode === 'INCLUDED' || c.mode === 'HOLD') return true;
  const rate = Number((c.rate ?? '').replace(',', '.'));
  return c.mode === 'EXCL' && (c.rate ?? '').trim() !== '' && rate >= 0 && rate <= 100;
}

export function toAnswer(q: Q, c: Choice): RuleAnswer {
  if (kindOf(q) === 'rule') return { question_id: q.id, selected_option_value: c.value };
  if (c.mode === 'HOLD') return { question_id: q.id, selected_option_value: holdValue(q) };
  const key = taxKey(q);
  const rate = c.mode === 'EXCL' ? Number((c.rate ?? '').replace(',', '.')) : 0;
  return { question_id: q.id, payload: { [`${key}_status`]: c.mode, [`${key}_rate_percent`]: rate } };
}

/** Lấy câu trả lời của sheet đã xong để điền sẵn cho sheet này ("Giống sheet X"); chỉ điền, chưa ghi */
export function copyFrom(target: SheetStep, source: SheetStep): Record<string, Choice> {
  const out: Record<string, Choice> = {};
  for (const q of target.open) {
    if (kindOf(q) === 'card') continue;
    const from = source.answered.find((a) => prefixOf(a) === prefixOf(q));
    if (!from?.answer_payload) continue;
    if (kindOf(q) === 'rule') {
      const value = from.answer_payload.option_value;
      if (typeof value === 'string' && q.suggested_options.some((o) => o.value === value)) out[q.id] = { value };
    } else {
      const choice = choiceFromPayload(q, from.answer_payload);
      if (choice.mode && !(choice.mode === 'HOLD' && !q.suggested_options.some((o) => o.value === holdValue(q)))) out[q.id] = choice;
    }
  }
  return out;
}

/** Sheet đã xong giống nhất để chép: cùng chữ đầu (AIR/SEA/UPS), chép được nhiều câu nhất */
export function similarSheet(target: SheetStep, sheets: SheetStep[]): SheetStep | null {
  const head = target.sheet.split(/\s+/)[0].toUpperCase();
  let best: { step: SheetStep; score: number } | null = null;
  for (const s of sheets) {
    if (s === target || s.status === 'OPEN') continue;
    const copied = Object.keys(copyFrom(target, s)).length;
    if (copied === 0) continue;
    const score = copied * 10 + (s.sheet.split(/\s+/)[0].toUpperCase() === head ? 5 : 0);
    if (!best || score > best.score) best = { step: s, score };
  }
  return best?.step ?? null;
}

export const isAskSupplier = (value?: string) => value === ASK_SUPPLIER;

/** Câu đã chọn "Chưa rõ – hỏi đại lý": gom lại để gửi đại lý một lần */
export interface SupplierQuestion {
  id: string;
  sheet: string | null;
  text: string;
  /** Sửa được sau khi duyệt (câu quy tắc, câu AI hỏi); câu PPXD/VAT/tỷ giá thì phải tạo bản chỉnh sửa */
  lateEditable: boolean;
  /** Câu PPXD/VAT chờ đại lý: còn câu này thì chưa duyệt được bảng */
  tax?: boolean;
}

const waitsForSupplier = (q: Q) => {
  if (q.status !== 'ANSWERED') return false;
  const value = String(q.answer_payload?.option_value ?? '');
  return value === ASK_SUPPLIER || HOLDS.includes(value) || value.startsWith('FX_WAIT');
};

/** Bỏ tiền tố 'Sheet "X": ' và các chữ kỹ thuật trong ngoặc, giữ câu hỏi dễ đọc cho đại lý */
const plain = (text: string) =>
  text
    .replace(/^Sheet\s+"[^"]*"\s*:?\s*/i, '')
    .replace(/\s*\((?:INCLUDED|EXCL|UNKNOWN)\)/g, '')
    .trim();

export function supplierQuestions(questions: Q[]): SupplierQuestion[] {
  return questions.filter(waitsForSupplier).map((q) => {
    const value = String(q.answer_payload?.option_value ?? '');
    let text = plain(q.question_vi);
    if (value === FUEL_HOLD) text = 'Giá đã gồm phụ phí xăng dầu (PPXD) chưa? Nếu chưa thì thu thêm bao nhiêu %?';
    else if (value === VAT_HOLD) text = 'Giá đã gồm VAT chưa? Nếu chưa thì cộng bao nhiêu %?';
    else if (value === ASK_SUPPLIER) {
      const choices = q.suggested_options.filter((o) => o.value !== ASK_SUPPLIER).map((o) => plain(o.label).replace(/\s*\(theo [^)]*\)$/, ''));
      if (choices.length > 0) text = `${text} (${choices.join(' / ')})`;
    }
    const lateEditable = kindOf(q) === 'rule' || q.question_key.startsWith('AI_AUDIT:');
    return { id: q.id, sheet: q.target_sheet, text, lateEditable, tax: value === FUEL_HOLD || value === VAT_HOLD };
  });
}

/** Đoạn chữ dán thẳng vào Zalo/email cho đại lý */
export function supplierMessage(partnerName: string, filename: string, list: SupplierQuestion[]): string {
  const lines = list.map((x, i) => `${i + 1}. ${x.sheet ? `Sheet ${x.sheet}: ` : ''}${x.text}`);
  return [`Chào ${partnerName}, bên em cần xác nhận thêm về bảng giá "${filename}":`, ...lines, 'Cảm ơn anh/chị.'].join('\n');
}
