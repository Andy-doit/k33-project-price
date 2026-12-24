

export function colToIndex(col: string): number {
  let idx = 0;
  for (let i = 0; i < col.length; i++) {
    idx = idx * 26 + (col.charCodeAt(i) - 64);
  }
  return idx;
}

export function indexToCol(idx: number): string {
  let col = '';
  let n = idx;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col || 'A';
}

export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  return { col: colToIndex(m[1]), row: parseInt(m[2], 10) };
}

export function parseCellNumericRate(rawVal: string, allowSmallCurrency: boolean): number | null {
  return parseCellRateDetailed(rawVal, allowSmallCurrency)?.value ?? null;
}

export function parseCellRateDetailed(
  rawVal: string,
  allowSmallCurrency: boolean,
): { value: number; explicitPerKg: boolean; explicitFlat: boolean } | null {
  const rawTrimmed = (rawVal || '').trim();
  if (!rawTrimmed) return null;
  const firstLine = rawTrimmed.split(/\r?\n/)[0].trim();
  const trimmed =
    rawTrimmed.includes('\n') && /^\d[\d.,\s]*\/\s*(?:1\s*)?(?:kg|cbm)\b/i.test(firstLine)
      ? firstLine
      : rawTrimmed;
  if (/^(?:OFF|-+|CHECK\s*CASE(?:\s*BY\s*CASE)?|N\/A)$/i.test(trimmed)) return null;

  const explicitPerKg = /\/\s*(?:1\s*)?kg\b/i.test(trimmed);
  // "605.000/Kiện": giá trọn kiện, dù dòng cân là một khoảng
  const explicitFlat = /\/\s*(?:1\s*)?(?:kiện|kien|bill|lô|lo|shipment)(?![\p{L}])/iu.test(trimmed.normalize('NFC'));
  const hasExplicitCurrency = /[$€£]|(?<![A-Z])(?:USD|EUR|AUD|CAD|NZD|GBP|SGD)\b/i.test(trimmed);
  const cleaned = trimmed
    .replace(/\/\s*(?:1\s*)?(?:kg|cbm|m3|kiện|kien|bill|lô|lo)\b/gi, '')
    .replace(/[$€£]|USD|EUR|AUD|CAD|NZD|GBP|SGD|VNĐ|VND|Đ/gi, '')
    .replace(/\s+/g, '')
    .trim();

  if (!/^-?\d[\d.,]*$/.test(cleaned)) return null;

  let normalized = cleaned;
  // Distinguish thousand comma ("10,000", "1,250,589") vs decimal comma ("0,5", "13,25")
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    normalized = cleaned.replace(/,/g, '');
  } else if (/^\d+,\d{1,2}$/.test(cleaned) && !cleaned.includes('.')) {
    normalized = cleaned.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = cleaned.replace(/,/g, '');
  }

  const num = parseFloat(normalized);
  if (isNaN(num)) return null;

  const minFloor = allowSmallCurrency || hasExplicitCurrency ? 0.5 : 1000;
  if (num < minFloor || num > 50000000) return null;
  return { value: num, explicitPerKg, explicitFlat };
}

/**
 * Chữ "4.125" / "4,125" (đúng một nhóm 3 chữ số) ở cột ngoại tệ: có thể là 4,125 hoặc bốn nghìn một trăm hai lăm.
 * Không tự chọn: để ô thành "ô chưa đọc" cho người kiểm. Ô số trong xlsx không rơi vào đây (xem F116).
 */
export function isAmbiguousForeignGrouping(raw: string): boolean {
  const core = (raw || '')
    .normalize('NFC')
    .replace(/\/\s*(?:1\s*)?(?:kg|cbm|m3|kiện|kien|bill|lô|lo|shipment)(?![\p{L}])/giu, '')
    .replace(/[$€£]|USD|EUR|AUD|CAD|NZD|GBP|SGD/gi, '')
    .replace(/\s+/g, '');
  return /^\d{1,3}[.,]\d{3}$/.test(core);
}

