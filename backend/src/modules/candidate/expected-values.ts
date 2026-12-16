import { ConflictException } from '@nestjs/common';

/**
 * Chống ghi đè khi hai người cùng sửa một dòng cước.
 * Màn hình gửi kèm giá trị người sửa đang nhìn thấy; nếu trên máy chủ đã khác thì không lưu.
 */
export interface ExpectedItemValues {
  base_rate?: number | null;
  fuel_status?: string | null;
  fuel_rate_percent?: number | null;
  vat_status?: string | null;
  vat_rate_percent?: number | null;
}

export interface CurrentItemValues {
  id: string;
  baseRate: number;
  fuelStatus: string;
  fuelRatePercent: number | null;
  vatStatus: string | null;
  vatRatePercent: number | null;
  currency?: string | null;
}

export interface EditLogLike {
  itemId: string;
  editedBy: string;
  fieldName: string;
  editedAt: string;
}

type FieldKey = keyof ExpectedItemValues;

const FIELD_LABEL: Record<FieldKey, string> = {
  base_rate: 'Giá cước',
  fuel_status: 'Phụ phí xăng dầu',
  fuel_rate_percent: '% phụ phí xăng dầu',
  vat_status: 'VAT',
  vat_rate_percent: '% VAT',
};

const STATUS_LABEL: Record<string, string> = {
  INCLUDED: 'đã gồm',
  EXCL: 'chưa gồm',
  UNKNOWN: 'chưa rõ',
};

function currentOf(item: CurrentItemValues, key: FieldKey): number | string | null {
  switch (key) {
    case 'base_rate':
      return item.baseRate;
    case 'fuel_status':
      return item.fuelStatus;
    case 'fuel_rate_percent':
      return item.fuelRatePercent ?? null;
    case 'vat_status':
      return item.vatStatus || 'UNKNOWN';
    case 'vat_rate_percent':
      return item.vatRatePercent ?? null;
  }
}

function sameValue(a: number | string | null, b: number | string | null): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  return String(a) === String(b);
}

function showValue(key: FieldKey, value: number | string | null, currency?: string | null): string {
  if (value === null) return 'trống';
  if (key === 'fuel_status' || key === 'vat_status') return STATUS_LABEL[String(value)] ?? String(value);
  const n = Number(value).toLocaleString('vi-VN');
  if (key === 'base_rate') return currency && currency !== 'VND' ? `${n} ${currency}` : `${n} đ`;
  return `${n}%`;
}

/** "2026-12-16 04:05:00" hoặc "2026-12-16T04:05:00.000Z" (UTC) → "11:05 16/12" giờ Việt Nam */
export function vnShortTime(storedUtc: string): string {
  const iso = storedUtc.includes('T') ? storedUtc : storedUtc.replace(' ', 'T');
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return storedUtc;
  const vn = new Date(d.getTime() + 7 * 3600 * 1000).toISOString();
  return `${vn.slice(11, 16)} ${vn.slice(8, 10)}/${vn.slice(5, 7)}`;
}

/** Trường đầu tiên mà giá trị trên máy chủ khác giá trị người sửa đang thấy */
export function findChangedField(
  item: CurrentItemValues,
  expected: ExpectedItemValues | undefined | null,
): FieldKey | null {
  if (!expected) return null;
  for (const key of Object.keys(FIELD_LABEL) as FieldKey[]) {
    if (!(key in expected) || expected[key] === undefined) continue;
    const seen = key === 'vat_status' ? expected[key] || 'UNKNOWN' : expected[key] ?? null;
    if (!sameValue(currentOf(item, key), seen)) return key;
  }
  return null;
}

export function conflictMessage(
  item: CurrentItemValues,
  key: FieldKey,
  lastLog: EditLogLike | null,
  rowHint?: string,
): string {
  const who = lastLog ? `${lastLog.editedBy} sửa lúc ${vnShortTime(lastLog.editedAt)}` : 'người khác sửa';
  const where = rowHint ? ` (${rowHint})` : '';
  return (
    `${FIELD_LABEL[key]}${where} vừa được ${who}, giá trị mới: ${showValue(key, currentOf(item, key), item.currency)}. ` +
    'Chưa lưu thay đổi của bạn. Tải lại để xem trước khi sửa tiếp.'
  );
}

/**
 * Ném 409 nếu có dòng nào đã bị đổi so với giá trị người sửa đang thấy.
 * loadLastLog trả nhật ký sửa gần nhất của dòng đó (để báo tên người sửa).
 */
export async function assertUnchanged(
  items: CurrentItemValues[],
  expectedById: Record<string, ExpectedItemValues | undefined> | undefined | null,
  loadLastLog: (itemId: string, fieldName: string) => Promise<EditLogLike | null>,
  rowHint?: (item: CurrentItemValues) => string | undefined,
): Promise<void> {
  if (!expectedById) return;
  for (const item of items) {
    const key = findChangedField(item, expectedById[item.id]);
    if (!key) continue;
    const log = await loadLastLog(item.id, key);
    throw new ConflictException({
      statusCode: 409,
      code: 'EDIT_CONFLICT',
      message: conflictMessage(item, key, log, rowHint?.(item)),
    });
  }
}
