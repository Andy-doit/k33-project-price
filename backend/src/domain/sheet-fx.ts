/**
 * Tỷ giá cố định ghi trên một sheet ("Tỷ Giá Cố Định : 18.500vnd/Aud") thắng tỷ giá chung
 * khi báo giá cước của chính sheet đó. Không suy sang sheet khác hay bảng khác.
 */

interface FixedFxHint {
  sheetName: string;
  cellAddress: string;
  rateValue: number;
  inferredCurrency: string | null;
}

export interface SheetFxResult {
  rates: Record<string, number>;
  assumptions: Array<{ code: string; messageVi: string; priceImpact: 'NEUTRAL'; sourceRef: string }>;
}

export function applySheetFixedFx(
  base: Record<string, number>,
  parserMetaJson: string | null | undefined,
  sheetName: string,
): SheetFxResult {
  const result: SheetFxResult = { rates: { ...base }, assumptions: [] };
  if (!parserMetaJson?.startsWith('{')) return result;
  let hints: FixedFxHint[] = [];
  try {
    hints = (JSON.parse(parserMetaJson) as { fixedFxHints?: FixedFxHint[] }).fixedFxHints || [];
  } catch {
    return result;
  }

  const target = sheetName.trim().toLowerCase();
  const byCurrency = new Map<string, FixedFxHint[]>();
  for (const hint of hints) {
    if (!hint.inferredCurrency || !(hint.rateValue > 0) || hint.sheetName.trim().toLowerCase() !== target) continue;
    byCurrency.set(hint.inferredCurrency, [...(byCurrency.get(hint.inferredCurrency) || []), hint]);
  }
  for (const [currency, found] of byCurrency) {
    // Sheet ghi hai số khác nhau cho cùng đồng tiền thì không tự chọn
    if (new Set(found.map((h) => h.rateValue)).size !== 1) continue;
    const [hint] = found;
    result.rates[currency] = hint.rateValue;
    result.assumptions.push({
      code: 'FILE_FIXED_FX',
      messageVi: `Quy đổi ${currency} theo tỷ giá ghi trong file: ${hint.rateValue.toLocaleString('vi-VN')} đ.`,
      priceImpact: 'NEUTRAL',
      sourceRef: `Ô ${hint.cellAddress} · Sheet ${hint.sheetName}`,
    });
  }
  return result;
}