export function detectCurrencyToken(upperText: string): string | null {
  if (/\bEUR\b|\bEURO\b|€/.test(upperText)) return 'EUR';
  if (/\bNZD\b/.test(upperText)) return 'NZD';
  if (/\bAUD\b/.test(upperText)) return 'AUD';
  if (/\bCAD\b/.test(upperText)) return 'CAD';
  if (/\bGBP\b|£/.test(upperText)) return 'GBP';
  if (/\bSGD\b/.test(upperText)) return 'SGD';
  if (/\bUSD\b|\$/.test(upperText)) return 'USD';
  return null;
}

export function parseWeightToken(val: string): { from: number; to: number; unitHint?: 'KG' | 'CBM' } | null {
  // "11.-20": gõ thừa dấu chấm trước gạch nối
  const clean = val
    .normalize('NFC')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(\d)[.,](?=[-–])/, '$1')
    // "300WL+": có file đặt tên cột cân là "WEIGHT (WL)", WL sau con số là đơn vị cân
    .replace(/(\d)WL(?=$|\+|[-–])/g, '$1KG');

  // "21kg trở lên"
  const andUp = clean.match(/^(\d+(?:[.,]\d+)?)(?:KGS?)?TRỞLÊN$/);
  if (andUp) {
    const n = parseFloat(andUp[1].replace(',', '.'));
    return n > 0 && n <= 50000 ? { from: n, to: 9999, unitHint: 'KG' } : null;
  }

  // Pure number (0.5, 1, 2.5, 30) or explicit KG ("2000KG")
  // "40,000" là tiền viết kiểu hàng nghìn, không phải mức 40 kg
  if (/^\d{2,3}[.,]000$/.test(clean)) return null;
  if (/^\d+([.,]\d+)?$/.test(clean)) {
    const n = parseFloat(clean.replace(',', '.'));
    // Mức cân nhỏ nhất của hàng nhẹ có thể là 0.05 kg (50 g): không bỏ sót
    if (n >= 0.01 && n <= 1000) return { from: n, to: n, unitHint: 'KG' };
    return null;
  }
  if (/^\d+([.,]\d+)?KGS?$/.test(clean)) {
    const n = parseFloat(clean.replace(/KGS?/, '').replace(',', '.'));
    if (n >= 0.01 && n <= 50000) return { from: n, to: n, unitHint: 'KG' };
    return null;
  }

  // "0-500g", "501g-1kg": mức cân ghi theo gam
  const gram = clean.match(/^(\d+(?:[.,]\d+)?)(G|KG)?[-–](\d+(?:[.,]\d+)?)(G|KG)$/);
  if (gram && (gram[2] === 'G' || gram[4] === 'G')) {
    const kg = (value: string, unit: string) => parseFloat(value.replace(',', '.')) / (unit === 'G' ? 1000 : 1);
    const from = kg(gram[1], gram[2] ?? gram[4]) || 0.01;
    const to = kg(gram[3], gram[4]);
    return to >= from ? { from, to, unitHint: 'KG' } : null;
  }

  // "COMBO 5KG": một giá trọn cho đúng mức cân đó
  const combo = clean.match(/^COMBO(\d+(?:[.,]\d+)?)KG$/);
  if (combo) {
    const n = parseFloat(combo[1].replace(',', '.'));
    return n > 0 && n <= 1000 ? { from: n, to: n, unitHint: 'KG' } : null;
  }

  // CBM Ranges & Open-ended ("0.5 - 5 CBM", "5.5 - 10 CBM", "10.5CBM >", ">10CBM")
  const cbmRangeMatch = clean.match(/^(\d+(?:[.,]\d+)?)(?:CBM)?[-–](\d+(?:[.,]\d+)?)CBM$/);
  if (cbmRangeMatch) {
    const from = parseFloat(cbmRangeMatch[1].replace(',', '.'));
    const to = parseFloat(cbmRangeMatch[2].replace(',', '.'));
    if (from > 0 && to >= from) return { from, to, unitHint: 'CBM' };
  }
  const cbmOpenMatch = clean.match(/^(?:>=|>|TỪ)?(\d+(?:[.,]\d+)?)CBM(?:\+|>=|>)?$/);
  if (cbmOpenMatch && (clean.endsWith('CBM') === false || /^[>=T]/.test(clean))) {
    const from = parseFloat(cbmOpenMatch[1].replace(',', '.'));
    if (from > 0 && from <= 5000) return { from, to: 9999, unitHint: 'CBM' };
  }

  // Range (21-45KG, 21KG-49KG, 100KG-299KG, 0.5-2KG)
  const rangeMatch = clean.match(/^(?:TỪ|FROM|>|\+)?(\d+(?:[.,]\d+)?)(?:KGS?)?[-–]+(\d+(?:[.,]\d+)?)(?:KGS?)?$/);
  if (rangeMatch) {
    const from = parseFloat(rangeMatch[1].replace(',', '.'));
    let to = parseFloat(rangeMatch[2].replace(',', '.'));
    // "300.1-1.000": dấu chấm ở số cuối là hàng nghìn khi đọc thập phân sẽ nhỏ hơn số đầu
    if (to < from && /^\d{1,3}[.,]\d{3}$/.test(rangeMatch[2])) to = Number(rangeMatch[2].replace(/[.,]/, ''));
    if (from > 0 && to >= from) return { from, to, unitHint: 'KG' };
  }

  // Plus / From / Greater than (22KG+, 100+, >21KG, TỪ 30KG, TỪ 2000KG, FROM 30KG)
  const plusMatch = clean.match(
    /^(TỪ|TRÊN|FROM|ABOVE|>=|>|<|DƯỚI|\+)?(\d+(?:[.,]\d+)?)(?:KGS?)?(\+)?$/i,
  );
  if (plusMatch && (plusMatch[1] || plusMatch[3] || clean.includes('KG'))) {
    const prefix = (plusMatch[1] || '').toUpperCase();
    const from = parseFloat(plusMatch[2].replace(',', '.'));
    if (prefix === '<' || prefix === 'DƯỚI') {
      if (from > 0 && from <= 50000) return { from: 0.1, to: from, unitHint: 'KG' };
    } else if (from > 0 && from <= 50000) {
      return { from, to: 9999, unitHint: 'KG' };
    }
  }

  return null;
}

