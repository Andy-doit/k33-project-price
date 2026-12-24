/**
 * Đọc số tiền trong câu chữ tự do của bảng giá.
 *
 * Nguyên tắc: không sai âm thầm. Chỉ coi là "đọc chắc" khi câu có đúng một số tiền,
 * có đơn vị rõ (tiền tệ, k/tr hoặc "/đơn vị") và không còn số nào khác dễ nhầm.
 * Mọi trường hợp còn lại phải để người kiểm (NEED_REVIEW).
 */

export interface MoneyMention {
  value: number;
  /** null = câu không ghi tiền tệ ngay cạnh số này. '$' = ký hiệu đô chưa rõ loại. */
  currency: 'VND' | 'USD' | 'AUD' | 'CAD' | 'EUR' | 'GBP' | '$' | null;
  /** Có tiền tệ, k/tr hoặc "/đơn vị" đi kèm. */
  hasExplicitUnit: boolean;
  raw: string;
  index: number;
  end: number;
}

export interface MoneyTextAnalysis {
  amounts: MoneyMention[];
  /** Các số không phải tiền: cân nặng, kích thước, hệ số DIM, số lượng, %, ngày... */
  otherNumbers: string[];
}

const NOT_LETTER = '(?![\\p{L}])';
/** "bảng" là bảng Anh, trừ khi là "bảng giá / bảng phí / bảng tính" */
export const GBP_WORD = 'bảng(?!\\s*(?:giá|phí|phụ|tính|kê|cước))';
const DIM_DIVISORS = new Set(['3000', '4000', '5000', '5500', '6000', '7000']);
const MEASURE_SUFFIX = new RegExp(
  `^\\s*(?:%|(?:kgs?|gr?|gram|cm|mm|m3|m³|cbm|ngày|ngay|giờ|gio|tuần|tuan|tháng|thang|năm|nam|món|mon|chai|con|cái|cai|chiếc|chiec|hộp|hop|máy|may|kiện|kien|bill|lô|lo|đơn|don|pallet|pcs|pc|lần|lan)${NOT_LETTER})`,
  'iu',
);
const MONEY_SUFFIX = new RegExp(
  `^\\s*(?:(vnđ|vnd|đồng|dong|đ|k|tr|triệu|trieu|ngàn|ngan|nghìn|nghin|usd|aud|cad|eur|euro|gbp|${GBP_WORD}|bang)${NOT_LETTER}|(us\\$|c\\$|a\\$|\\$|€|£))`,
  'iu',
);
// "C$" là đô Canada, "A$" đô Úc, "US$" đô Mỹ: đọc trước "$" chưa rõ loại
const MONEY_PREFIX = /(?:(usd|aud|cad|eur|gbp|vnd|vnđ|us\$|c\$|a\$)\s*|(\$|€|£)\s*)$/iu;
const PER_UNIT_SUFFIX = /^\s*\+?\s*\/\s*(?:1\s*)?(?:kg|kiện|kien|bill|lô|lo|đơn|don|shipment|shpt|cbm|m3|pallet|cái|cai|chiếc|chiec|món|mon|chai|hộp|hop|con|máy|may|tờ khai|ngày|ngay)(?![\p{L}])/iu;

const CURRENCY_BY_TOKEN: Record<string, MoneyMention['currency']> = {
  usd: 'USD',
  aud: 'AUD',
  cad: 'CAD',
  eur: 'EUR',
  euro: 'EUR',
  '€': 'EUR',
  gbp: 'GBP',
  bảng: 'GBP',
  bang: 'GBP',
  '£': 'GBP',
  $: '$',
  'us$': 'USD',
  'c$': 'CAD',
  'a$': 'AUD',
};

const MULTIPLIER: Record<string, number> = {
  k: 1_000,
  ngàn: 1_000,
  ngan: 1_000,
  nghìn: 1_000,
  nghin: 1_000,
  tr: 1_000_000,
  triệu: 1_000_000,
  trieu: 1_000_000,
};

const GROUPED = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/;

/** "1.250.000" -> 1250000 · "4,752" -> 4752 · "29.5" -> 29.5 · "1,5" -> 1.5 */
export function parseVietnameseNumber(token: string): number {
  if (GROUPED.test(token) && !token.startsWith('0')) return Number(token.replace(/[.,]/g, ''));
  const mixed = token.match(/^(\d{1,3}(?:([.,])\d{3})+)([.,])(\d{1,2})$/);
  if (mixed && mixed[2] !== mixed[3]) return Number(`${mixed[1].replace(/[.,]/g, '')}.${mixed[4]}`);
  const n = Number(token.replace(',', '.'));
  return Number.isFinite(n) ? n : Number.NaN;
}

