import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReplaceWarning } from '@/components/features/intake-gate/ReplaceWarning';
import type { ReplaceMode } from '@/types/pricing';

const show = (mode: ReplaceMode) => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ same: ['cu.xlsx'], other: ['khac-dich-vu.xlsx'] }), { status: 200 }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReplaceWarning batchId="moi" mode={mode} />
    </QueryClientProvider>,
  );
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('cảnh báo thay thế bảng giá', () => {
  it('thay cùng dịch vụ: nêu file ngừng dùng và file vẫn giữ', async () => {
    show('REPLACE_SAME');
    expect(await screen.findByText('cu.xlsx')).toBeTruthy();
    expect(screen.getByText('Vẫn áp dụng (khác dịch vụ):')).toBeTruthy();
  });

  it('thay cả đại lý: mọi file đều nằm trong danh sách ngừng dùng', async () => {
    show('REPLACE_ALL');
    expect(await screen.findByText('khac-dich-vu.xlsx')).toBeTruthy();
    expect(screen.queryByText('Vẫn áp dụng (khác dịch vụ):')).toBeNull();
  });
});