export function detectRegion(sUpper: string, hUpper: string): string {
  const combined = `${sUpper} ${hUpper}`.replace(/[_-]+/g, ' ');
  if (/\bUS\b|\bUSA\b|UNITED STATES|CALIFORNIA|ALASKA|HAWAII/.test(combined)) return 'USA';
  if (/\b(?:AU|AUS|TOLL|AUPOST)\b|AUSTRALIA|SYDNEY|MELBOURNE|BRISBANE|(?:^|\s)ÚC(?:\s|$)/.test(combined)) {
    return 'AU';
  }
  if (/\bCA\b|CANADA/.test(combined)) return 'CANADA';
  if (/\bUK\b|UNITED KINGDOM/.test(combined)) return 'UK';
  if (/\bEU\b|EUROPE/.test(combined)) return 'EU';
  if (/\bNZ\b|\bNZL\b|NEW ZEALAND/.test(combined)) return 'NZ';
  if (/ZONE\s*\d+|VÙNG\s*\d+/.test(combined)) return 'MULTI_ZONE';
  return 'MULTI_ZONE';
}

/** Phần đầu thư của nhà cung cấp: tên công ty, địa chỉ, điện thoại. */
export function isLetterhead(val: string): boolean {
  const clean = val.normalize('NFC').replace(/^[\s\u200b]+/, '');
  return /^(?:công\s*ty|cty)(?![\p{L}])/iu.test(clean) || /^(?:đc|địa chỉ|trụ sở|tổng đài)/i.test(clean) || isContactOrBannerNoise(clean) && !/^giá\s/i.test(clean);
}

export function isContactOrBannerNoise(val: string): boolean {
  const clean = val.trim();
  return (
    /^(đc|địa chỉ|addr|dt|đt|tel|hotline|email|e-mail|web|website|http|saigon postel|sglobal|logistics worldwide|=dispimg|\*?\s*note:|\*\*\s*chưa bao gồm|trung tâm gửi hàng)/i.test(
      clean,
    ) ||
    /^giá\s+(cước|dhl|ups|fedex)/i.test(clean) ||
    /\bmiễn phí\b.*\b(vsvx|dân cư)\b/i.test(clean) ||
    // dòng liên hệ như "FULL CONT LH : 0966.89.29.49" không phải tên cột giá
    /\bLH\s*:/i.test(clean) ||
    /\b0\d{2,3}[.\s]\d{2,3}[.\s]\d{2,4}\b/.test(clean)
  );
}
