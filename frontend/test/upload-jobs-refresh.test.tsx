import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useUploadJobs } from '@/hooks/pricing/uploads';
import { pricingKeys } from '@/hooks/pricing/keys';

afterEach(() => vi.unstubAllGlobals());

const job = (id: string, status: string) => ({ id, status, filename: `${id}.xlsx` });

describe('hàng đợi đọc file', () => {
  it('mở trang thấy file đã đọc xong từ trước thì không tải lại danh sách đại lý; có file vừa đọc xong thì tải lại', async () => {
    let jobs = [job('A', 'RUNNING'), job('B', 'DONE')];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(jobs)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['partners'], [{ id: 'P', name: 'TEST' }]);
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useUploadJobs(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(client.getQueryState(['partners'])?.isInvalidated).toBe(false);

    jobs = [job('A', 'DONE'), job('B', 'DONE')];
    await result.current.refetch();
    await waitFor(() => expect(client.getQueryState(['partners'])?.isInvalidated).toBe(true));
  });

  it('máy chủ đã giữ đủ 20 file xong: file mới xong đẩy file cũ ra (số đếm đứng yên) vẫn tải lại danh sách bảng giá', async () => {
    let jobs = [...Array.from({ length: 20 }, (_, i) => job(`J${i}`, 'DONE')), job('NEW', 'RUNNING')];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(jobs)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(pricingKeys.batches, []);
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useUploadJobs(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(21));
    // Chỉ xét lượt file mới xong: xoá dấu "cần tải lại" (nếu có) của lần mở trang
    await new Promise((r) => setTimeout(r, 50));
    client.setQueryData(pricingKeys.batches, []);

    jobs = [...Array.from({ length: 19 }, (_, i) => job(`J${i + 1}`, 'DONE')), job('NEW', 'DONE')];
    await result.current.refetch();
    await waitFor(() => expect(client.getQueryState(pricingKeys.batches)?.isInvalidated).toBe(true));
  });
});
