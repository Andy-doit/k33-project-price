/**
 * Tỷ giá gõ tay cho câu "Ops chốt tỷ giá nào": "USD 25.400", "1 EUR = 27.100,5", "25400" (khi chỉ thiếu một ngoại tệ).
 * Chỉ nhận ngoại tệ câu hỏi đang hỏi; đọc không chắc thì trả null để câu trả lời đi đường khác, không đoán.
 */

/** "25.400" / "25,400" là hàng nghìn; "25400,5" / "25400.5" là phần lẻ */
export function parseVnNumber(raw: string): number | null {
  const t = raw.trim();
  let n: number;
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) n = Number(t.replace(/[.,]/g, ''));
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t)) n = Number(t.replace(/\./g, '').replace(',', '.'));
  else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t)) n = Number(t.replace(/,/g, ''));
  else if (/^\d+([.,]\d+)?$/.test(t)) n = Number(t.replace(',', '.'));
  else return null;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Mã ngoại tệ hay gặp: chữ ba ký tự khác (vd "CHO") không phải tiền */
const KNOWN_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'RMB', 'AUD', 'CAD', 'SGD', 'HKD', 'KRW', 'THB', 'TWD', 'CHF', 'NZD', 'MYR'];

/** asked: danh sách ngoại tệ câu hỏi ghi ở ô tham chiếu, vd "USD, EUR" */
export function parseFxText(text: string, asked: string): Record<string, number> | null {
  const wanted = (asked.toUpperCase().match(/\b[A-Z]{3}\b/g) ?? []).filter((c) => c !== 'VND');
  if (wanted.length === 0) return null;
  const upper = text.toUpperCase();
  const rates: Record<string, number> = {};
  // "USD 25.400", "USD = 25.400", "1 USD = 25.400 VND", "USD: 25400"
  const pair = /(?:\b1\s*)?\b([A-Z]{3})\b\s*[=:]?\s*(\d[\d.,]*)/g;
  for (const m of upper.matchAll(pair)) {
    const cur = m[1];
    if (!wanted.includes(cur)) continue;
    const value = parseVnNumber(m[2].replace(/[.,]$/, ''));
    if (value === null) return null;
    if (rates[cur] !== undefined && rates[cur] !== value) return null;
    rates[cur] = value;
  }
  // Câu nhắc ngoại tệ khác ("JPY 170") thì không gán số đó cho ngoại tệ đang hỏi
  const others = (upper.match(/\b[A-Z]{3}\b/g) ?? []).filter((c) => KNOWN_CURRENCIES.includes(c) && !wanted.includes(c));
  if (Object.keys(rates).length === 0 && wanted.length === 1 && others.length === 0) {
    // Chỉ thiếu một ngoại tệ và câu chỉ có đúng một con số
    const numbers = upper.match(/\d[\d.,]*/g) ?? [];
    if (numbers.length !== 1) return null;
    const value = parseVnNumber(numbers[0].replace(/[.,]$/, ''));
    if (value === null) return null;
    rates[wanted[0]] = value;
  }
  return Object.keys(rates).length > 0 ? rates : null;
}
