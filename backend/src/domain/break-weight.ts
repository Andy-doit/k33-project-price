import type { CandidateItemModel } from './models';

/**
 * Nặng hơn mà rẻ hơn: khách 30 kg tính theo nấc 2–30 kg đắt hơn tính tròn 31 kg ở nấc trên.
 * Hệ thống KHÔNG tự đổi giá (đại lý có thể vẫn thu K33 theo đúng nấc); chỉ đưa con số để sales quyết.
 */
export interface BreakWeightHint {
  weightKg: number;
  rawAmount: number;
  rate: CandidateItemModel;
}

function rawAt(rate: CandidateItemModel, weight: number, rates: CandidateItemModel[]): number | null {
  const billable = Math.max(weight, rate.minBillableWeight || 0);
  if (rate.rateUnit === 'PER_KG') return rate.baseRate * billable;
  if (rate.rateUnit === 'PER_SHIPMENT') return rate.baseRate;
  if (rate.rateUnit === 'PER_STEP') {
    const size = rate.weightStep || 0.5;
    const first = rates.find((r) => r.rateUnit === 'PER_SHIPMENT' && Math.abs(r.weightTo + size - rate.weightFrom) < 1e-9);
    if (!first) return null;
    return first.baseRate + rate.baseRate * Math.round((billable - first.weightTo) / size);
  }
  return null;
}

export function cheaperNextBand(
  selected: CandidateItemModel,
  chargeableKg: number,
  currentRaw: number,
  rates: CandidateItemModel[],
): BreakWeightHint | null {
  const next = rates
    .filter((r) => r !== selected && r.rateUnit !== 'PER_CBM' && r.weightFrom > chargeableKg && r.baseRate > 0)
    .sort((a, b) => a.weightFrom - b.weightFrom)[0];
  if (!next) return null;
  const raw = rawAt(next, next.weightFrom, rates);
  if (raw === null || !(raw < currentRaw)) return null;
  return { weightKg: next.weightFrom, rawAmount: raw, rate: next };
}
