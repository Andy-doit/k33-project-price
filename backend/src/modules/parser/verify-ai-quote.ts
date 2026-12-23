/**
 * AI khẳng định VAT / PPXD phải kèm trích dẫn: trích dẫn có nguyên văn trong sheet
 * và chính trích dẫn đó phải khớp mẫu chứng minh. Thiếu một trong hai thì bỏ.
 */
export function verifyAiQuote(
  sheetText: string,
  quote: string | null | undefined,
  requiredPattern: RegExp,
): boolean {
  const normalize = (value: string) => value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const sheet = normalize(sheetText || '');
  const cleaned = normalize(quote || '')
    .replace(/^[a-z]{1,2}\d+\s*[:=]\s*/, '')
    .replace(/^["'“”]+|["'“”.]+$/g, '')
    .trim();
  if (!sheet || cleaned.length < 6) return false;
  // AI có thể rút gọn bằng "...": mọi đoạn còn lại đều phải có thật
  const parts = cleaned.split(/\.{3}|…/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || !parts.every((p) => sheet.includes(p))) return false;
  return requiredPattern.test(cleaned);
}

/**
 * Mức % AI đưa ra chỉ được dùng khi câu trích (đã đối chiếu có thật) ghi đúng số đó kèm "%",
 * và câu không chia nhánh kiểu "chưa gồm VAT nếu lấy, hoặc … 0%" (mức tùy bên mua).
 */
export function quoteStatesPercent(quote: string | null | undefined, percent: number | null | undefined): boolean {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return false;
  const text = (quote || '').normalize('NFC');
  if (/nếu\s*lấ[yt]/iu.test(text) && /(?<![\p{L}])hoặc(?![\p{L}])/iu.test(text)) return false;
  for (const m of text.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*%/g)) {
    if (parseFloat(m[1].replace(',', '.')) === percent) return true;
  }
  return false;
}
