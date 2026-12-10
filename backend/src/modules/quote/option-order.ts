/**
 * Thứ tự và cách cắt danh sách phương án. Số tiền khác đơn vị không so với nhau.
 */
interface RankedOption {
  partner_id: string;
  currency: string;
  is_quotable: boolean;
  level3_final_allin: number | null;
  level1_raw_rate: number;
}

/** Báo được trước; VND trước, ngoại tệ gom theo từng loại; trong cùng loại tiền thì rẻ trước. */
export function compareOptions(a: RankedOption, b: RankedOption): number {
  if (a.is_quotable !== b.is_quotable) return a.is_quotable ? -1 : 1;
  if (a.currency !== b.currency) {
    if (a.currency === 'VND' || b.currency === 'VND') return a.currency === 'VND' ? -1 : 1;
    return a.currency.localeCompare(b.currency);
  }
  return (a.level3_final_allin ?? a.level1_raw_rate) - (b.level3_final_allin ?? b.level1_raw_rate);
}

/**
 * Lấy `limit` phương án đầu của MỖI loại tiền, để giá ngoại tệ không bị giá VND đẩy mất khỏi kết quả.
 * `sorted` phải đã xếp theo compareOptions.
 */
export function topPerCurrency<T extends RankedOption>(sorted: T[], limit: number, onePerPartner: boolean): T[] {
  const seenPartners = new Set<string>();
  const taken = new Map<string, number>();
  return sorted.filter((option) => {
    const partnerKey = `${option.currency}::${option.partner_id}`;
    if (onePerPartner && seenPartners.has(partnerKey)) return false;
    seenPartners.add(partnerKey);
    const count = taken.get(option.currency) ?? 0;
    if (count >= limit) return false;
    taken.set(option.currency, count + 1);
    return true;
  });
}