export function analyzeMoneyText(input: string): MoneyTextAnalysis {
  const amounts: MoneyMention[] = [];
  const otherNumbers: string[] = [];
  let text = (input || '').normalize('NFC');

  // Che ngày tháng (19.10.2026, 07/09, ngày 12/10) để không bị đọc thành tiền
  text = text.replace(
    /\b(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:20)?\d{2}\b|(?<=(?:ngày|ngay|từ|tu)\s)\d{1,2}\/\d{1,2}\b/giu,
    (m) => {
      otherNumbers.push(m);
      return ' '.repeat(m.length);
    },
  );

  for (const match of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const token = match[0];
    const index = match.index ?? 0;
    let end = index + token.length;
    const before = text.slice(0, index);
    const after = text.slice(end);
    const value = parseVietnameseNumber(token);
    if (!Number.isFinite(value)) {
      otherNumbers.push(token);
      continue;
    }

    // "/1 kiện": số 1 chỉ là đơn vị tính, không phải số gây nhầm
    if (token === '1' && /\/\s*$/.test(before)) continue;

    const isDimension = /\d\s*[x×*]\s*$/i.test(before) || /^\s*[x×*]\s*\d/i.test(after);
    const isDivisor = /(?:dim|\d\s*kg|cbm)?\s*\/\s*$/i.test(before);
    const suffix = after.match(MONEY_SUFFIX);
    const prefix = before.match(MONEY_PREFIX);
    const suffixToken = (suffix?.[1] || suffix?.[2] || '').toLowerCase();
    const prefixToken = (prefix?.[1] || prefix?.[2] || '').toLowerCase();

    // Mẫu số quy đổi thể tích ("Dim/5000") không bao giờ là tiền, kể cả khi chữ phía sau giống tiền tệ
    const isDimDivisor = DIM_DIVISORS.has(token) && /(?:\/|chia|÷)\s*$/i.test(before);

    if (isDimension || isDimDivisor || (!suffix && !prefix && (isDivisor || MEASURE_SUFFIX.test(after)))) {
      otherNumbers.push(token);
      continue;
    }

    const grouped = GROUPED.test(token);
    const isMoney = Boolean(suffix || prefix) || ((grouped || /^\d+$/.test(token)) && value >= 1000);
    if (!isMoney) {
      otherNumbers.push(token);
      continue;
    }

    if (suffix) end += suffix[0].length;
    const currencyToken = suffixToken || prefixToken;
    const multiplier = MULTIPLIER[suffixToken] || 1;
    const currency: MoneyMention['currency'] = CURRENCY_BY_TOKEN[currencyToken] ?? (currencyToken ? 'VND' : null);
    amounts.push({
      value: Math.round(value * multiplier * 100) / 100,
      currency,
      hasExplicitUnit: Boolean(currencyToken) || PER_UNIT_SUFFIX.test(text.slice(end)),
      raw: text.slice(index, end).trim(),
      index,
      end,
    });
  }

  return { amounts, otherNumbers };
}

/**
 * Trả về null nếu số tiền đã đọc là chắc chắn so với câu gốc; ngược lại trả về lý do cần người kiểm.
 * amount = 0 (ghi chú, giới hạn, miễn trừ) không có số tiền để đối chiếu.
 */
export function uncertainAmountReason(
  sourceText: string,
  amount: number,
  unit?: string,
): string | null {
  if (!(amount > 0)) return null;
  const { amounts, otherNumbers } = analyzeMoneyText(sourceText);

  if (unit === 'PERCENT') {
    const percents = sourceText.match(/\d+(?:[.,]\d+)?\s*%/g) || [];
    if (percents.length === 1 && amounts.length === 0 && otherNumbers.length === 1) return null;
    return 'câu có phần trăm kèm số khác';
  }

  if (amounts.length === 0) return 'không thấy số tiền trong câu gốc';
  if (amounts.length > 1) {
    return `câu có ${amounts.length} số tiền (${amounts.map((a) => a.raw).join(' | ')})`;
  }
  if (Math.abs(amounts[0].value - amount) > 0.001) {
    return `số đã đọc ${amount} khác số tiền trong câu (${amounts[0].raw})`;
  }
  if (!amounts[0].hasExplicitUnit) return 'số tiền không ghi đơn vị';
  // "4.125 USD": kiểu Việt là bốn nghìn, kiểu Anh là 4,125 — ngoại tệ thì không tự chọn
  const foreign = amounts[0].currency !== null && amounts[0].currency !== 'VND';
  const digits = amounts[0].raw.match(/\d[\d.,]*/)?.[0] ?? '';
  if (foreign && /^\d{1,3}[.,]\d{3}$/.test(digits)) return `số ngoại tệ ${amounts[0].raw} có thể là số lẻ hoặc số nghìn`;
  // Số thứ tự đầu câu ("THCN 1 :", "Trường Hợp 2 -") và hệ số Dim/N không phải số dễ nhầm với tiền
  const label = sourceText.match(/^\s*(?:\p{L}+\s+){1,3}(\d{1,2})\s*[:.\-)]/u)?.[1];
  let labelDropped = false;
  const confusing = otherNumbers.filter((n) => {
    if (DIM_DIVISORS.has(n)) return false;
    if (label && n === label && !labelDropped) {
      labelDropped = true;
      return false;
    }
    return true;
  });
  if (confusing.length > 0) return `câu còn số khác dễ nhầm (${confusing.slice(0, 4).join(', ')})`;
  return null;
}

/**
 * Mã tiền AI ghi (từ ảnh, từ bảng): "US$", "usd", "€", "vnđ" → mã 3 chữ. Trống thì giữ VND như trước.
 * "$" hay mã lạ không biết của nước nào thì trả UNKNOWN để hỏi, không tự cho là VND.
 */
export function normalizeCurrencyCode(raw: string | null | undefined): string {
  const t = String(raw ?? '').normalize('NFC').trim().toLowerCase();
  if (!t) return 'VND';
  if (['vnd', 'vnđ', 'đ', 'đồng', 'dong', '₫'].includes(t)) return 'VND';
  if (t === 'nzd' || t === 'nz$') return 'NZD';
  const mapped = CURRENCY_BY_TOKEN[t];
  if (mapped && mapped !== '$') return mapped;
  if (/^(?:usd|gbp|eur|cad|aud|nzd|vnd)$/.test(t)) return t.toUpperCase();
  return 'UNKNOWN';
}
