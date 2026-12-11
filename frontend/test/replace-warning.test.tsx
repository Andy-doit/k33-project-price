import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReplaceWarning } from '@/components/features/intake-gate/ReplaceWarning';

const batch = (id: string, status: string, filename: string, partner = 'SPT') => ({
  id, batch_status: status, source_filename: filename, partner_id: partner, partner_name: partner,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('cảnh báo thay thế bảng giá', () => {
  it('nêu đúng file cùng nhà cung cấp sẽ ngừng dùng, không kể nhà khác', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify([
      batch('moi', 'PENDING_REVIEW', 'moi.xlsx'),
      batch('cu', 'ACTIVE', 'cu.xlsx'),
      batch('khac', 'ACTIVE', 'khac.xlsx', 'MKLOG'),
    ]), { status: 200 }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReplaceWarning batchId="moi" mode="REPLACE_ALL" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('cu.xlsx')).toBeTruthy();
    expect(screen.queryByText('khac.xlsx')).toBeNull();
  });
});
