import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuditScreen } from '@/components/features/admin/AuditScreen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `a${i}`, at: '2026-12-24T10:00:00.000Z', username: 'test', action: 'TEST', target: null, status: 200, detail: null }));

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <AuditScreen />
      </Theme>
    </QueryClientProvider>,
  );

describe('F119 nhật ký thao tác', () => {
  it('đủ 200 dòng thì nói rõ chỉ hiện 200 thao tác gần nhất', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(rows(200)), { status: 200, headers: { 'content-type': 'application/json' } }));
    mount();
    expect(await screen.findByText(/200 thao tác gần nhất/)).toBeTruthy();
  });

  it('ít hơn 200 dòng thì không báo thiếu', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(rows(3)), { status: 200, headers: { 'content-type': 'application/json' } }));
    mount();
    expect(await screen.findAllByText('TEST')).toHaveLength(3);
    expect(screen.queryByText(/200 thao tác gần nhất/)).toBeNull();
  });

  it('có nút Lọc bấm được bằng chuột', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url));
      return new Response(JSON.stringify(rows(1)), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    mount();
    fireEvent.change(screen.getByLabelText('Lọc theo tên đăng nhập'), { target: { value: 'Ops' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lọc' }));
    await vi.waitFor(() => expect(calls.some((u) => u.includes('username=ops'))).toBe(true));
  });
});
