import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { PoliciesScreen } from '@/components/features/admin/PoliciesScreen';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu tự tạo
const tier = { id: 'p1', customer_id: null, region: 'USA', markup_percent: 18, note: 'Ghi chú TEST', updated_by: 'a', updated_at: '2026-12-20T00:00:00Z' };

describe('Mức lời: xoá ghi chú của một tầng (F283)', () => {
  it('nút "Xóa ghi chú" gửi chuỗi rỗng, giữ nguyên tầng và mức lời', async () => {
    const puts: unknown[] = [];
    const notices: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/pricing-policies') && init?.method === 'PUT') {
        puts.push(JSON.parse(String(init.body)));
        return body({ ...tier, note: null });
      }
      if (url.endsWith('/pricing-policies')) return body([tier]);
      if (url.endsWith('/quotes/regions')) return body(['USA']);
      return body([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <PoliciesScreen onNotify={(n) => notices.push(n.message)} />
        </Theme>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Xóa ghi chú của mức lời/ }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ region: 'USA', markup_percent: 18, note: '' });
    await waitFor(() => expect(notices[0]).toMatch(/^Đã xóa ghi chú của mức lời/));
  });

  it('tầng không có ghi chú thì không có nút xoá', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (url.endsWith('/pricing-policies')) return body([{ ...tier, note: null }]);
      return body([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <PoliciesScreen onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    await screen.findByText('18%');
    expect(screen.queryByRole('button', { name: /Xóa ghi chú/ })).toBeNull();
  });
});
