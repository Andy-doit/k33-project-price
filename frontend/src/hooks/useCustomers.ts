'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';

/** Khách hàng như máy chủ trả: Sales chỉ nhận khách mình phụ trách */
export interface Customer {
  id: string;
  code: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  sales_user_id: string | null;
  sales_name: string | null;
  active: boolean;
  created_at: string;
}

export interface CustomerFields {
  code?: string;
  name?: string;
  contact_name?: string;
  phone?: string;
  email?: string;
  note?: string;
  sales_user_id?: string | null;
  active?: boolean;
}

export const customersKey = ['customers'] as const;

export function useCustomers(includeInactive = false) {
  return useQuery({
    queryKey: [...customersKey, includeInactive ? 'all' : 'active'] as const,
    queryFn: ({ signal }) => fetchApi<Customer[]>(`/api/v1/customers${includeInactive ? '?include_inactive=1' : ''}`, { signal }),
    staleTime: 60_000,
  });
}

export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CustomerFields) => fetchApi<Customer>('/api/v1/customers', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: customersKey }),
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: CustomerFields & { id: string }) =>
      fetchApi<Customer>(`/api/v1/customers/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: customersKey }),
  });
}
