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

describe('Mức lời: xoá ghi chú (F283) và xoá tầng (F285)', () => {
  it('nút "Xóa ghi chú" xoá theo mã tầng, không gửi lại mức lời đang hiện', async () => {
    const calls: string[] = [];
    const notices: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (init?.method && init.method !== 'GET') {
        calls.push(`${init.method} ${url} ${init.body ?? ''}`.trim());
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
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatch(/^DELETE \S*\/api\/v1\/pricing-policies\/p1\/note$/);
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

  it('F285: xoá một tầng thì hỏi lại; bấm Thôi thì không gọi máy chủ', async () => {
    const deletes: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = (b: unknown) => new Response(JSON.stringify(b));
      if (init?.method === 'DELETE') {
        deletes.push(String(url));
        return body({ deleted: true });
      }
      if (url.endsWith('/pricing-policies')) return body([{ ...tier, region: null }]);
      return body([]);
    });
    const asked: string[] = [];
    let answer = false;
    vi.stubGlobal('confirm', (msg: string) => {
      asked.push(msg);
      return answer;
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <PoliciesScreen onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: 'Xóa mức lời Mọi khách, mọi tuyến (mặc định)' });
    fireEvent.click(button);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatch(/^Xóa mức lời mặc định 18%\?.*tự nhập %/);
    await new Promise((r) => setTimeout(r, 50));
    expect(deletes).toEqual([]);
    answer = true;
    fireEvent.click(button);
    await waitFor(() => expect(deletes).toHaveLength(1));
    expect(deletes[0]).toMatch(/\/api\/v1\/pricing-policies\/p1$/);
  });
});
