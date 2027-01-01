/**
 * Phụ phí nhiều bậc: engine tính theo số trong tiersJson, không theo surchargeAmount.
 * Sửa một số đơn cho loại này sẽ không có tác dụng, nên phải sửa đúng từng bậc.
 */

export interface TierAmountEdits {
  weight?: number[];
  item?: number[];
  range_min?: number;
  range_max?: number;
  extra_per_piece?: number;
}

interface StoredTiers {
  weightTiers?: Array<{ amount: number }>;
  itemTiers?: Array<{ amount: number }>;
  rangeMin?: number;
  rangeMax?: number;
  extraPerPiece?: { amount: number };
  requiresItemCount?: boolean;
}

function parseTiers(tiersJson: string | null | undefined): StoredTiers {
  if (!tiersJson) return {};
  try {
    return (JSON.parse(tiersJson) as StoredTiers) || {};
  } catch {
    return {};
  }
}

/** true khi số tiền thực dùng để tính nằm trong các bậc / khoảng giá. */
export function hasPricedTiers(tiersJson: string | null | undefined): boolean {
  const tiers = parseTiers(tiersJson);
  return Boolean(tiers.weightTiers?.length || tiers.itemTiers?.length || tiers.rangeMax);
}

/** Có phần tính ngoài một số tiền đơn (bậc, khoảng giá, cộng thêm theo món, bắt buộc số món): phí bắt buộc bỏ qua phần này */
export function pricedBeyondAmount(tiersJson: string | null | undefined): boolean {
  const tiers = parseTiers(tiersJson);
  return hasPricedTiers(tiersJson) || Boolean(tiers.rangeMin || tiers.extraPerPiece || tiers.requiresItemCount);
}

/** Trả về tiersJson mới và số đại diện; ném Error nếu dữ liệu sửa không khớp cấu trúc đang có. */
/** Trần số tiền người duyệt nhập tay (giá cước, phụ phí, từng bậc): chặn số gõ nhầm */
export const MAX_MONEY = 1e10;

export function applyTierAmounts(
  tiersJson: string | null | undefined,
  edits: TierAmountEdits,
): { tiersJson: string; representativeAmount: number | null } {
  const tiers = parseTiers(tiersJson);
  const check = (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_MONEY) {
      throw new Error('Số tiền của bậc không hợp lệ.');
    }
    return value;
  };
  const applyList = (list: Array<{ amount: number }> | undefined, values: number[] | undefined, label: string) => {
    if (values === undefined) return;
    if (!Array.isArray(values) || !list || values.length !== list.length) {
      throw new Error(`Số bậc ${label} gửi lên không khớp với quy tắc.`);
    }
    values.forEach((value, i) => {
      list[i].amount = check(value);
    });
  };

  applyList(tiers.weightTiers, edits.weight, 'theo cân');
  applyList(tiers.itemTiers, edits.item, 'theo số món');
  for (const [key, value] of [['rangeMin', edits.range_min], ['rangeMax', edits.range_max]] as const) {
    if (value === undefined) continue;
    if (tiers[key] === undefined) throw new Error('Quy tắc này không có khoảng giá.');
    tiers[key] = check(value);
  }
  if (edits.extra_per_piece !== undefined) {
    if (!tiers.extraPerPiece) throw new Error('Quy tắc này không có phí cộng thêm theo món.');
    tiers.extraPerPiece.amount = check(edits.extra_per_piece);
  }
  if (tiers.rangeMin !== undefined && tiers.rangeMax !== undefined && tiers.rangeMin > tiers.rangeMax) {
    throw new Error('Cận dưới lớn hơn cận trên.');
  }

  return {
    tiersJson: JSON.stringify(tiers),
    representativeAmount:
      tiers.weightTiers?.[0]?.amount ?? tiers.itemTiers?.[0]?.amount ?? tiers.rangeMax ?? null,
  };
}
