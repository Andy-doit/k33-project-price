'use client';

/** Trạng thái máy chủ và cài đặt AI */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { ReadinessResponse, AiConfigStatus, AiProviderId } from '@/types/pricing';
import { pricingKeys } from './keys';

export function useReadiness() {
  return useQuery({
    queryKey: pricingKeys.readiness,
    queryFn: ({ signal }) => fetchApi<ReadinessResponse>('/api/v1/health/readiness', { signal }),
    // Máy chủ bận đọc file lớn vài giây thì chưa coi là mất kết nối: thử lại 3 lần (1 s, 2 s, 4 s)
    retry: 3,
  });
}

export function useAiConfig() {
  return useQuery({
    queryKey: pricingKeys.aiConfig,
    queryFn: ({ signal }) => fetchApi<AiConfigStatus>('/api/v1/system/ai-config', { signal }),
    retry: 3,
  });
}

export function useAiModels(provider: AiProviderId, enabled: boolean) {
  return useQuery({
    queryKey: [...pricingKeys.aiConfig, 'models', provider],
    queryFn: ({ signal }) => fetchApi<string[]>(`/api/v1/system/ai-config/models?provider=${provider}`, { signal }),
    enabled,
    staleTime: 5 * 60_000,
    retry: 0,
  });
}

export function useSaveAiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { provider: AiProviderId; apiKey?: string; model?: string; validateConnection: boolean }) =>
      fetchApi<AiConfigStatus>('/api/v1/system/ai-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}

export function useTestAiConfigMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      fetchApi<AiConfigStatus>('/api/v1/system/ai-config/test', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}

export function useSetAiEnabledMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      fetchApi<AiConfigStatus>('/api/v1/system/ai-config/enabled', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
      void queryClient.invalidateQueries({ queryKey: ['import-models'] });
    },
  });
}

export function useClearAiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (provider: AiProviderId) =>
      fetchApi<AiConfigStatus>(`/api/v1/system/ai-config?provider=${provider}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}
