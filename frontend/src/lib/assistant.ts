import { formatPercent } from './money';
import type { AiSheetCoverage, AssistantReading, ApprovalBlocker, AssistantDiffCounts, BatchSummaryResponse, ClarificationQuestionItem } from '@/types/pricing';

/**
 * Trợ lý bảng giá: các hàm sắp xếp, đếm và diễn đạt việc còn lại (câu hỏi theo sheet ở lib/interview).
 * Không quyết định gì về dữ liệu: chỉ sắp xếp những gì máy chủ đã trả về.
 */

/** Chỉ cần nhìn file gốc rồi xác nhận: không gõ tay, không lưu thành kinh nghiệm */
export const isCheckOnly = (q: Pick<ClarificationQuestionItem, 'question_key'>) =>
  /^(UNREAD_CELLS|UNREAD_TEXT|READBACK_MISMATCH):/.test(q.question_key || '');

/** Các địa chỉ ô nêu trong câu hỏi ("O5=169000, …") để mở lưới file gốc */
export function cellsOf(q: Pick<ClarificationQuestionItem, 'context_vi' | 'target_cell_or_ref'>): string[] {
  const found: string[] = [];
  const pattern = /(?:^|[\s,])([A-Z]{1,3}\d{1,6})=/g;
  let hit: RegExpExecArray | null;
  while ((hit = pattern.exec(q.context_vi || '')) !== null) found.push(hit[1]);
  if (q.target_cell_or_ref && /^[A-Z]{1,3}\d{1,6}$/.test(q.target_cell_or_ref)) found.unshift(q.target_cell_or_ref);
  return found.filter((a, i) => found.indexOf(a) === i).slice(0, 12);
}

/** Câu trả lời gõ tay được: cần AI diễn giải và người dùng bấm xác nhận */
export const acceptsFreeText = (q: ClarificationQuestionItem) => q.category !== 'EFFECTIVE_DATE' && !isCheckOnly(q);

/** Ngày máy chủ ghi dạng 2026-12-18 (nhãn lựa chọn, câu trả lời đã lưu): đọc theo kiểu Việt Nam */
export function readableDates(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => `${d}/${m}/${y}`);
}

/** Câu trả lời đã lưu để đọc lại: ngày theo kiểu Việt Nam; câu chỉ xác nhận, không có chữ thì ghi "đã xác nhận" */
export const answerText = (q: Pick<ClarificationQuestionItem, 'answer_raw'>) => readableDates(q.answer_raw || 'đã xác nhận');

/** Câu đã trả lời (người hoặc tự điền theo lần trước), mới nhất trước, để xem lại và sửa trước khi duyệt; quy tắc tính giá xem ở thẻ riêng theo sheet */
export function answeredQuestions(questions: ClarificationQuestionItem[]): ClarificationQuestionItem[] {
  return questions
    .filter((q) => q.category !== 'PRICING_RULE')
    .filter((q) => q.status === 'ANSWERED' || q.status === 'AUTO_RESOLVED_BY_SKILL')
    .sort((a, b) => (b.answered_at || '').localeCompare(a.answered_at || ''));
}

type Surcharge = { rule_category?: string; rule_status: string };

/** Đếm phụ phí theo trạng thái, giống bước "Đưa vào dùng" của màn chi tiết (bỏ bảng mã vùng xa) */
export function surchargeCounts(rules: Surcharge[] | undefined) {
  const list = (rules ?? []).filter((r) => !['ZIP_ZONE_MAP', 'REMOTE_ZIPCODE'].includes(r.rule_category || ''));
  const count = (status: string[]) => list.filter((r) => status.includes(r.rule_status)).length;
  return { approved: count(['APPROVED', 'ACTIVE']), held: count(['HOLD']), needReview: count(['NEED_REVIEW']) };
}

type Finding = NonNullable<BatchSummaryResponse['validator_findings']>[number];

/** Chỗ phải xác nhận mà chưa ai xác nhận (gồm giá đổi so với bản đang dùng) */
export function pendingFindings(summary: BatchSummaryResponse | undefined): Finding[] {
  return (summary?.validator_findings ?? []).filter((f) => f.must_confirm && !f.reviewed && !f.answered);
}

