'use client';

/** Phụ phí nhiên liệu */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { FuelSurchargeRuleItem } from '@/types/pricing';

export function useFuelSurcharges(partnerId = '') {
  return useQuery({
    queryKey: ['fuel-surcharges', partnerId] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (partnerId.trim()) params.set('partner_id', partnerId.trim());
      return fetchApi<FuelSurchargeRuleItem[]>(
        `/api/v1/catalog/surcharges/fuel?${params.toString()}`,
        { signal },
      );
    },
  });
}

export function useCreateFuelSurchargeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      partner_id: string;
      account_code?: string;
      service_code?: string;
      target_region: string;
      surcharge_amount: number;
      combination_mode: 'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE';
      effective_from?: string;
      effective_to?: string;
      confirmation_channel: 'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE';
      confirmation_ref: string;
      evidence_notes?: string;
    }) =>
      fetchApi<{ id: string; version: number; rule_status: string; message: string }>(
        '/api/v1/catalog/surcharges/fuel',
        { method: 'POST', body: JSON.stringify(payload) },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['fuel-surcharges'] });
    },
  });
}

export function useFuelSurchargeActionMutation(action: 'approve' | 'activate' | 'hold') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchApi<{ id: string; rule_status: string; message: string }>(
        `/api/v1/catalog/surcharges/fuel/${id}/${action}`,
        { method: 'POST', body: JSON.stringify({}) },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['fuel-surcharges'] });
    },
  });
}
