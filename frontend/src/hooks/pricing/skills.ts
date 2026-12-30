'use client';

/** Ghi nhớ theo đại lý và cột của sheet */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import { actorName } from '@/lib/assistant';
import type { PartnerSkillItem } from '@/types/pricing';
import { pricingKeys } from './keys';

export function useGeneratePartnerSkillMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, created_by = actorName(), activate = false }: { batchId: string; created_by?: string; activate?: boolean }) =>
      fetchApi<PartnerSkillItem>(`/api/v1/intake/batches/${batchId}/clarifications/generate-skill`, {
        method: 'POST',
        body: JSON.stringify({ created_by, ...(activate ? { activate: true } : {}) }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.skills() });
    },
  });
}

export function usePartnerSkills(partnerId = '') {
  return useQuery({
    queryKey: pricingKeys.skills(partnerId),
    queryFn: ({ signal }) =>
      fetchApi<PartnerSkillItem[]>(
        `/api/v1/skills${partnerId ? `?partner_id=${encodeURIComponent(partnerId)}` : ''}`,
        { signal },
      ),
  });
}

export function useUpdateSkillStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ skillId, status }: { skillId: string; status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED' }) =>
      fetchApi<PartnerSkillItem>(`/api/v1/skills/${skillId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.skills() });
    },
  });
}

export function useDeleteSkillMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (skillId: string) =>
      fetchApi<{ deleted: boolean; id: string }>(`/api/v1/skills/${skillId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.skills() });
    },
  });
}

/** Chữ tiêu đề gốc phía trên từng cột giá của một sheet (để cột hiện đúng nghĩa như trong file Excel). */
export function useSheetHeaders(batchId: string, sheetName: string, enabled: boolean) {
  return useQuery({
    queryKey: ['sheet-headers', batchId, sheetName] as const,
    queryFn: ({ signal }) =>
      fetchApi<{ sheet_name: string; columns: Record<string, string[]> }>(
        `/api/v1/intake/batches/${batchId}/sheet-headers?sheet=${encodeURIComponent(sheetName)}`,
        { signal },
      ),
    enabled: enabled && Boolean(batchId) && Boolean(sheetName),
    staleTime: 5 * 60 * 1000,
  });
}
