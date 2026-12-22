/**
 * Quy tắc tính giá mỗi đại lý tự đặt (làm tròn trên 20 kg, cân tính tối thiểu, vượt kg/bill,
 * ZIP có nhiều mức phí vùng xa). File thường không ghi, nên hỏi theo từng sheet thay vì đoán.
 * Câu trả lời được ghi thẳng vào dòng giá / quy tắc mà máy tính giá đã đọc sẵn.
 */
import * as fs from 'fs';
import { ANSWER_REASON } from '@domain/edit-reason';
import * as path from 'path';
import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import { randomUUID as uuidv4 } from 'crypto';
import { perBillLimitKg, SPLIT_BILLS } from '@domain/file-limits';
import { MAX_PROVISIONAL } from '@domain/remote-zip-duplicate';
import { SuggestedOption } from '../skill.types';

export const RULE_KEY = {
  weightStep: 'RULE_WEIGHT_STEP:',
  minBillable: 'RULE_MIN_BILLABLE:',
  billLimit: 'RULE_BILL_LIMIT:',
  remoteDup: 'RULE_REMOTE_DUP:',
} as const;
export const RULE_CATEGORY = 'PRICING_RULE';
export const ASK_SUPPLIER = 'ASK_SUPPLIER';

/** Từ mức này trở lên mới hỏi cách làm tròn: dưới 20 kg file đã ghi từng mốc 0,5 kg. */
const ABOVE_KG = 20;

type PresetKind = 'weight_step' | 'min_billable' | 'bill_limit' | 'remote_dup';
interface PartnerPreset {
  match: string[];
  source: string;
  sheets: Record<string, Partial<Record<PresetKind, string>>>;
}

export interface RuleQuestion {
  questionKey: string;
  category: string;
  severity: 'RECOMMENDED';
  targetSheet: string;
  targetCellOrRef: string | null;
  relatedRuleId: string | null;
  questionVi: string;
  contextVi: string;
  suggestedOptions: SuggestedOption[];
  isResolvedNow: false;
}

/** Dùng lại một bộ định dạng: toLocaleString tạo bộ mới mỗi lần, chậm khi chạy qua hàng chục nghìn dòng vùng xa */
const VI_NUMBER = new Intl.NumberFormat('vi-VN');
export const viNumber = (n: number) => VI_NUMBER.format(n);
const kg = (n: number) => `${viNumber(n)} kg`;
const sameSheet = (a: string, b: string) => a.normalize('NFC').trim().toUpperCase() === b.normalize('NFC').trim().toUpperCase();

/**
 * Câu trả lời có sẵn theo đại lý, đọc từ file trong thư mục data (không đưa lên git):
 * { "partners": [{ "match": ["<mã đại lý>"], "source": "theo xác nhận của …", "sheets": { "AIR US": { "weight_step": "STEP_1" } } }] }
 */
export function loadPartnerPreset(partnerId: string, partnerName: string): PartnerPreset | null {
  const file = process.env.K33_RULE_PRESETS_FILE;
  if (!file || !fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as { partners?: PartnerPreset[] };
    const names = [partnerId, partnerName].map((n) => (n || '').toUpperCase());
    return parsed.partners?.find((p) => p.match?.some((m) => names.some((n) => n === m.toUpperCase()))) ?? null;
  } catch {
    return null;
  }
}

function presetFor(preset: PartnerPreset | null, sheet: string, kind: PresetKind): string | undefined {
  if (!preset) return undefined;
  const entry = Object.entries(preset.sheets ?? {}).find(([name]) => sameSheet(name, sheet));
  return entry?.[1]?.[kind];
}

/** Đưa lựa chọn có sẵn của đại lý lên đầu, ghi rõ nguồn. Người duyệt vẫn phải bấm xác nhận. */
function withPreset(options: SuggestedOption[], value: string | undefined, source: string | undefined): SuggestedOption[] {
  const chosen = value ? options.find((o) => o.value === value) : undefined;
  if (!chosen || !source) return options;
  return [{ ...chosen, label: `${chosen.label} (${source})`, suggested: true }, ...options.filter((o) => o !== chosen)];
}

const askOption = (action: SuggestedOption['action'], payload: Record<string, unknown>): SuggestedOption => ({
  label: 'Chưa rõ – hỏi đại lý, giữ cách tính hiện tại',
  value: ASK_SUPPLIER,
  action,
  payload: { ...payload, ask_supplier: true },
});

export interface RuleItem {
  sourceSheetName: string;
  weightFrom: number;
  rateUnit: string | null;
  minBillableWeight: number | null;
}

