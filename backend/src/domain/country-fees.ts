import { namesCountry } from './country-zone-match';
import { europeanNames } from './europe';

/** Một dòng của bảng phí theo nước trong file: số tiền/kg, chưa cộng vào giá */
export interface CountryFee {
  country: string;
  perKg: number;
  /** Cột "ALL IN" đứng cạnh, nếu bảng có */
  allInPerKg?: number;
  cell: string;
}

export function countryFeesOf(tiersJson: string | null | undefined): CountryFee[] {
  if (!tiersJson) return [];
  try {
    const parsed = JSON.parse(tiersJson) as { countryFees?: CountryFee[] };
    return Array.isArray(parsed.countryFees) ? parsed.countryFees : [];
  } catch {
    return [];
  }
}

const money = (value: number) => Math.round(value).toLocaleString('vi-VN');

/** Câu nêu mức phí file ghi cho đúng nước nhận; không có nước đó thì rỗng */
export function countryFeeNote(tiersJson: string | null | undefined, country: string | undefined): string {
  if (!country?.trim()) return '';
  const names = europeanNames(country) ?? [country.trim()];
  const hits = countryFeesOf(tiersJson).filter((fee) => names.some((name) => namesCountry(fee.country, name)));
  const lines = [...new Set(hits.map((fee) =>
    `${fee.country}: ${money(fee.perKg)}/kg${fee.allInPerKg ? ` (ALL IN ${money(fee.allInPerKg)}/kg)` : ''} ở ô ${fee.cell}`,
  ))].slice(0, 4);
  return lines.length ? ` File ghi ${lines.join('; ')}.` : '';
}
