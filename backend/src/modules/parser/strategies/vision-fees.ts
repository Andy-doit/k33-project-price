import { createHash } from 'node:crypto';
import { analyzeMoneyText } from '../money-text';
import { FEE_RANGE, detectUnitForAmount, resolveMentionCurrency, reviewIfUncertain } from './excel/money-detect';
import type { ExtractedSurchargeRule } from './excel/types';

const MIN_WORD = /tối\s*thiểu|\bmin\b/iu;

/** AI phải trả mỗi phụ phí một dòng chữ nguyên văn; model khác có thể trả đối tượng, chỉ lấy phần chữ. */
export function feeLineText(line: unknown): string {
  const tidy = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (typeof line === 'string') return tidy(line);
  if (!line || typeof line !== 'object') return '';
  const o = line as Record<string, unknown>;
  const raw = [o.raw_text, o.verbatim, o.text].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  if (raw) return tidy(raw);
  const str = (v: unknown) => ((typeof v === 'string' || typeof v === 'number') && String(v).trim() !== '' ? String(v).trim() : '');
  const name = str(o.name);
  const amount = str(o.amount);
  if (!amount) return tidy(name);
  // Giữ đơn vị, loại tiền và mức tối thiểu: thiếu "/kg" thì phí theo kg bị hiểu là theo lô
  const currency = str(o.currency);
  const unit = str(o.unit).replace(/^(?:\/|per\s+|mỗi\s+|theo\s+)/iu, '');
  const min = str(o.min ?? o.minimum ?? o.min_amount);
  const money = (value: string) => (currency && !/\p{L}|[$€£¥₫]/u.test(value) ? `${value} ${currency}` : value);
  const charge = `${money(amount)}${unit ? `/${unit}` : ''}${min ? `, tối thiểu ${money(min)}` : ''}`;
  return tidy([name, charge].filter(Boolean).join(': '));
}

/** Đơn vị sau số tiền mà máy tính được: kg, kiện/món (theo món), lô/bill/lần (theo lô). Đơn vị khác (ngày, cbm, pallet…) để người đọc file. */
const KNOWN_UNIT = /^(?:kgs?|kiện|kien|cái|chiếc|món|chai|hộp|con|máy|lô|lo|bill|đơn|don|vận|shipment|lần|awb|hawb)$/iu;
const UNIT_AFTER = /\/\s*(?:1\s*)?(\p{L}[\p{L}\d]*)|(?:^|\s)(?:mỗi|theo|trên|per)\s+(\p{L}[\p{L}\d]*)/iu;

interface PricedFee {
  name: string;
  amount: number;
  unit: 'PER_KG' | 'PER_ITEM' | 'PER_SHIPMENT';
  currency: string;
  min: number | null;
}

/**
 * Một dòng chỉ thành phụ phí có số khi đọc ra đúng một mức thu (có thể kèm một mức "tối thiểu")
 * và có tên phí đứng trước số. Khoảng giá, phần trăm, nhiều mức trong một câu: để người đọc file.
 */
function pricedFee(text: string): PricedFee | null {
  if (text.includes('%') || FEE_RANGE.test(text)) return null;
  const amounts = analyzeMoneyText(text).amounts.filter((m) => m.value > 0);
  const minAt = text.search(MIN_WORD);
  const main = amounts.filter((m) => minAt < 0 || m.index < minAt);
  const minimum = amounts.filter((m) => minAt >= 0 && m.index > minAt);
  if (main.length !== 1 || minimum.length > 1) return null;
  const chosen = main[0];

  const head = text.slice(0, chosen.index);
  const colon = head.search(/[:：]/);
  // Bỏ gạch đầu dòng phía trước và dấu nối (":", "+", "=") phía sau tên
  const name = (colon > 0 ? head.slice(0, colon) : head).replace(/^[\s\-–—•*+]+/u, '').replace(/[\s\-–—:=(,.+]+$/u, '').trim();
  if (!/\p{L}{2,}/u.test(name)) return null;

  const after = text.slice(chosen.end, amounts.find((m) => m.index > chosen.index)?.index ?? text.length);
  const said = UNIT_AFTER.exec(after.normalize('NFC'));
  const unitWord = said ? (said[1] ?? said[2]) : null;
  if (unitWord && !KNOWN_UNIT.test(unitWord)) return null;
  // Như bảng phí Excel: "/kiện" là theo từng kiện; "/kg" thì theo kg
  const unit = /\/\s*(?:1\s*)?kiện/iu.test(after) && !/\/\s*(?:1\s*)?kg/iu.test(after) ? 'PER_ITEM' : detectUnitForAmount(text, amounts, chosen);
  return {
    name: name.slice(0, 80),
    amount: chosen.value,
    unit,
    currency: resolveMentionCurrency(chosen, amounts, text),
    min: minimum[0]?.value ?? null,
  };
}

/**
 * Phụ phí AI đọc trên ảnh/PDF. Dòng đọc ra một mức thu rõ thành loại hàng & phụ thu chờ duyệt (chưa
 * duyệt thì chưa cộng vào giá); dòng không có số rõ vẫn là lưu ý "có thể phát sinh", không tự tính.
 */
export function visionFeeRules(
  lines: unknown,
  ctx: { partnerId: string; targetRegion: string; sourceSheetName: string },
): ExtractedSurchargeRule[] {
  const texts = (Array.isArray(lines) ? lines : []).map(feeLineText).filter(Boolean);
  // So sánh giá áp một mã loại hàng cho mọi đại lý có mã đó: mã phải khác giữa các đại lý và giữa các ảnh
  // (nước), nhưng giữ nguyên khi đọc lại hay nạp bản sau của cùng bảng, như mã "trang + dòng" của Excel
  const scope = createHash('sha1')
    .update(`${ctx.partnerId}|${ctx.sourceSheetName.normalize('NFC').toLowerCase()}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return texts.map((text, i) => {
    const note: ExtractedSurchargeRule = {
      partnerId: ctx.partnerId,
      ruleCategory: 'UNSUPPORTED_RULE',
      chargeScope: 'SHIPMENT_CONDITIONAL',
      targetRegion: ctx.targetRegion,
      commodityCode: `IMG_${scope}_${i + 1}`,
      commodityNameVi: text.slice(0, 160),
      surchargeAmount: 0,
      surchargeUnit: 'NOTE_ONLY',
      sourceSheetName: ctx.sourceSheetName,
      sourceRowIndex: i + 1,
      notes: `AI đọc từ ảnh: ${text}`.slice(0, 1500),
    };
    const fee = pricedFee(text);
    if (!fee) return note;
    return reviewIfUncertain(
      {
        ...note,
        ruleCategory: 'COMMODITY',
        commodityNameVi: fee.name,
        surchargeAmount: fee.amount,
        surchargeUnit: fee.unit,
        currency: fee.currency,
        minSurchargeAmount: fee.min,
        ruleStatusOverride: 'NEED_REVIEW',
        notes: `AI đọc từ ảnh, cần đối chiếu với file: ${text}`.slice(0, 1500),
      },
      text,
    );
  });
}
