import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  useActivateBatchMutation,
  useApproveBatchMutation,
  useBulkReviewRulesMutation,
  useRejectBatchMutation,
  useReviewSurchargeRuleMutation,
} from '@/hooks/pricing/review';
import { pricingKeys } from '@/hooks/pricing/keys';

afterEach(() => vi.unstubAllGlobals());

const conflict = () =>
  new Response(JSON.stringify({ statusCode: 409, message: 'TEST: bảng đã được người khác duyệt' }), {
    status: 409,
    headers: { 'Content-Type': 'application/json' },
  });

function setup() {
  vi.stubGlobal('fetch', async () => conflict());
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(pricingKeys.batches, []);
  client.setQueryData(pricingKeys.batchSummary('B1'), {});
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

const cases: Array<[string, (w: { wrapper: React.FC<{ children: React.ReactNode }> }) => Promise<unknown>]> = [
  ['duyệt một phụ phí', async ({ wrapper }) => renderHook(() => useReviewSurchargeRuleMutation(), { wrapper }).result.current.mutateAsync({ ruleId: 'R1', batchId: 'B1', rule_status: 'APPROVED' })],
  ['duyệt nhiều phụ phí', async ({ wrapper }) => renderHook(() => useBulkReviewRulesMutation(), { wrapper }).result.current.mutateAsync({ batchId: 'B1', rule_ids: ['R1'], rule_status: 'APPROVED' })],
  ['duyệt bảng', async ({ wrapper }) => renderHook(() => useApproveBatchMutation(), { wrapper }).result.current.mutateAsync({ batchId: 'B1', replaceMode: 'REPLACE_SAME', reviewerName: 'TEST' })],
  ['áp dụng bảng', async ({ wrapper }) => renderHook(() => useActivateBatchMutation(), { wrapper }).result.current.mutateAsync({ batchId: 'B1', replaceMode: 'REPLACE_SAME', reviewerName: 'TEST' })],
  ['từ chối bảng', async ({ wrapper }) => renderHook(() => useRejectBatchMutation(), { wrapper }).result.current.mutateAsync({ batchId: 'B1', reviewerName: 'TEST' })],
];

describe('người khác vừa đổi bảng (409): màn hình tải lại trạng thái bảng', () => {
  for (const [name, run] of cases) {
    it(name, async () => {
      const { client, wrapper } = setup();
      await expect(run({ wrapper })).rejects.toThrow('TEST: bảng đã được người khác duyệt');
      expect(client.getQueryState(pricingKeys.batches)?.isInvalidated).toBe(true);
      expect(client.getQueryState(pricingKeys.batchSummary('B1'))?.isInvalidated).toBe(true);
    });
  }
});
