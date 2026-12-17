import type { RemoteZipcodeModel } from './models';

/** Người duyệt chốt: ZIP nằm trong nhiều nhóm vùng xa thì tính mức cao hơn, ghi là giá tạm. */
export const MAX_PROVISIONAL = 'MAX_PROVISIONAL';

/**
 * Mức phí cao nhất khi một ZIP khớp nhiều dòng vùng xa và mọi dòng đều đã được chốt "lấy mức cao hơn".
 * Khác đơn vị (theo kg / theo lô) hoặc khác loại tiền thì không so được, trả về undefined để vẫn khóa.
 */
export function provisionalHigherFee(matches: RemoteZipcodeModel[]): RemoteZipcodeModel | undefined {
  if (matches.length < 2 || !matches.every((m) => m.combinationMode === MAX_PROVISIONAL && m.surchargeAmount > 0)) {
    return undefined;
  }
  const [first] = matches;
  const comparable = matches.every(
    (m) => (m.surchargeUnit || '') === (first.surchargeUnit || '') && (m.currency || 'VND') === (first.currency || 'VND'),
  );
  if (!comparable) return undefined;
  return matches.reduce((max, m) => (m.surchargeAmount > max.surchargeAmount ? m : max));
}
