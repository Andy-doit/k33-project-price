import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useActivateBatchMutation } from '@/hooks/pricing/review';

afterEach(() => vi.unstubAllGlobals());

describe('F269: áp dụng hay hẹn ngày một bảng', () => {
  it('làm mới danh sách bảng sắp hết hạn và chuông báo ngay, không đợi hết hạn bộ nhớ đệm', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ status: 'SCHEDULED', handoff_message: 'TEST' })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(['expiring-tables', 7], []);
    client.setQueryData(['notifications'], []);
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useActivateBatchMutation(), { wrapper });
    await result.current.mutateAsync({ batchId: 'B1', replaceMode: 'REPLACE_SAME', reviewerName: 'TEST' });
    expect(client.getQueryState(['expiring-tables', 7])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['notifications'])?.isInvalidated).toBe(true);
  });
});
