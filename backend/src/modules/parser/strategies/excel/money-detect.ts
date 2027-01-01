import { GBP_WORD, MoneyMention, analyzeMoneyText, uncertainAmountReason } from '../../money-text';
import { ExtractedSurchargeRule } from './types';

export function detectSurchargeCurrency(text: string): string {
  const t = (text || '').normalize('NFC').toLowerCase();
  // Ranh giới theo chữ cái (không dùng \b) để nhận "35aud", "60usd".
  // Mã dính gạch nối với chữ là tên dịch vụ/tuyến ("AIR-CAD", "CAD-YEN SAO"), không phải đơn vị tiền
  const has = (words: string) => new RegExp(`(?<![\\p{L}])(?<!\\p{L}-)(?:${words})(?![\\p{L}])(?!-\\p{L})`, 'u').test(t);
  if (has(`gbp|${GBP_WORD}|bang`) || t.includes('£')) return 'GBP';
  // "C$"/"A$" là đô Canada/Úc, phải xét trước dấu "$" (đô Mỹ)
  if (has('cad') || /(?<![\p{L}])c\$/u.test(t)) return 'CAD';
  if (has('aud') || /(?<![\p{L}])a\$/u.test(t)) return 'AUD';
  if (has('eur|euro') || t.includes('€')) return 'EUR';
  if (has('usd|đô') || t.includes('$')) return 'USD';
  return 'VND';
}

export function resolveMentionCurrency(mention: MoneyMention, all: MoneyMention[], text: string): string {
  if (mention.currency && mention.currency !== '$') return mention.currency;
  if (mention.currency === '$') {
    const named = detectSurchargeCurrency(text);
    return named === 'AUD' || named === 'CAD' ? named : 'USD';
  }
  // Số không ghi tiền tệ: nếu số khác trong câu mang ngoại tệ thì không mượn của nó
  const otherForeign = all.some((m) => m !== mention && m.currency && m.currency !== 'VND');
  return otherForeign ? 'VND' : detectSurchargeCurrency(text);
}

/**
 * Đơn vị phải nằm sau đúng số đã chọn và trước số tiền kế tiếp:
 * "237.717/đơn/ngày hoặc 3.862/kg" không được gán /kg cho số đầu.
 */
export function detectUnitForAmount(
  text: string,
  all: MoneyMention[],
  chosen?: MoneyMention,
): 'PER_KG' | 'PER_ITEM' | 'PER_PACKAGE' | 'PER_SHIPMENT' {
  const normalized = (text || '').normalize('NFC');
  if (!chosen) return detectSurchargeUnit(normalized);
  const next = all.find((m) => m.index > chosen.index);
  return detectSurchargeUnit(normalized.slice(chosen.index, next?.index ?? normalized.length));
}

/** "/kg", "/ Kg", "/1kg" đều là theo kg; "/kiện" nhân số kiện; tương tự cho đơn vị đếm món. */
export function detectSurchargeUnit(text: string): 'PER_KG' | 'PER_ITEM' | 'PER_PACKAGE' | 'PER_SHIPMENT' {
  const t = (text || '').normalize('NFC').toLowerCase();
  if (/\/\s*(?:1\s*)?kg(?![\p{L}])/u.test(t)) return 'PER_KG';
  if (/\/\s*(?:1\s*)?(?:kiện|kien)(?![\p{L}])/u.test(t)) return 'PER_PACKAGE';
  if (/\/\s*(?:1\s*)?(?:cái|chiếc|món|chai|hộp|con|máy)(?![\p{L}])/u.test(t)) return 'PER_ITEM';
  return 'PER_SHIPMENT';
}

export function findMinimumAmount(text: string): number | null {
  const normalized = text.normalize('NFC');
  const at = normalized.search(/tối\s*thiểu|\bmin\b/i);
  if (at < 0) return null;
  return analyzeMoneyText(normalized).amounts.find((m) => m.index > at)?.value ?? null;
}

