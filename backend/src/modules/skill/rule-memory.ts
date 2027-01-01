/**
 * Nhận ra "đúng khoản phí đã duyệt lần trước" bằng nội dung trong file, không bằng tên AI đặt.
 * Câu chữ, số tiền, đơn vị hay danh sách mã đổi dù một chút thì khóa khác đi và phải duyệt lại.
 */
import { createHash } from 'crypto';

export interface MemorableRule {
  ruleCategory: string;
  targetRegion: string;
  sourceSheetName?: string | null;
  commodityCode?: string | null;
  commodityNameVi?: string | null;
  surchargeAmount: number;
  surchargeUnit: string;
  currency?: string | null;
  minSurchargeAmount?: number | null;
  tiersJson?: string | null;
  notes?: string | null;
  zipcodePattern?: string | null;
  zoneType?: string | null;
}

const clean = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/** Bỏ phần hệ thống tự thêm vào ghi chú, giữ lại đúng câu của file. */
function fileText(notes: string): string {
  return clean(
    notes
      .replace(/^\s*Ô\s+[A-Z]+\d+\s*:/i, '')
      .replace(/\[(?:Lần trước|Áp từ)[^\]]*\]/g, '')
      .replace(/⚠.*$/s, ''),
  );
}

const money = (rule: MemorableRule) => [
  rule.surchargeAmount,
  rule.surchargeUnit,
  (rule.currency || 'VND').toUpperCase(),
  rule.minSurchargeAmount ?? null,
  rule.tiersJson || null,
];

/**
 * Phí ảnh người duyệt đã đổi thành "cộng mọi lô" (N64) vẫn được đọc ra là loại hàng ở file sau:
 * nhớ theo loại lúc đọc để hai lần là cùng một khoản (giống lúc đọc lại file).
 */
export const memoryCategory = (rule: Pick<MemorableRule, 'ruleCategory' | 'commodityCode'>) =>
  rule.ruleCategory === 'MANDATORY_FEE' && rule.commodityCode?.startsWith('IMG_') ? 'COMMODITY' : rule.ruleCategory;

/** null = không đủ căn cứ để nhớ (mã ZIP lẻ, câu do AI viết, không có câu gốc). */
export function ruleMemoryKey(rule: MemorableRule): string | null {
  if (rule.ruleCategory === 'REMOTE_ZIPCODE' || rule.ruleCategory === 'ZIP_ZONE_MAP') return null;
  const notes = rule.notes || '';
  if (notes.includes('[AI Đọc Sheet')) return null;
  const text = fileText(notes);
  if (!text) return null;
  // Mục lập từ câu có số tiền: tên (nếu có) là do AI đặt nên không tính vào khóa
  const name = rule.commodityCode?.startsWith('LINE_') ? '' : clean(rule.commodityNameVi || '');
  return JSON.stringify(['TEXT', clean(rule.sourceSheetName || ''), memoryCategory(rule), rule.targetRegion, name, text, ...money(rule)]);
}

export const remoteGroupId = (rule: MemorableRule) =>
  [clean(rule.sourceSheetName || ''), rule.zoneType || 'REMOTE'].join('|');

/** Một khóa cho cả nhóm vùng xa: đổi mức phí hay thêm bớt một mã đều thành nhóm mới. */
export function remoteGroupKeys<R extends MemorableRule>(rules: R[]): Map<string, { key: string; rules: R[] }> {
  const groups = new Map<string, R[]>();
  for (const rule of rules) {
    if (rule.ruleCategory !== 'REMOTE_ZIPCODE' || !rule.zipcodePattern) continue;
    const id = remoteGroupId(rule);
    const list = groups.get(id);
    if (list) list.push(rule);
    else groups.set(id, [rule]);
  }
  return new Map(
    Array.from(groups, ([id, list]) => {
      const rows = list.map((r) => JSON.stringify([r.targetRegion, r.zipcodePattern, ...money(r)])).sort();
      const digest = createHash('sha256').update(rows.join('\n')).digest('hex');
      return [id, { key: JSON.stringify(['REMOTE', id, digest]), rules: list }];
    }),
  );
}
