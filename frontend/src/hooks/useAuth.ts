'use client';

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, fetchApi, SESSION_EXPIRED_EVENT } from '@/lib/api-client';

export type Role = 'ADMIN' | 'OPS' | 'SALES' | 'CUSTOMER';

export interface CurrentUser {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  role_label: string;
  /** Được thấy giá vốn và tên nhà cung cấp (Quản trị, Ops; Sales khi Quản trị bật) */
  sees_cost: boolean;
  /** Tài khoản Khách hàng: thuộc khách nào */
  customer_id?: string | null;
}

const ME_KEY = ['auth', 'me'] as const;

/** Bỏ dữ liệu của người dùng trước trên cùng trình duyệt; giữ truy vấn đăng nhập để màn hình theo kịp */
const dropOtherData = (queryClient: ReturnType<typeof useQueryClient>) =>
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });

/** Chưa kết nối được máy chủ (tắt, hoặc đang khởi động lại khi cập nhật bản mới): tự hỏi lại, không bắt bấm Thử lại */
export const ME_RETRY_MS = 5000;
export const meRefetchInterval = (query: { state: { status: string } }): number | false =>
  query.state.status === 'error' ? ME_RETRY_MS : false;

/** Người đang đăng nhập; null = chưa đăng nhập hoặc phiên đã hết. */
export function useMe() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const onExpired = () => void queryClient.invalidateQueries({ queryKey: ME_KEY });
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [queryClient]);
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async ({ signal }) => (await fetchApi<{ user: CurrentUser | null }>('/api/v1/auth/me', { signal })).user,
    staleTime: 5 * 60 * 1000,
    retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 3,
    refetchInterval: meRefetchInterval,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; password: string }) =>
      fetchApi<CurrentUser>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: (user) => {
      dropOtherData(queryClient);
      queryClient.setQueryData(ME_KEY, user);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => fetchApi<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
    onSettled: () => {
      dropOtherData(queryClient);
      queryClient.setQueryData(ME_KEY, null);
    },
  });
}