export interface RuleSource {
  id: string;
  ruleCategory: string;
  sourceSheetName: string | null;
  notes: string | null;
  zipcodePattern: string | null;
  surchargeAmount: number;
  surchargeUnit: string;
  currency: string | null;
  supersededById?: string | null;
}

/** Dữ liệu đã đọc sẵn ở bước đồng bộ câu hỏi; bảng vùng xa rất lớn nên không đọc lại. */
export function pricingRuleQuestions(
  items: RuleItem[],
  allRules: RuleSource[],
  preset: PartnerPreset | null,
  newSheets: Set<string> = new Set(),
): RuleQuestion[] {
  const rules = allRules.filter((r) => !r.supersededById && (r.ruleCategory === 'LIMIT' || r.ruleCategory === 'REMOTE_ZIPCODE'));
  const source = preset?.source;
  const questions: RuleQuestion[] = [];
  const base = (sheet: string) => ({ category: RULE_CATEGORY, severity: 'RECOMMENDED' as const, targetSheet: sheet, isResolvedNow: false as const });

  const sheets = new Map<string, typeof items>();
  for (const item of items) sheets.set(item.sourceSheetName, [...(sheets.get(item.sourceSheetName) ?? []), item]);

  for (const [sheet, rows] of sheets) {
    const heavyBands = rows.filter((r) => r.rateUnit === 'PER_KG' && r.weightFrom >= ABOVE_KG);
    if (heavyBands.length > 0) {
      // Nói theo mốc thật của file: bảng có thể còn giá theo mốc tới 20,5 kg rồi mới tính theo kg từ 21 kg
      const fromKg = Math.min(...heavyBands.map((r) => r.weightFrom));
      const sample = fromKg + 0.01;
      const payload = { above_kg: ABOVE_KG };
      questions.push({
        ...base(sheet),
        questionKey: `${RULE_KEY.weightStep}${sheet}`,
        targetCellOrRef: `${heavyBands.length} dòng giá theo kg`,
        relatedRuleId: null,
        questionVi: `Sheet "${sheet}": hàng từ ${kg(fromKg)} trở lên (giá theo kg) làm tròn thế nào?`,
        contextVi: `File không ghi cách làm tròn. Ví dụ ${kg(sample)}: làm tròn 0,5 kg là ${kg(Math.ceil(sample * 2) / 2)}, lên 1 kg là ${kg(Math.ceil(sample))}. Dưới ${kg(fromKg)} vẫn theo từng mốc trong file.`,
        suggestedOptions: withPreset(
          [
            { label: `Từ ${kg(fromKg)} làm tròn lên 1 kg`, value: 'STEP_1', action: 'SET_WEIGHT_STEP', payload: { ...payload, step: 1 } },
            { label: 'Làm tròn 0,5 kg', value: 'STEP_HALF', action: 'SET_WEIGHT_STEP', payload: { ...payload, step: 0.5 } },
            askOption('SET_WEIGHT_STEP', { ...payload, step: 0.5 }),
          ],
          presetFor(preset, sheet, 'weight_step'),
          source,
        ),
      });
    }

    const kgRows = rows.filter((r) => r.rateUnit !== 'PER_CBM');
    const lowest = kgRows.length ? Math.min(...kgRows.map((r) => r.weightFrom)) : 0;
    // File đã ghi cân tối thiểu (vd "MIN 21KG") thì không hỏi
    if (lowest > 1 && !kgRows.some((r) => r.minBillableWeight)) {
      questions.push({
        ...base(sheet),
        questionKey: `${RULE_KEY.minBillable}${sheet}`,
        targetCellOrRef: `bắt đầu từ ${kg(lowest)}`,
        relatedRuleId: null,
        questionVi: `Sheet "${sheet}" chỉ có giá từ ${kg(lowest)}. Hàng nhẹ hơn tính thế nào?`,
        contextVi: `Hiện hàng dưới ${kg(lowest)} không ra giá ở sheet này.`,
        suggestedOptions: withPreset(
          [
            { label: `Vẫn nhận, tính tối thiểu ${kg(lowest)}`, value: 'MIN_TABLE', action: 'SET_MIN_BILLABLE', payload: { min_kg: lowest } },
            { label: `Không nhận hàng dưới ${kg(lowest)}`, value: 'MIN_NONE', action: 'SET_MIN_BILLABLE', payload: { min_kg: null } },
            askOption('SET_MIN_BILLABLE', { min_kg: null }),
          ],
          presetFor(preset, sheet, 'min_billable'),
          source,
        ),
      });
    }
  }

  // Giới hạn kg/bill ghi trong file
  const billLimits = new Map<string, { max: number; ruleId: string; note: string }>();
  for (const rule of rules) {
    if (rule.ruleCategory !== 'LIMIT' || !rule.sourceSheetName) continue;
    const max = perBillLimitKg(rule.notes);
    if (max !== null && !billLimits.has(rule.sourceSheetName)) billLimits.set(rule.sourceSheetName, { max, ruleId: rule.id, note: rule.notes || '' });
  }
  for (const [sheet, limit] of billLimits) {
    questions.push({
      ...base(sheet),
      questionKey: `${RULE_KEY.billLimit}${sheet}`,
      targetCellOrRef: `${kg(limit.max)}/bill`,
      relatedRuleId: limit.ruleId,
      questionVi: `Sheet "${sheet}" ghi tối đa ${kg(limit.max)}/bill. Lô nặng hơn thì tính thế nào?`,
      contextVi: `File ghi: "${limit.note}". Hiện lô vượt mức này bị khóa báo giá.`,
      suggestedOptions: withPreset(
        [
          { label: 'Tính theo tổng lô, chia thành nhiều bill', value: 'BILL_SPLIT', action: 'SET_BILL_LIMIT', payload: { mode: SPLIT_BILLS } },
          { label: 'Khóa báo giá khi vượt mức', value: 'BILL_BLOCK', action: 'SET_BILL_LIMIT', payload: { mode: 'UNRESOLVED' } },
          askOption('SET_BILL_LIMIT', { mode: 'UNRESOLVED' }),
        ],
        presetFor(preset, sheet, 'bill_limit'),
        source,
      ),
    });
  }

  // Một ZIP nằm ở nhiều nhóm vùng xa với mức phí khác nhau
  const feesByZip = new Map<string, Map<string, Set<string>>>();
  for (const rule of rules) {
    if (rule.ruleCategory !== 'REMOTE_ZIPCODE' || !rule.zipcodePattern || !(rule.surchargeAmount > 0)) continue;
    const sheet = rule.sourceSheetName || 'DEFAULT';
    const zips = feesByZip.get(sheet) ?? new Map<string, Set<string>>();
    const fee = `${viNumber(rule.surchargeAmount)} ${rule.currency || 'VND'}${rule.surchargeUnit === 'PER_KG' ? '/kg' : ''}`;
    const zip = rule.zipcodePattern.trim().toUpperCase();
    zips.set(zip, (zips.get(zip) ?? new Set()).add(fee));
    feesByZip.set(sheet, zips);
  }
  for (const [sheet, zips] of feesByZip) {
    const duplicated = [...zips].filter(([, fees]) => fees.size > 1);
    if (duplicated.length === 0) continue;
    const [zip, fees] = duplicated[0];
    questions.push({
      ...base(sheet),
      questionKey: `${RULE_KEY.remoteDup}${sheet}`,
      targetCellOrRef: `${duplicated.length} mã ZIP`,
      relatedRuleId: null,
      questionVi: `Sheet "${sheet}": ${duplicated.length} mã ZIP có hai mức phí vùng xa khác nhau. Báo giá thế nào?`,
      contextVi: `Ví dụ ZIP ${zip}: ${[...fees].join(' và ')}. Hiện báo giá tới các ZIP này bị khóa.`,
      suggestedOptions: withPreset(
        [
          {
            label: 'Tính mức cao hơn, ghi "giá tạm" (chưa gửi khách được)',
            value: 'ZIP_MAX',
            action: 'SET_REMOTE_DUPLICATE',
            payload: { mode: MAX_PROVISIONAL, zips: duplicated.map(([z]) => z) },
          },
          askOption('SET_REMOTE_DUPLICATE', { mode: 'UNRESOLVED', zips: duplicated.map(([z]) => z) }),
        ],
        presetFor(preset, sheet, 'remote_dup'),
        source,
      ),
    });
  }
  // Sheet chưa từng có ở file trước: chưa chốt thì báo giá sheet đó bị khóa (sheet-novelty.ts), phải nói trước
  return questions.map((q) =>
    newSheets.has(q.targetSheet)
      ? {
          ...q,
          contextVi: `${q.contextVi} Sheet mới: báo giá sheet này tạm khóa cho tới khi chốt.`,
          suggestedOptions: q.suggestedOptions.map((o) =>
            o.value === ASK_SUPPLIER ? { ...o, label: o.label.replace('giữ cách tính hiện tại', 'tạm khóa báo giá sheet này') } : o,
          ),
        }
      : q,
  );
}

