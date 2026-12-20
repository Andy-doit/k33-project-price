'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';

/** Việc cần để ý, máy chủ tính trực tiếp từ dữ liệu mỗi lần hỏi */
export interface AppNotification {
  id: string;
  level: 'danger' | 'warn' | 'info';
  title: string;
  detail: string;
  nav: 'assistant' | 'rates' | 'compare' | 'requests';
  batch_id: string | null;
}

export function useNotifications() {
  return useQuery({
    queryKey: ['notifications'] as const,
    queryFn: ({ signal }) => fetchApi<AppNotification[]>('/api/v1/notifications', { signal }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

/** Thông tin công ty in trên phiếu báo giá. Ô rỗng thì phiếu không in ô đó. */
export interface QuoteDocumentSettings {
  company_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  tax_code: string;
  logo_data_url: string;
  terms: string;
}

const quoteDocumentKey = ['settings', 'quote-document'] as const;

export function useQuoteDocument() {
  return useQuery({
    queryKey: quoteDocumentKey,
    queryFn: ({ signal }) => fetchApi<QuoteDocumentSettings>('/api/v1/settings/quote-document', { signal }),
    staleTime: 5 * 60_000,
  });
}

export function useSaveQuoteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<QuoteDocumentSettings>) =>
      fetchApi<QuoteDocumentSettings>('/api/v1/settings/quote-document', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: (saved) => queryClient.setQueryData(quoteDocumentKey, saved),
  });
}

/** Link xem phiếu gửi khách. Token chỉ có lúc vừa tạo; danh sách không trả lại token. */
export interface QuoteShare {
  id: string;
  snapshot_code: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  revoked: boolean;
  view_count: number;
  last_viewed_at: string | null;
}

const sharesKey = (code: string) => ['quote-shares', code] as const;

export function useQuoteShares(code: string | null) {
  return useQuery({
    queryKey: sharesKey(code ?? ''),
    queryFn: ({ signal }) => fetchApi<QuoteShare[]>(`/api/v1/quotes/snapshots/${encodeURIComponent(code ?? '')}/shares`, { signal }),
    enabled: Boolean(code),
  });
}

export function useCreateQuoteShare() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      fetchApi<QuoteShare & { token: string }>(`/api/v1/quotes/snapshots/${encodeURIComponent(code)}/shares`, { method: 'POST' }),
    onSuccess: (s) => void queryClient.invalidateQueries({ queryKey: sharesKey(s.snapshot_code) }),
  });
}

export function useRevokeQuoteShare() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi<QuoteShare>(`/api/v1/quotes/shares/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),
    onSuccess: (s) => void queryClient.invalidateQueries({ queryKey: sharesKey(s.snapshot_code) }),
  });
}
