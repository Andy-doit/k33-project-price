import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { PartnerSkillsTab } from '@/components/features/PartnerSkillsTab';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F243: thẻ Hệ thống tự ghi nhớ khi chưa có gì', () => {
  it('chỉ đúng việc làm được (duyệt bảng giá), không nhắc nút đã bỏ', async () => {
    vi.stubGlobal('fetch', async () => new Response('[]'));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <PartnerSkillsTab onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    await screen.findByText('Chưa có bộ Skill nào được tạo.');
    expect(screen.getByText(/hệ thống tự ghi nhớ/)).toBeTruthy();
    expect(screen.queryByText(/Tạo Bộ Skill Đại Lý/)).toBeNull();
  });
});
