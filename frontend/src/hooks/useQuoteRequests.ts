'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { PublicQuoteData } from '@/components/features/PublicQuote';

export type RequestStatus = 'OPEN' | 'QUOTED' | 'CLOSED';

/** Yêu cầu báo giá khách gửi từ cổng khách */
export interface QuoteRequest {
  id: string;
  code: string;
  customer_id: string;
  customer_name: string | null;
  customer_code: string | null;
  created_by: string;
  country: string;
  destination_zip: string | null;
  weight_kg: number;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  package_count: number | null;
  goods: string | null;
  note: string | null;
  status: RequestStatus;
  snapshot_code: string | null;
  handled_by: string | null;
  handled_at: string | null;
  close_reason: string | null;
  created_at: string;
}

export interface NewQuoteRequest {
  country: string;
  destination_zip?: string;
  weight_kg: number;
  length_cm?: number;
  width_cm?: number;
  height_cm?: number;
  package_count?: number;
  goods?: string;
  note?: string;
}

export const requestsKey = ['quote-requests'] as const;

/** Hộp yêu cầu của nhân viên; Sales chỉ nhận yêu cầu của khách mình */
export function useQuoteRequests(status: RequestStatus | 'ALL', enabled = true) {
  return useQuery({
    queryKey: [...requestsKey, status] as const,
    queryFn: ({ signal }) => fetchApi<QuoteRequest[]>(`/api/v1/quote-requests?status=${status}`, { signal }),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useCloseQuoteRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      fetchApi<QuoteRequest>(`/api/v1/quote-requests/${encodeURIComponent(id)}/close`, { method: 'POST', body: JSON.stringify({ reason }) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: requestsKey });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

/** Cổng khách */
export interface PortalSummary {
  customer: { name: string; code: string; active: boolean };
  sales_name: string | null;
  requests: QuoteRequest[];
}

const portalKey = ['portal'] as const;

export function usePortalSummary() {
  return useQuery({
    queryKey: portalKey,
    queryFn: ({ signal }) => fetchApi<PortalSummary>('/api/v1/portal/summary', { signal }),
    refetchInterval: 60_000,
  });
}

export function useSendQuoteRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: NewQuoteRequest) => fetchApi<QuoteRequest>('/api/v1/portal/requests', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: portalKey }),
  });
}

export function usePortalQuote(code: string | null) {
  return useQuery({
    queryKey: [...portalKey, 'quote', code ?? ''] as const,
    queryFn: ({ signal }) => fetchApi<PublicQuoteData>(`/api/v1/portal/quotes/${encodeURIComponent(code ?? '')}`, { signal }),
    enabled: Boolean(code),
  });
}
