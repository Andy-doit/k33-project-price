import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReplaceWarning } from '@/components/features/intake-gate/ReplaceWarning';
import type { ReplaceMode } from '@/types/pricing';

const file = (name: string, effective_from: string | null = null, lost_sheets: string[] = []) => ({ name, effective_from, lost_sheets });
const show = (mode: ReplaceMode, preview: object = { effective_from: null, same: [file('cu.xlsx')], other: [file('khac-dich-vu.xlsx')] }, effectiveFrom?: string) => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(preview), { status: 200 }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReplaceWarning batchId="moi" mode={mode} effectiveFrom={effectiveFrom} />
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

  it('file đang dùng mới hơn: báo sẽ bị chặn và ngày cần sửa; nêu sheet sẽ mất', async () => {
    show('REPLACE_SAME', { effective_from: '2026-10-05', same: [file('nov.xlsx', '2026-11-30', ['SEA ÚC'])], other: [] });
    expect(await screen.findByText(/App sẽ không cho áp dụng/)).toBeTruthy();
    expect(screen.getByText(/từ 30\/11\/2026 trở đi/)).toBeTruthy();
    expect(screen.getByText(/SEA ÚC/)).toBeTruthy();
  });

  it('đã sửa ngày hiệu lực sau file đang dùng: không còn cảnh báo chặn', async () => {
    show('REPLACE_SAME', { effective_from: '2026-10-05', same: [file('nov.xlsx', '2026-11-30')], other: [] }, '2026-12-21');
    expect(await screen.findByText(/nov\.xlsx/)).toBeTruthy();
    expect(screen.queryByText(/App sẽ không cho áp dụng/)).toBeNull();
  });
});
