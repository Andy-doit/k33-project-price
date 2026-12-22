'use client';

/** Vùng báo giá và mức lời */
import { useQuery } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';

/** Tuyến đang có giá (không kèm giá), cho ô chọn tuyến ở màn so sánh */
export function useQuoteRegions() {
  return useQuery({
    queryKey: ['quotes', 'regions'] as const,
    queryFn: ({ signal }) => fetchApi<string[]>('/api/v1/quotes/regions', { signal }),
  });
}

export interface PricingPolicyTier {
  id: string;
  customer_id: string | null;
  region: string | null;
  markup_percent: number;
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

export const pricingPolicyKey = ['pricing-policies'] as const;

/** Mức lời theo chính sách (khách + tuyến → khách → tuyến → mặc định) */
export function usePricingPolicies() {
  return useQuery({
    queryKey: pricingPolicyKey,
    queryFn: ({ signal }) => fetchApi<PricingPolicyTier[]>('/api/v1/pricing-policies', { signal }),
  });
}

/** Mức lời chính sách cho một tuyến (chưa có khách); null = chưa đặt */
export function policyPercentFor(tiers: PricingPolicyTier[] | undefined, region: string | null, customerId: string | null = null): number | null {
  if (!tiers) return null;
  const r = region && region !== 'ALL' ? region : null;
  const find = (c: string | null, reg: string | null) => tiers.find((t) => t.customer_id === c && t.region === reg)?.markup_percent;
  return (customerId && r ? find(customerId, r) : undefined) ?? (customerId ? find(customerId, null) : undefined) ?? (r ? find(null, r) : undefined) ?? find(null, null) ?? null;
}
