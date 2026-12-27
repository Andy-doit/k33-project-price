'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import { pricingPolicyKey, type PricingPolicyTier } from '@/hooks/usePricingQueries';
import type { Role } from '@/hooks/useAuth';

export interface ManagedUser {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  can_see_cost: boolean;
  /** Tài khoản Khách hàng: thuộc khách nào */
  customer_id?: string | null;
  customer_name?: string | null;
  active: boolean;
  created_at: string;
  last_seen_at: string | null;
}

export interface AuditRow {
  id: string;
  at: string;
  username: string;
  action: string;
  target: string | null;
  status: number | null;
  detail: Record<string, unknown> | null;
  /** Tên dễ đọc của mã máy trong target/detail (máy chủ cũ không gửi) */
  names?: Record<string, string>;
}

const usersKey = ['admin', 'users'] as const;

export function useUsers(enabled = true) {
  return useQuery({ queryKey: usersKey, queryFn: ({ signal }) => fetchApi<ManagedUser[]>('/api/v1/users', { signal }), enabled });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; display_name: string; password: string; role: Role; can_see_cost: boolean; customer_id?: string }) =>
      fetchApi<ManagedUser>('/api/v1/users', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; display_name?: string; role?: Role; can_see_cost?: boolean; active?: boolean }) =>
      fetchApi<ManagedUser>(`/api/v1/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      fetchApi<{ ok: boolean }>(`/api/v1/users/${encodeURIComponent(id)}/password`, { method: 'POST', body: JSON.stringify({ password }) }),
  });
}

export function useChangeOwnPassword() {
  return useMutation({
    mutationFn: (payload: { current_password: string; new_password: string }) =>
      fetchApi<{ ok: boolean }>('/api/v1/auth/password', { method: 'POST', body: JSON.stringify(payload) }),
  });
}

export function useSavePolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { region?: string; customer_id?: string; markup_percent: number; note?: string }) =>
      fetchApi<PricingPolicyTier>('/api/v1/pricing-policies', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingPolicyKey }),
  });
}

/** Xoá ghi chú theo mã tầng, không gửi lại mức lời (tránh ghi đè % người khác vừa đổi) */
export function useClearPolicyNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchApi<PricingPolicyTier>(`/api/v1/pricing-policies/${encodeURIComponent(id)}/note`, { method: 'DELETE' }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: pricingPolicyKey }),
  });
}

export function useDeletePolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi<{ deleted: boolean }>(`/api/v1/pricing-policies/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingPolicyKey }),
  });
}

/** Số dòng nhật ký lấy mỗi lần; màn hình nói rõ khi chạm trần. */
export const AUDIT_LIMIT = 200;

export function useAuditLog(username: string) {
  return useQuery({
    queryKey: ['admin', 'audit', username] as const,
    queryFn: ({ signal }) =>
      fetchApi<AuditRow[]>(`/api/v1/audit?limit=${AUDIT_LIMIT}${username ? `&username=${encodeURIComponent(username)}` : ''}`, { signal }),
  });
}