/** Câu tóm tắt giá đổi, để ở tin nhắn đầu */
export function diffChips(diff: AssistantDiffCounts | null): Array<{ text: string; tone: 'ok' | 'warn' | 'info' }> {
  // Máy chủ chỉ so với bản cũ cùng dịch vụ; đại lý gửi nhiều dịch vụ thì file dịch vụ mới cũng chưa có bản để so
  if (!diff) return [{ text: 'Chưa có bản cũ cùng dịch vụ để so', tone: 'info' }];
  const chips: Array<{ text: string; tone: 'ok' | 'warn' | 'info' }> = [];
  const n = (v: number) => v.toLocaleString('vi-VN');
  if (diff.same) chips.push({ text: `${n(diff.same)} giá không đổi`, tone: 'ok' });
  if (diff.down) chips.push({ text: `${n(diff.down)} giá giảm`, tone: 'ok' });
  const normalUp = diff.up - diff.up_strong;
  if (normalUp) chips.push({ text: `${n(normalUp)} giá tăng`, tone: 'info' });
  if (diff.up_strong) chips.push({ text: `${n(diff.up_strong)} giá tăng từ ${formatPercent(diff.strong_threshold_percent)}`, tone: 'warn' });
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

/**
 * Tên ghi vào nhật ký sửa giá, duyệt phụ phí... khi màn đó không hỏi tên: người gõ tên gần nhất trên máy này.
 * Chưa ai gõ thì ghi đúng là chưa có tên, không bịa một chức danh.
 */
export function actorName(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string {
  return loadReviewers(storage)[0] ?? 'Chưa ghi tên';
}

export function rememberReviewer(name: string, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
  const clean = name.trim();
  if (!clean || !storage) return;
  const next = [clean, ...loadReviewers(storage).filter((n) => n !== clean)].slice(0, 10);
  storage.setItem(REVIEWERS_KEY, JSON.stringify(next));
}

/* ---------------- Gom cảnh báo phải xác nhận thành nhóm ---------------- */

type ValidatorFinding = NonNullable<BatchSummaryResponse['validator_findings']>[number];

/** Giá thấp hơn mốc trước từ mức này (bằng ngưỡng "tăng mạnh") thì phải xem riêng từng ô, không xác nhận theo nhóm. */
export const BIG_DROP_PERCENT = 20;

export interface DropRow {
  finding: ValidatorFinding;
  cell: string;
  weight: number | null;
  rate: number | null;
  prevCell: string | null;
  prevWeight: number | null;
  prevRate: number | null;
  /** % thấp hơn mốc trước */
  dropPercent: number | null;
  /** Đại lý có thể ghi giá mỗi kg ở dòng này */
  perKg: boolean;
  /** Lệch lớn hoặc có thể là giá mỗi kg: phải xem riêng */
  lookAlone: boolean;
}

export interface FindingGroup {
  id: string;
  code: string;
  sheetName: string;
  findings: ValidatorFinding[];
  /** Chỉ có với "cân nặng hơn mà giá rẻ hơn" */
  drops: DropRow[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const viNumber = (t: string | undefined) => (t === undefined ? null : Number(t.replace(/\./g, '').replace(',', '.')));

/** Đọc số của một cảnh báo giá giảm: ưu tiên meta; bảng đọc từ bản cũ chưa có meta thì đọc từ câu mô tả. */
export function dropRow(f: ValidatorFinding): DropRow {
  const m = f.meta ?? {};
  const text = f.detailVi || '';
  const parsed = /Ô (\w+) \(([\d.,]+)kg = (\d[\d.]*(?:,\d+)?)\) thấp hơn mốc nhẹ hơn (\w+) \(([\d.,]+)kg = (\d[\d.]*(?:,\d+)?)/.exec(text);
  const weight = num(m.weight) ?? (parsed ? Number(parsed[2].replace(',', '.')) : null);
  const rate = num(m.rate) ?? (parsed ? viNumber(parsed[3]) : null);
  const prevWeight = num(m.prevWeight) ?? (parsed ? Number(parsed[5].replace(',', '.')) : null);
  const prevRate = num(m.floorRate) ?? (parsed ? viNumber(parsed[6]) : null);
  const prevCell = (typeof m.prevCell === 'string' ? m.prevCell : null) ?? parsed?.[4] ?? null;
  const dropPercent = rate !== null && prevRate ? Math.round(((prevRate - rate) / prevRate) * 1000) / 10 : null;
  const perKg = m.perKgHint === true || /giá MỖI KG/.test(text);
  return {
    finding: f,
    cell: f.cellAddress,
    weight,
    rate,
    prevCell,
    prevWeight,
    prevRate,
    dropPercent,
    perKg,
    // Không đọc được số thì cũng không cho xác nhận theo nhóm
    lookAlone: perKg || dropPercent === null || dropPercent >= BIG_DROP_PERCENT,
  };
}

/** Gom theo loại cảnh báo + sheet, giữ thứ tự xuất hiện; ô trong nhóm xếp theo mức cân. */
export function groupFindings(findings: ValidatorFinding[]): FindingGroup[] {
  const groups = new Map<string, FindingGroup>();
  for (const f of findings) {
    const id = `${f.code}|${f.sheetName}`;
    const g = groups.get(id) ?? { id, code: f.code, sheetName: f.sheetName, findings: [], drops: [] };
    g.findings.push(f);
    if (f.code === 'PRICE_DROP') g.drops.push(dropRow(f));
    groups.set(id, g);
  }
  const list = Array.from(groups.values());
  list.forEach((g) => g.drops.sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0)));
  return list;
}

const vnd = (v: number | null) => (v === null ? '?' : v.toLocaleString('vi-VN'));
/** Cân viết kiểu Việt (3,5) cho cùng kiểu với giá (1.214.000) */
export const kgText = (v: number | null) => (v === null ? '?' : v.toLocaleString('vi-VN'));

/** Câu hỏi gửi đại lý cho một nhóm giá giảm, để dán vào Zalo/email. */
export function supplierQuestion(group: FindingGroup, partnerName?: string | null): string {
  const lines = group.drops.map(
    (d) => `- Ô ${d.cell} (${kgText(d.weight)} kg) giá ${vnd(d.rate)}, thấp hơn ô ${d.prevCell ?? '?'} (${kgText(d.prevWeight)} kg) giá ${vnd(d.prevRate)}`,
  );
  return [
    `Nhờ ${partnerName ? `bên ${partnerName}` : 'anh/chị'} kiểm tra giúp sheet "${group.sheetName}": các mức cân nặng hơn lại có giá thấp hơn mức nhẹ hơn.`,
    ...lines,
    'Đây là giá đúng hay nhập nhầm? Nếu nhầm, nhờ gửi lại giá đúng. Cảm ơn!',
  ].join('\n');
}

/**
 * Việc chặn duyệt (máy chủ liệt kê) làm ở đâu và nói thế nào trên màn trợ lý.
 * Câu của máy chủ viết cho màn chi tiết, nên việc làm ngay trong hội thoại được nói lại theo đúng nút ở đây.
 * Mã mới chưa có trong bảng thì dùng nguyên câu của máy chủ và chỉ sang màn chi tiết.
 */
type BlockerCode = ApprovalBlocker['code'];

const IN_CHAT: Partial<Record<BlockerCode, (n: string) => string>> = {
  OPEN_QUESTIONS: (n) => `Còn ${n} câu hỏi chưa trả lời.`,
  UNCONFIRMED_FINDINGS: (n) => `Còn ${n} chỗ chưa xác nhận: bấm "Đúng như file" ở thẻ cần xác nhận, hoặc sửa giá ở màn chi tiết.`,
};

/** Thứ còn thiếu trên các dòng: chỉ PPXD, chỉ VAT, hay cả hai (máy chủ cũ không gửi số tách: nói chung cả hai) */
function taxSubject(blocker: ApprovalBlocker): string {
  const fuel = blocker.tax?.fuel_rows ?? 1;
  const vat = blocker.tax?.vat_rows ?? 1;
  return fuel > 0 && vat > 0 ? 'PPXD và VAT' : fuel > 0 ? 'PPXD' : 'VAT';
}

export function blockerInChat(blocker: ApprovalBlocker, taxOpen: boolean): boolean {
  // Câu PPXD/VAT "chờ đại lý" sửa ngay ở trợ lý nên lý do chặn cũng hiện ở đây
  if (blocker.code === 'TAX_ON_HOLD') return true;
  return blocker.code === 'UNVERIFIED_TAX' ? taxOpen : blocker.code in IN_CHAT;
}

export function blockerText(blocker: ApprovalBlocker, taxOpen: boolean): string {
  const n = blocker.count.toLocaleString('vi-VN');
  if (blocker.code === 'UNVERIFIED_TAX') {
    const subject = taxSubject(blocker);
    return taxOpen ? `Còn ${n} dòng chưa rõ ${subject}: trả lời câu ${subject} ở trên.` : `Còn ${n} dòng chưa rõ ${subject}: bổ sung ở màn chi tiết.`;
  }
  return IN_CHAT[blocker.code]?.(n) ?? blocker.message;
}

/**
 * Danh sách "trước khi duyệt còn" trên màn trợ lý, mỗi dòng là một việc người dùng làm.
 * Dòng thiếu PPXD/VAT sẽ hết khi trả lời câu PPXD/VAT, nên khi câu đó đang mở ở đây
 * thì ghép vào dòng câu hỏi thay vì đếm thành một việc nữa.
 */
export function approvalTodo(blockers: ApprovalBlocker[], taxOpen: boolean): Array<{ key: string; text: string }> {
  const questions = blockers.find((b) => b.code === 'OPEN_QUESTIONS');
  const tax = blockers.find((b) => b.code === 'UNVERIFIED_TAX');
  const merge = Boolean(questions && tax && taxOpen);
  return blockers
    .filter((b) => !(merge && b === tax))
    .map((b) => {
      if (merge && tax && b === questions) {
        const rows = tax.count.toLocaleString('vi-VN');
        return { key: b.code, text: `${blockerText(b, taxOpen).replace(/\.$/, '')} (trong đó câu ${taxSubject(tax)} áp cho ${rows} dòng giá).` };
      }
      return { key: b.code, text: blockerText(b, taxOpen) };
    });
}

/** Câu hỏi do AI nêu; nhóm AI_NOTE còn có câu hệ thống tự đặt nên không dựa vào nhóm */
export const isAiQuestion = (q: Pick<ClarificationQuestionItem, 'question_key'>) => /^AI_(AUDIT|ALERT|POLICY|CONFLICT):/.test(q.question_key);

/** Câu AI đọc chéo cả file tự đặt: lựa chọn được áp vào bảng, sửa được cả sau khi duyệt */
export const isAuditQuestion = (q: Pick<ClarificationQuestionItem, 'question_key'>) => q.question_key.startsWith('AI_AUDIT:');

/** Câu AI hỏi đã trả lời "khóa báo giá": nói rõ sheet nào đang không báo giá được và vì câu nào */
export function aiQuoteHolds(
  questions: Pick<ClarificationQuestionItem, 'question_key' | 'status' | 'answer_payload' | 'target_sheet' | 'question_vi'>[],
): string[] {
  return questions
    .filter((q) => isAuditQuestion(q) && q.status !== 'OPEN' && q.answer_payload?.hold_quote === true)
    .map((q) => `${q.target_sheet ? `Sheet "${q.target_sheet}"` : 'Cả bảng'} đang khóa báo giá vì câu: "${q.question_vi}". Khi đã chốt, trả lời lại câu đó để mở.`);
}

/** Câu AI nêu: tách câu bắt buộc (đã tính trong "còn N câu") và điểm chỉ nên xem, để không lẫn với số câu cần trả lời */
function aiQuestionText(total: number, required: number): string {
  if (total <= 0) return '';
  const optional = total - required;
  if (required === 0) return `gợi ý ${total} điểm nên xem (không bắt buộc)`;
  if (optional === 0) return `nêu ${required} câu bắt buộc (gắn nhãn "AI gợi ý")`;
  return `nêu ${required} câu bắt buộc và ${optional} điểm nên xem (gắn nhãn "AI gợi ý")`;
}

/** AI đọc đủ mọi dòng có chữ của sheet, không ô nào bị rút gọn */
export const readFully = (c: AiSheetCoverage) =>
  !c.failed && !c.compacted && c.cutCells === 0 && c.noteRowsTotal !== null && c.noteRowsSent === c.noteRowsTotal;

/** Nói thẳng AI được đọc bao nhiêu: đủ thì một dòng, chưa đủ thì nêu từng sheet */
export function coverageLines(list: AiSheetCoverage[] | null | undefined): string[] {
  if (list === undefined) return [];
  if (list === null) return ['Bản đọc này có từ trước khi hệ thống ghi AI đọc bao nhiêu dòng. Đọc lại file để biết.'];
  // Sheet AI không đọc được đã nêu riêng ở dòng "AI chưa đọc được"
  const read = list.filter((c) => !c.failed);
  if (read.length === 0) return [];
  const short = read.filter((c) => !readFully(c));
  if (short.length === 0) return [`AI đã đọc đủ mọi dòng có chữ (ghi chú, chính sách) ở ${read.length} sheet.`];
  const lines = short.slice(0, 5).map((c) => {
    if (c.compacted) return `Sheet ${c.sheet}: AI chỉ đọc được bản rút gọn (lần thử lại) — CHƯA ĐỦ, nên đọc lại file.`;
    if (c.noteRowsTotal === null) return `Sheet ${c.sheet}: sheet mã vùng lớn, AI đọc ${c.rowsSent}/${c.rowsTotal} dòng mẫu (code đọc đủ các mã).`;
    return `Sheet ${c.sheet}: AI đọc ${c.noteRowsSent}/${c.noteRowsTotal} dòng có chữ${c.cutCells > 0 ? `, ${c.cutCells} ô chữ quá dài bị rút gọn` : ''}.`;
  });
  if (short.length > 5) lines.push(`…và ${short.length - 5} sheet khác chưa đọc đủ (xem biên bản).`);
  return lines;
}

/** Một dòng nói file được đọc thế nào: hệ thống tự đọc giá; AI (nếu có) chỉ rà ghi chú và gợi ý, không tự vào giá */
export function readingText(r: AssistantReading | undefined): string[] {
  if (!r) return [];
  const lines: string[] = [];
  if (r.ingestion_mode === 'AI_VISION') {
    // Ảnh/PDF không có ô để hệ thống đọc: chính AI đọc ra giá, người duyệt phải đối chiếu số
    lines.push('Đọc bởi: AI (file ảnh/PDF). Giá do AI đọc từ ảnh: đối chiếu từng số với file gốc trước khi duyệt.');
  } else if (r.ai_used) {
    const extra = [
      r.ai_suggested_fees > 0 ? `gợi ý ${r.ai_suggested_fees} phụ phí (đang giữ, chưa tính vào giá)` : '',
      aiQuestionText(r.ai_questions, r.ai_required_questions ?? 0),
    ].filter(Boolean);
    lines.push(
      `Đọc bởi: hệ thống + AI. Giá do hệ thống đọc; AI rà thêm ghi chú ${r.ai_sheets} sheet` +
        (extra.length ? `, ${extra.join(' và ')}` : ', không thấy gì thêm') +
        '.',
    );
    if (r.ai_failed_sheets.length > 0) lines.push(`AI chưa đọc được ${r.ai_failed_sheets.length} sheet: ${r.ai_failed_sheets.join(', ')}.`);
    lines.push(...coverageLines(r.ai_coverage));
  } else if (r.ai_status === 'MISSING_KEY') {
    lines.push('Đọc bởi: hệ thống (lúc đọc AI đang tắt hoặc chưa có Key nên AI chưa rà ghi chú).');
  } else if (r.ai_status === 'CSV_RULE_ONLY') {
    lines.push('Đọc bởi: hệ thống. File CSV chỉ có bảng số, không có ghi chú để AI rà.');
  } else if (r.ai_status === 'LEGACY' || r.ai_status === 'UNKNOWN') {
    lines.push('Đọc bởi: hệ thống.');
  } else {
    lines.push(`Đọc bởi: hệ thống. AI chưa rà được file này (${r.ai_status}).`);
  }
  if (r.skill_code) lines.push(`Đã dùng ghi nhớ của đại lý (${r.skill_code}).`);
  return lines;
}

/** Người/nguồn trả lời câu hỏi, viết cho người dùng đọc (mã nội bộ không hiện ra màn hình). */
// Hệ thống tự ghi cả câu đọc từ file lẫn câu không từ file (tỷ giá chung đã nhập, việc đã làm ở màn chi tiết):
// không nói "đọc từ file"; nguồn nằm trong chính câu trả lời ("Theo file: …", "Đã có tỷ giá chung")
export const answeredByText = (by: string | null | undefined) => (by === 'SYSTEM_EXTRACTOR' ? 'hệ thống tự ghi' : by || '');
