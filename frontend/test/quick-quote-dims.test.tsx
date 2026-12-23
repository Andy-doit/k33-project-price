import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { QuoteSimulatorTab } from '@/components/features/QuoteSimulatorTab';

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

// Dữ liệu tự tạo: một dịch vụ thử, giá không quan trọng
const services = {
  regions: ['USA'],
  services_by_region: { USA: [{ service_code: 'SVC_TEST', service_name: 'Dịch vụ TEST', partner_id: 'NCC_TEST', dest_zone: 'ZONE 1', currency: 'VND' }] },
};

function setup() {
  const sent: Array<{ url: string; body: Record<string, unknown> | null }> = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/auth/me')) return new Response(JSON.stringify({ user: { id: 'o1', username: 'ops', role: 'OPS', sees_cost: true } }));
    if (url.includes('/rates/regions')) return new Response(JSON.stringify(services));
    // Test chỉ xem phần gửi đi; trả lỗi để màn không phải vẽ kết quả
    if (url.endsWith('/quotes/simulate')) return new Response(JSON.stringify({ message: 'TEST' }), { status: 400 });
    return new Response('[]');
  });
  const notes: string[] = [];
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <QuoteSimulatorTab onNotify={(n) => notes.push(n.message)} prefill={{ region: 'USA', serviceCode: 'SVC_TEST', weightKg: 2 }} />
      </Theme>
    </QueryClientProvider>,
  );
  return { sent, notes };
}

const simulateBody = (sent: ReturnType<typeof setup>['sent']) => sent.find((r) => r.url.endsWith('/quotes/simulate'))?.body;

describe('Tính giá nhanh: ô kích thước', () => {
  it('F91: gõ "30,5" thì gửi 30,5 cm, không thành 305 hay 30', async () => {
    const { sent } = setup();
    fireEvent.change(await screen.findByLabelText('Chiều dài (cm)'), { target: { value: '30,5' } });
    fireEvent.change(screen.getByLabelText('Chiều rộng (cm)'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Chiều cao (cm)'), { target: { value: '10.5' } });
    const submit = await screen.findByRole('button', { name: /Tính giá & lưu phiếu/ });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(simulateBody(sent)).toBeTruthy());
    expect(simulateBody(sent)).toMatchObject({ length_cm: 30.5, width_cm: 20, height_cm: 10.5 });
  });

  it('F91: chỉ gõ một chiều thì báo lỗi, không lưu phiếu thiếu cân quy đổi', async () => {
    const { sent, notes } = setup();
    fireEvent.change(await screen.findByLabelText('Chiều dài (cm)'), { target: { value: '40' } });
    const submit = await screen.findByRole('button', { name: /Tính giá & lưu phiếu/ });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(notes.some((m) => /Dài, Rộng, Cao/.test(m))).toBe(true));
    expect(simulateBody(sent)).toBeUndefined();
  });
});
