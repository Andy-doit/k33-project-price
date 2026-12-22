import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useReparseBatchMutation } from '@/hooks/pricing/batches';
import { pricingKeys } from '@/hooks/pricing/keys';

afterEach(() => vi.unstubAllGlobals());

describe('đọc lại file', () => {
  it('làm mới mọi dữ liệu của bảng đó (câu hỏi, quy tắc sheet, tóm tắt trợ lý), không đụng bảng khác', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ batchId: 'B1' })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const keys = [
      pricingKeys.batchClarifications('B1'),
      pricingKeys.sheetRules('B1'),
      pricingKeys.assistant('B1'),
      pricingKeys.batchDiff('B1'),
      ['basic-allin', 'B1', 'S'],
    ];
    for (const k of keys) client.setQueryData(k, { old: true });
    client.setQueryData(pricingKeys.batchClarifications('B2'), { other: true });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useReparseBatchMutation(), { wrapper });
    await result.current.mutateAsync('B1');
    await waitFor(() => {
      for (const k of keys) expect(client.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(true);
    });
    expect(client.getQueryState(pricingKeys.batchClarifications('B2'))?.isInvalidated).toBe(false);
  });
});