export function reviewIfUncertain(rule: ExtractedSurchargeRule, sourceText: string): ExtractedSurchargeRule {
  const unitUnclear =
    rule.surchargeUnit === 'PER_SHIPMENT' &&
    /(?:mỗi|theo|trên)\s*(?:số\s*)?(?:kg|cái|chiếc|món|chai|hộp)(?![\p{L}])/iu.test(sourceText.normalize('NFC'));
  const tooSmall =
    rule.currency === 'VND' && rule.surchargeUnit !== 'PERCENT' && rule.surchargeAmount > 0 && rule.surchargeAmount < 1000;
  const reason =
    (tooSmall ? 'số tiền VND quá nhỏ, nghi gõ thiếu số 0' : null) ??
    uncertainAmountReason(sourceText, rule.surchargeAmount, rule.surchargeUnit) ??
    (unitUnclear && rule.surchargeAmount > 0 ? 'đơn vị tính chưa rõ' : null);
  if (!reason) return rule;
  // "1-3 ngày", "31.1kg sẽ tính thành 32kg": số nhỏ không kèm đơn vị tiền không phải mức phí, không được hiện thành số tiền
  if (tooSmall && !analyzeMoneyText(sourceText).amounts.some((m) => m.value === rule.surchargeAmount && m.hasExplicitUnit)) {
    return {
      ...rule,
      surchargeAmount: 0,
      surchargeUnit: 'MANUAL_CHECK_CASE',
      ruleStatusOverride: 'HOLD',
      notes: `${rule.notes || ''} ⚠ Câu này không ghi số tiền rõ ràng, mở file kiểm tra`.trim(),
    };
  }
  return {
    ...rule,
    ruleStatusOverride: rule.ruleStatusOverride ?? 'NEED_REVIEW',
    notes: `${rule.notes || ''} ⚠ Cần kiểm số: ${reason}`.trim(),
  };
}

export function detectCarrierCode(text: string): string {
  const u = text.toUpperCase();
  if (u.includes('DHL')) return 'DHL';
  if (u.includes('UPS')) return 'UPS';
  if (u.includes('FEDEX')) return 'FEDEX';
  return 'SPECIAL_LINE';
}

