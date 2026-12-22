/**
 * Lựa chọn của câu AI tự hỏi (AI_AUDIT) thành hành động thật trên bảng giá.
 * AI chỉ đề xuất việc làm (effect); code kiểm lại số, sheet có thật, rồi mới gắn hành động.
 * Không chắc thì không đổi số: lựa chọn đó chỉ được ghi nhận, hoặc khóa báo giá.
 */
import type { CrossSheetAuditQuestion } from '@infrastructure/ai-gateway/ai-gateway.service';
import type { SuggestedOption } from '../skill.types';

export const AI_AUDIT_PREFIX = 'AI_AUDIT:';
export const AI_HOLD_VALUE = 'AI_HOLD';
/** Lựa chọn luôn có: người duyệt xem lại file thấy đúng, giữ nguyên số đã đọc */
export const AI_KEEP_VALUE = 'AI_KEEP';
const DIM_DIVISORS = [4000, 5000, 5500, 6000];
const WEIGHT_STEPS = [0.5, 1];

type AuditQuestion = Pick<CrossSheetAuditQuestion, 'focus' | 'quick_options'>;
type AuditOption = CrossSheetAuditQuestion['quick_options'][number];

const validPercent = (p: number | null): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 100;

const ack = (opt: AuditOption): SuggestedOption => ({
  label: opt.label,
  value: opt.value,
  action: 'ACK_ALERT',
  payload: { status: 'ANSWERED', note: opt.note },
});

/** Kết quả AI cũ (chưa có effect): chỉ hiểu được câu VAT như trước, còn lại ghi nhận */
function legacyOption(aq: AuditQuestion, opt: AuditOption, sheet: string | null): SuggestedOption {
  const text = `${opt.label} ${opt.note}`.toLowerCase();
  if (aq.focus === 'VAT_EXCEPTION' && sheet) {
    if (/chưa.*vat|sửa.*chưa\s*vat|tính thêm vat/i.test(text) && !/giữ nguyên|bao gồm/i.test(opt.label.toLowerCase())) {
      const pct = text.match(/(\d+)\s*%/);
      return { label: opt.label, value: opt.value, action: 'SET_VAT', payload: { vat_status: 'EXCL', vat_rate_percent: pct ? parseInt(pct[1], 10) : 8 } };
    }
    if (/giữ nguyên.*gồm vat|đã bao gồm vat|included/i.test(text)) {
      return { label: opt.label, value: opt.value, action: 'SET_VAT', payload: { vat_status: 'INCLUDED', vat_rate_percent: 0 } };
    }
  }
  return ack(opt);
}

/**
 * sheet: tên sheet đúng như trong bảng giá (đã đối chiếu), null nếu câu không gắn một sheet có thật.
 * Đổi số chỉ làm được khi có sheet; khóa báo giá thì không gắn sheet nghĩa là khóa cả bảng.
 */
export function auditOption(aq: AuditQuestion, opt: AuditOption, sheet: string | null): SuggestedOption {
  const effect = opt.effect;
  if (!effect) return legacyOption(aq, opt, sheet);
  const base = { label: opt.label, value: opt.value };
  switch (effect.kind) {
    case 'HOLD_QUOTE':
      return { ...base, action: 'HOLD_QUOTE', payload: { hold_quote: true, note: opt.note } };
    case 'SET_DIM':
      if (!sheet || !DIM_DIVISORS.includes(effect.dim_divisor)) return ack(opt);
      return { ...base, action: 'SET_SHEET_DIM', payload: { dim_divisor: effect.dim_divisor, sheet_name: sheet, override: true } };
    case 'SET_WEIGHT_STEP':
      if (!sheet || !WEIGHT_STEPS.includes(effect.step)) return ack(opt);
      // Câu AI hỏi chung cách làm tròn của sheet: áp cho mọi dòng giá theo kg, không chỉ từ 20 kg
      return { ...base, action: 'SET_WEIGHT_STEP', payload: { step: effect.step, above_kg: 0 } };
    case 'SET_VAT':
    case 'SET_FUEL': {
      if (!sheet) return ack(opt);
      const percent = effect.status === 'INCLUDED' ? 0 : effect.percent;
      if (!validPercent(percent)) return ack(opt);
      const key = effect.kind === 'SET_VAT' ? 'vat' : 'fuel';
      return { ...base, action: effect.kind, payload: { [`${key}_status`]: effect.status, [`${key}_rate_percent`]: percent } };
    }
    default:
      return ack(opt);
  }
}

/** Mọi câu AI hỏi đều có đường lui "chưa chắc, khóa báo giá", để không phải chọn bừa một con số */
export function auditOptions(aq: AuditQuestion, sheet: string | null, sheetLabel: string | null): SuggestedOption[] {
  const options = aq.quick_options.map((opt) => auditOption(aq, opt, sheet));
  if (!options.some((o) => o.action === 'HOLD_QUOTE') && !options.some((o) => o.value === AI_HOLD_VALUE)) {
    options.push({
      label: `Chưa chắc — khóa báo giá ${sheetLabel ? `sheet "${sheetLabel}"` : 'cả bảng'} tới khi chốt`,
      value: AI_HOLD_VALUE,
      action: 'HOLD_QUOTE',
      payload: { hold_quote: true },
    });
  }
  if (!options.some((o) => o.action === 'ACK_ALERT')) {
    options.push({
      label: 'Đã kiểm tra — đúng như file, không đổi',
      value: AI_KEEP_VALUE,
      action: 'ACK_ALERT',
      payload: {},
    });
  }
  return options;
}

/** Số trong câu gõ tay khớp đúng một lựa chọn (vd "6000", "8%"): dùng khi không có AI để hiểu câu */
export function optionFromText(text: string, options: SuggestedOption[]): SuggestedOption | null {
  const norm = (s: string) => s.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
  const exact = options.filter((o) => norm(o.label) === norm(text));
  if (exact.length === 1) return exact[0];
  const numbers = new Set((text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '.'))));
  if (numbers.size !== 1) return null;
  const [n] = [...numbers];
  const valueOf = (o: SuggestedOption) => {
    const p = o.payload;
    return [p.dim_divisor, p.step, p.vat_rate_percent, p.fuel_rate_percent].find((v) => typeof v === 'number' && v > 0);
  };
  const hits = options.filter((o) => valueOf(o) === n);
  return hits.length === 1 ? hits[0] : null;
}

/** Câu trả lời đã chọn khóa báo giá */
export const holdsQuote = (answerPayloadJson: string | null): boolean => {
  if (!answerPayloadJson) return false;
  try {
    return (JSON.parse(answerPayloadJson) as { hold_quote?: unknown }).hold_quote === true;
  } catch {
    return false;
  }
};
