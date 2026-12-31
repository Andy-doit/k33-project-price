import { createHash } from 'node:crypto';
import { analyzeMoneyText } from '../money-text';
import { FEE_RANGE, resolveMentionCurrency, reviewIfUncertain } from './excel/money-detect';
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
  // Khóa lạ ({fee, price}…): ghép các giá trị chữ và số theo thứ tự để phí không bị bỏ mất
  if (!name && !amount) return tidy(Object.values(o).map(str).filter(Boolean).join(' '));
  if (!amount) return tidy(name);
  // Giữ đơn vị, loại tiền và mức tối thiểu: thiếu "/kg" thì phí theo kg bị hiểu là theo lô
  const currency = str(o.currency);
  const unit = str(o.unit).replace(/^(?:\/|per\s+|mỗi\s+|theo\s+)/iu, '');
  const min = str(o.min ?? o.minimum ?? o.min_amount);
  const money = (value: string) => (currency && !/\p{L}|[$€£¥₫]/u.test(value) ? `${value} ${currency}` : value);
  const charge = `${money(amount)}${unit ? `/${unit}` : ''}${min ? `, tối thiểu ${money(min)}` : ''}`;
  return tidy([name, charge].filter(Boolean).join(': '));
}

/** Đơn vị sau số tiền mà máy tính được: kg (theo kg), kiện (theo số kiện), cái/chai/món (theo món), lô/bill/lần (theo lô). Đơn vị khác (ngày, cbm, pallet…) để người đọc file. */
const PER_KG_UNIT = /^kgs?$/iu;
const PER_PACKAGE_UNIT = /^(?:kiện|kien)$/iu;
const PER_ITEM_UNIT = /^(?:cái|chiếc|món|chai|hộp|con|máy)$/iu;
const PER_SHIPMENT_UNIT = /^(?:lô|lo|bill|đơn|don|vận|shipment|lần|awb|hawb)$/iu;
// Chỉ lấy đơn vị đứng ngay sau số tiền (số đã gồm chữ tiền tệ): "hàng trên 45 kg/kiện", "điện tử/máy móc" phía sau là điều kiện, không phải đơn vị
const UNIT_AFTER = /^\s*(?:\/\s*(?:1\s*)?(\p{L}[\p{L}\d]*)|\(?\s*(?:mỗi|theo|trên|per)\s+(\p{L}[\p{L}\d]*))/iu;
// Có ghi đơn vị ngay sau số mà máy không đọc trọn: "/10kg", "mỗi 24h", "per 10 kg", hay hai tầng "/kg/ngày"
const UNIT_SAID = /^\s*(?:\/|\(?\s*(?:mỗi|theo|trên|per)\s)/iu;
const SECOND_UNIT = /^\s*\/\s*[\p{L}\d]/u;
// Tên phí ghi đơn vị tính ("Phí an ninh/kg", "Phụ thu pin (kg)", "theo kiện") mà sau số không ghi: không coi là theo lô
const UNIT_IN_NAME = /(?:\/\s*|\(\s*|(?:^|\s)(?:mỗi|theo|per)\s+)(?:1\s*)?(?:kgs?|kiện|kien|cái|chiếc|món|chai|hộp)(?![\p{L}\d])/iu;
// Chữ tiền sau số mà bộ đọc số chưa lấy ("2k VND/kg"): bỏ qua để đọc đơn vị phía sau
const CURRENCY_LEFT = /^\s*(?:vnđ|vnd|đồng|đ|usd|eur|aud|cad|gbp)(?![\p{L}])/iu;

interface PricedFee {
  name: string;
  amount: number;
  unit: 'PER_KG' | 'PER_ITEM' | 'PER_PACKAGE' | 'PER_SHIPMENT';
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

  const after = text
    .slice(chosen.end, amounts.find((m) => m.index > chosen.index)?.index ?? text.length)
    .normalize('NFC')
    .replace(CURRENCY_LEFT, '');
  const said = UNIT_AFTER.exec(after);
  // Đơn vị ghi mà không đọc trọn thì để người đọc file, không coi là theo lô
  if (said ? SECOND_UNIT.test(after.slice(said[0].length)) : UNIT_SAID.test(after) || UNIT_IN_NAME.test(name.normalize('NFC'))) return null;
  const unitWord = said ? (said[1] ?? said[2]) : null;
  // Đơn vị lấy đúng chữ đứng sau số: "/kg", "/kgs", "per kg", "mỗi kg" theo kg; "/kiện" nhân số kiện; "/cái", "/chai" theo món
  const unit = !unitWord || PER_SHIPMENT_UNIT.test(unitWord)
    ? 'PER_SHIPMENT'
    : PER_KG_UNIT.test(unitWord)
      ? 'PER_KG'
      : PER_PACKAGE_UNIT.test(unitWord)
        ? 'PER_PACKAGE'
        : PER_ITEM_UNIT.test(unitWord)
          ? 'PER_ITEM'
          : null;
  if (!unit) return null;
  const currency = resolveMentionCurrency(chosen, amounts, text);
  // Một phụ phí chỉ có một loại tiền: mức tối thiểu ghi loại tiền khác ("2 USD/kg, tối thiểu 50.000đ") thì để người đọc file
  const min = minimum[0];
  if (min?.currency && resolveMentionCurrency(min, amounts, text) !== currency) return null;
  return {
    name: name.slice(0, 80),
    amount: chosen.value,
    unit,
    currency,
    min: min?.value ?? null,
  };
}

/**
 * Phụ phí AI đọc trên ảnh/PDF. Dòng đọc ra một mức thu rõ thành loại hàng & phụ thu chờ duyệt (chưa
 * duyệt thì chưa cộng vào giá); dòng không có số rõ vẫn là lưu ý "có thể phát sinh", không tự tính.
 */
export function visionFeeRules(
  lines: unknown,
  // codeScope: ảnh có nhiều bảng (mỗi bảng một sheet) thì truyền chung một giá trị để một phí có cùng mã ở mọi bảng
  ctx: { partnerId: string; targetRegion: string; sourceSheetName: string; codeScope?: string },
): ExtractedSurchargeRule[] {
  // AI đôi khi trả một chuỗi thay vì danh sách: mỗi dòng một phí (không tách ở ";" vì hay đứng trước "tối thiểu")
  const list = Array.isArray(lines) ? lines : typeof lines === 'string' ? lines.split(/\r?\n/) : [];
  const texts = list.map(feeLineText).filter(Boolean);
  // So sánh giá áp một mã loại hàng cho mọi đại lý có mã đó: mã phải khác giữa các đại lý, giữa các ảnh (nước)
  // và giữa các phí. Mã theo tên phí (không theo thứ tự dòng AI trả): đọc lại hay nạp bản sau của cùng bảng
  // vẫn giữ mã, hai ảnh không ghi nước của cùng đại lý thì phí khác tên vẫn khác mã
  const hash = (value: string, length: number) => createHash('sha1').update(value).digest('hex').slice(0, length).toUpperCase();
  const scope = hash(`${ctx.partnerId}|${(ctx.codeScope ?? ctx.sourceSheetName).normalize('NFC').toLowerCase()}`, 8);
  const used = new Map<string, number>();
  const codeFor = (key: string) => {
    const base = `IMG_${scope}_${hash(key.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim(), 6)}`;
    const seen = (used.get(base) ?? 0) + 1;
    used.set(base, seen);
    return seen === 1 ? base : `${base}_${seen}`;
  };
  return texts.map((text, i) => {
    const fee = pricedFee(text);
    const note: ExtractedSurchargeRule = {
      partnerId: ctx.partnerId,
      ruleCategory: 'UNSUPPORTED_RULE',
      chargeScope: 'SHIPMENT_CONDITIONAL',
      targetRegion: ctx.targetRegion,
      commodityCode: codeFor(fee?.name ?? text),
      commodityNameVi: text.slice(0, 160),
      surchargeAmount: 0,
      surchargeUnit: 'NOTE_ONLY',
      sourceSheetName: ctx.sourceSheetName,
      sourceRowIndex: i + 1,
      notes: `AI đọc từ ảnh: ${text}`.slice(0, 1500),
    };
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