export function buildVariantToken(sectionTitle: string): string {
  const u = sectionTitle.toUpperCase();
  if (u.includes('TÀI LIỆU') || u.includes('DOCUMENT') || u.includes('CHỨNG TỪ') || /\bDOC\b/.test(u)) {
    return 'DOC';
  }
  if (u.includes('HÀNG HÓA') || u.includes('HÀNG HOÁ') || u.includes('PARCEL') || /\bPKG\b/.test(u)) {
    return 'PKG';
  }
  return sectionTitle
    .replace(/[^A-Za-z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 8);
}

export function mapPeakRegionCode(label: string): string {
  const u = label.toUpperCase();
  if (u.includes('TRUNG QUỐC') || u.includes('HONG KONG') || u.includes('HONGKONG')) return 'CN_HK';
  if (u.includes('ĐÔNG DƯƠNG') || u.includes('ĐẠI DƯƠNG') || u.includes('OCEANIA')) return 'OCEANIA';
  if (u.includes('CHÂU Á') || u.includes('ASIA')) return 'ASIA';
  if (u.includes('CHÂU ÂU') || u.includes('EUROPE')) return 'EU';
  if (u.includes('CHÂU MỸ') || u.includes('AMERICAS')) return 'AMERICAS';
  if (u.includes('TRUNG ĐÔNG') || u.includes('BẮC PHI') || u.includes('MENA')) return 'MENA';
  if (u.includes('PHẦN CÒN LẠI') || u.includes('REST')) return 'REST_OF_WORLD';
  return label
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase()
    .slice(0, 16) || 'OTHER';
}

/** "300 - 700.000", "1-2.000.000": khoảng giá, không được lấy một đầu làm mức phí. */
export const FEE_RANGE = /\d\s*(?:k|đ|vn[dđ])?\s*[-–~]\s*\d/iu;

export function isSurchargeSheet(sUpper: string): boolean {
  return (
    sUpper.includes('ZONE') ||
    sUpper.includes('DAS') ||
    sUpper.includes('REMOTE') ||
    /V[ÙU]NG\s*(?:XA|S[ÂA]U)|VSVX|VXVX/.test(sUpper) ||
    sUpper.includes('PHU PHI') ||
    sUpper.includes('PHỤ PHÍ') ||
    sUpper.includes('SURCHARGE')
  );
}

export function parseSurchargeTiers(feeCell: string, currency: string): string | undefined {
  const normalizeMoney = (raw: string): number => {
    let cleaned = raw;
    while (/(\d)[.,](\d{3})(?!\d)/.test(cleaned)) {
      cleaned = cleaned.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
    }
    const m = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(k|tr)?/i);
    if (!m) return 0;
    let val = parseFloat(m[1].replace(',', '.'));
    const mult = (m[2] || '').toLowerCase();
    if (mult === 'k' && currency === 'VND') val *= 1000;
    else if (mult === 'tr' && currency === 'VND') val *= 1000000;
    return val;
  };

  const weightTiers: Array<{ minKg: number; maxKg: number; amount: number; inclusiveMin?: boolean; inclusiveMax?: boolean }> = [];
  const tierRegex = /([<>≤≥]?\s*\d+(?:[.,]\d+)?\s*(?:kg)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*kg)\s*:\s*([^/,;]+)/gi;
  for (const m of feeCell.matchAll(tierRegex)) {
    const cond = m[1].toLowerCase().replace(/kg/gi, '').replace(',', '.');
    const amt = normalizeMoney(m[2]);
    if (amt <= 0) continue;
    const rangeM = cond.match(/^\s*([<>≤≥])?\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/);
    if (rangeM) {
      const hasStrictGt = rangeM[1] === '>';
      weightTiers.push({
        minKg: parseFloat(rangeM[2]),
        maxKg: parseFloat(rangeM[3]),
        inclusiveMin: !hasStrictGt,
        inclusiveMax: true,
        amount: amt,
      });
    } else if (cond.includes('<')) {
      const num = parseFloat(cond.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(num)) {
        weightTiers.push({ minKg: 0, maxKg: num, inclusiveMin: true, inclusiveMax: cond.includes('≤'), amount: amt });
      }
    } else if (cond.includes('>')) {
      const num = parseFloat(cond.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(num)) {
        weightTiers.push({ minKg: num, maxKg: 999999, inclusiveMin: cond.includes('≥'), inclusiveMax: true, amount: amt });
      }
    }
  }

  // Detect item-count tiers (e.g. Pin: "<5 Món : 300k/kiện , >5 Món : 600k/kiện")
  const itemTiers: Array<{ minCount: number; maxCount: number; inclusiveMin: boolean; inclusiveMax: boolean; amount: number }> = [];
  const itemTierRegex = /([<>≤≥])\s*(\d+)\s*(?:món|mon|cái|cai|chai|chiếc|chiec)\s*:\s*([^/,;]+)/gi;
  for (const im of feeCell.matchAll(itemTierRegex)) {
    const op = im[1];
    const cnt = parseInt(im[2], 10);
    const amt = normalizeMoney(im[3]);
    if (amt <= 0 || !Number.isFinite(cnt)) continue;
    if (op === '<' || op === '≤') {
      itemTiers.push({ minCount: 0, maxCount: cnt, inclusiveMin: true, inclusiveMax: op === '≤', amount: amt });
    } else {
      itemTiers.push({ minCount: cnt, maxCount: 999999, inclusiveMin: op === '≥', inclusiveMax: true, amount: amt });
    }
  }

  let rangeMin: number | undefined;
  let rangeMax: number | undefined;
  let cleanRangeText = feeCell;
  while (/(\d)[.,](\d{3})(?!\d)/.test(cleanRangeText)) {
    cleanRangeText = cleanRangeText.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
  }
  const rangeMatch = cleanRangeText.match(/(\d+(?:[.,]\d+)?)\s*(k|tr)?\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(k|tr)?(?=\s*(?:\/|$|\())/i);
  if (rangeMatch && weightTiers.length === 0) {
    rangeMin = normalizeMoney(`${rangeMatch[1]}${rangeMatch[2] || ''}`);
    rangeMax = normalizeMoney(`${rangeMatch[3]}${rangeMatch[4] || ''}`);
    // "100 - 300.000": số đầu viết tắt, cùng hàng nghìn với số sau. Nhân lên mà vượt số sau thì không đoán.
    if (currency === 'VND' && !rangeMatch[2] && rangeMin < 1000 && rangeMax >= 1000) {
      rangeMin = rangeMin * 1000 <= rangeMax ? rangeMin * 1000 : undefined;
    }
  }

  const extraPieceMatch = cleanRangeText.match(/\+\s*(\d+(?:[.,]\d+)?)\s*(k|tr)?\s*(?:\/\s*)?(chai|món|mon|con|kg)\b/i);
  const extraPerPiece = extraPieceMatch
    ? { amount: normalizeMoney(`${extraPieceMatch[1]}${extraPieceMatch[2] || ''}`), unitLabel: extraPieceMatch[3] }
    : undefined;

  if (weightTiers.length === 0 && itemTiers.length === 0 && !rangeMin && !extraPerPiece) return undefined;
  return JSON.stringify({
    ...(weightTiers.length > 0 ? { weightTiers } : {}),
    ...(itemTiers.length > 0 ? { itemTiers } : {}),
    ...(rangeMin && rangeMax ? { rangeMin, rangeMax } : {}),
    ...(extraPerPiece ? { extraPerPiece } : {}),
  });
}
