import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { FuelSurchargePanel } from '@/components/features/FuelSurchargePanel';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  // Radix Select cần mấy hàm trình duyệt mà jsdom không có
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Mức PPXD theo đối tác', () => {
  it('F93: ô % là ô chữ, gõ "8,5" thì lưu 8,5% (ô số của trình duyệt biến thành 85)', async () => {
    const sent: Array<{ method: string; url: string; body: Record<string, unknown> | null }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      sent.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url.includes('/guidance/partners')) return new Response(JSON.stringify([{ id: 'NCC_TEST', name: 'NCC TEST' }]));
      if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'r1', message: 'TEST' }));
      return new Response('[]');
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><FuelSurchargePanel /></Theme>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(sent.some((r) => r.url.includes('/guidance/partners'))).toBe(true));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Đối tác:', hidden: true }), { key: 'ArrowDown' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'NCC TEST' }), { key: 'Enter' });
    const pct = screen.getByLabelText('Tỷ lệ % PPXD:') as HTMLInputElement;
    expect(pct.type).toBe('text');
    fireEvent.change(pct, { target: { value: '8,5' } });
    fireEvent.change(screen.getByLabelText(/Căn cứ xác nhận/), { target: { value: 'TEST' } });
    fireEvent.click(screen.getByRole('button', { name: /Tạo \(chờ duyệt\)/, hidden: true }));
    await waitFor(() => expect(sent.some((r) => r.method === 'POST')).toBe(true));
    expect(sent.find((r) => r.method === 'POST')!.body).toMatchObject({ surcharge_amount: 8.5 });
  });
});