export const RULE_ACTIONS = ['SET_WEIGHT_STEP', 'SET_MIN_BILLABLE', 'SET_BILL_LIMIT', 'SET_REMOTE_DUPLICATE'] as const;

/** Ghi câu trả lời vào dòng giá hoặc quy tắc của đúng sheet đã hỏi. */
export async function applyPricingRuleAnswer(
  tx: Prisma.TransactionClient,
  input: {
    batchId: string;
    receiptId: string | null;
    sheet: string | null;
    action: string;
    payload: Record<string, unknown>;
    editor: string;
    answer: string;
    nowIso: string;
  },
): Promise<void> {
  const { batchId, receiptId, sheet, action, payload, editor, answer, nowIso } = input;
  if (!sheet) throw new BadRequestException('Câu hỏi quy tắc không gắn với sheet nào!');

  const updateItems = async (where: Prisma.CandidateItemWhereInput, field: 'weightStep' | 'minBillableWeight', value: number | null) => {
    const targets = await tx.candidateItem.findMany({
      where: { batchId, sourceSheetName: sheet, ...where },
      select: { id: true, weightStep: true, minBillableWeight: true },
    });
    const changed = targets.filter((t) => t[field] !== value);
    for (let i = 0; i < changed.length; i += 500) {
      const ids = changed.slice(i, i + 500).map((t) => t.id);
      await tx.candidateItem.updateMany({
        where: { id: { in: ids } },
        data: field === 'weightStep' ? { weightStep: value } : { minBillableWeight: value },
      });
    }
    for (let i = 0; i < changed.length; i += 500) {
      await tx.candidateEditLog.createMany({
        data: changed.slice(i, i + 500).map((t) => ({
          id: uuidv4(),
          itemId: t.id,
          batchId,
          editedBy: editor,
          fieldName: field === 'weightStep' ? 'weight_step' : 'min_billable_weight',
          oldValue: String(t[field] ?? 'null'),
          newValue: String(value ?? 'null'),
          reason: `${ANSWER_REASON.rule} ${answer}`,
          editedAt: nowIso,
        })),
      });
    }
  };

  if (action === 'SET_WEIGHT_STEP') {
    const step = payload.step;
    const above = typeof payload.above_kg === 'number' ? payload.above_kg : ABOVE_KG;
    if (step !== 1 && step !== 0.5) throw new BadRequestException('Bước làm tròn không hợp lệ!');
    await updateItems({ rateUnit: 'PER_KG', weightFrom: { gte: above } }, 'weightStep', step);
  } else if (action === 'SET_MIN_BILLABLE') {
    const min = payload.min_kg;
    if (min !== null && !(typeof min === 'number' && min > 0 && min < 1000)) {
      throw new BadRequestException('Cân tính tối thiểu không hợp lệ!');
    }
    // Dòng giá trọn gói cả lô người duyệt đã thêm cho hàng nhẹ ("< 3KG") không bị kéo lên cân tối thiểu của bảng
    await updateItems({ NOT: [{ rateUnit: 'PER_CBM' }, { id: { startsWith: 'flat:' } }] }, 'minBillableWeight', min as number | null);
  } else if (action === 'SET_BILL_LIMIT' || action === 'SET_REMOTE_DUPLICATE') {
    if (!receiptId) throw new BadRequestException('Không tìm thấy file gốc của đợt này!');
    const mode = action === 'SET_BILL_LIMIT' ? (payload.mode === SPLIT_BILLS ? SPLIT_BILLS : 'UNRESOLVED') : payload.mode === MAX_PROVISIONAL ? MAX_PROVISIONAL : 'UNRESOLVED';
    const zips = Array.isArray(payload.zips) ? payload.zips.filter((z): z is string => typeof z === 'string') : [];
    if (action === 'SET_REMOTE_DUPLICATE' && zips.length === 0) throw new BadRequestException('Thiếu danh sách mã ZIP!');
    const candidates = await tx.surchargeRule.findMany({
      where:
        action === 'SET_BILL_LIMIT'
          ? { receiptId, ruleCategory: 'LIMIT', sourceSheetName: sheet, supersededById: null }
          : { receiptId, ruleCategory: 'REMOTE_ZIPCODE', sourceSheetName: sheet === 'DEFAULT' ? null : sheet, supersededById: null },
      select: { id: true, notes: true, zipcodePattern: true },
    });
    const wanted = new Set(zips);
    const ids = candidates
      .filter((r) => (action === 'SET_BILL_LIMIT' ? perBillLimitKg(r.notes) !== null : wanted.has((r.zipcodePattern || '').trim().toUpperCase())))
      .map((r) => r.id);
    for (let i = 0; i < ids.length; i += 500) {
      await tx.surchargeRule.updateMany({
        where: { id: { in: ids.slice(i, i + 500) } },
        // Chỉ đổi cách tính; không ghi người duyệt, vì đó là dấu đã duyệt mức tiền (rule-review.ts)
        data: { combinationMode: mode },
      });
    }
  }
}
