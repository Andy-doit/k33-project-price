'use client';

/** Tính giá, so sánh giá, lịch sử báo giá */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { QuoteResult, CompareQuotesResponse, QuoteSnapshotItem, SmartQueryResponse } from '@/types/pricing';
import type { ManualFee } from '@/lib/manual-fees';

export function useSimulateQuoteMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      /** Người xem được giá vốn gửi mã dịch vụ + tuyến; người không xem được gửi option_ref từ kết quả so sánh */
      service_code?: string;
      region?: string;
      option_ref?: string;
      /** Khách nhận báo giá; bỏ trống = khách lẻ */
      customer_id?: string;
      /** Phiếu trả lời yêu cầu báo giá nào của khách */
      request_id?: string;
      weight_kg: number;
      length_cm?: number;
      width_cm?: number;
      height_cm?: number;
      commodity_code?: string;
      commodity_key?: string;
      item_count?: number;
      package_count?: number;
      destination_zip?: string;
      require_vat: boolean;
      ship_date?: string;
      country?: string;
      batch_id?: string;
      cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';
      markup_percent?: number;
      /** Phí nhập tay (chỉ Quản trị, Ops) */
      manual_fees?: ManualFee[];
    }) =>
      fetchApi<QuoteResult>('/api/v1/quotes/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['quote-snapshots'] });
    },
  });
}

export function useSmartQueryQuotesMutation() {
  return useMutation({
    mutationFn: (payload: {
      query: string;
      weight_kg?: number;
      require_vat?: boolean;
      markup_percent?: number;
      ship_date?: string;
    }) =>
      fetchApi<SmartQueryResponse>('/api/v1/quotes/smart-query', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });
}

export function useQuoteSnapshots(search: string, customerId = '') {
  return useQuery({
    queryKey: ['quote-snapshots', search, customerId] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (customerId) params.set('customer_id', customerId);
      return fetchApi<QuoteSnapshotItem[]>(`/api/v1/quotes/snapshots?${params.toString()}`, { signal });
    },
  });
}

export function useCompareQuotesMutation() {
  return useMutation({
    mutationFn: (payload: {
      region: string;
      customer_id?: string;
      country?: string;
      weight_kg: number;
      length_cm?: number;
      width_cm?: number;
      height_cm?: number;
      commodity_code?: string;
      /** goods_key của loại hàng đã chọn */
      commodity_key?: string;
      item_count?: number;
      package_count?: number;
      destination_zip?: string;
      require_vat: boolean;
      ship_date?: string;
      batch_id?: string;
      cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';
      markup_percent?: number;
      /** Phí nhập tay (chỉ Quản trị, Ops) */
      manual_fees?: ManualFee[];
    }) =>
      fetchApi<CompareQuotesResponse>('/api/v1/quotes/compare', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });
}
