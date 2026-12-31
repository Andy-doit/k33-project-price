import { parseMoney } from '@/lib/money';

/** Phí nhập tay gửi lên máy chủ (tiền đồng, trước VAT) */
export interface ManualFee {
  name: string;
  amount: number;
  unit: 'PER_SHIPMENT' | 'PER_KG';
  /** PASS_THROUGH: giữ nguyên số (chi hộ); WITH_MARKUP: cộng lời như cước */
  markup: 'PASS_THROUGH' | 'WITH_MARKUP';
  /** Nguồn / ghi chú: ai báo, báo qua đâu, ngày nào. Chỉ người nội bộ thấy */
  note?: string;
}

/** Một dòng đang gõ trên màn hình: số tiền còn là chữ */
export interface ManualFeeRow {
  key: string;
  name: string;
  amount: string;
  unit: ManualFee['unit'];
  markup: ManualFee['markup'];
  note: string;
}

export const MAX_MANUAL_FEES = 10;
export const MANUAL_FEE_NAME_MAX = 80;
export const MANUAL_FEE_NOTE_MAX = 120;

let seq = 0;
/** Mặc định: theo lô, giữ nguyên số (chi hộ) — chủ dự án chốt 30/12, chờ bên K33 xác nhận */
export function emptyManualFee(): ManualFeeRow {
  seq += 1;
  return { key: `fee-${seq}`, name: '', amount: '', unit: 'PER_SHIPMENT', markup: 'PASS_THROUGH', note: '' };
}

/** Bỏ dòng trống hẳn; dòng gõ dở (thiếu tên hoặc số tiền sai) thì báo lỗi, không lặng lẽ bỏ qua */
export function readManualFees(rows: ManualFeeRow[]): { fees: ManualFee[]; error: string | null } {
  const filled = rows.filter((r) => r.name.trim() || r.amount.trim() || r.note.trim());
  if (filled.length > MAX_MANUAL_FEES) return { fees: [], error: `Tối đa ${MAX_MANUAL_FEES} dòng phí nhập tay.` };
  const fees: ManualFee[] = [];
  for (let i = 0; i < filled.length; i += 1) {
    const row = filled[i];
    const name = row.name.trim().replace(/\s+/g, ' ');
    const label = `Phí nhập tay dòng ${i + 1}`;
    if (!name) return { fees: [], error: `${label}: gõ tên phí (VD: Phí Trucking).` };
    if (name.length > MANUAL_FEE_NAME_MAX) return { fees: [], error: `${label}: tên phí tối đa ${MANUAL_FEE_NAME_MAX} ký tự.` };
    const amount = parseMoney(row.amount);
    if (!Number.isFinite(amount) || amount < 1) {
      return { fees: [], error: `${label} (${name}): số tiền phải là số đồng lớn hơn 0, VD: 500.000.` };
    }
    const note = row.note.trim().replace(/\s+/g, ' ');
    if (note.length > MANUAL_FEE_NOTE_MAX) return { fees: [], error: `${label} (${name}): nguồn / ghi chú tối đa ${MANUAL_FEE_NOTE_MAX} ký tự.` };
    fees.push({ name, amount: Math.round(amount), unit: row.unit, markup: row.markup, ...(note ? { note } : {}) });
  }
  return { fees, error: null };
}
