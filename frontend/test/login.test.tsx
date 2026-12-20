import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import Home from '@/app/page';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

const sale = { id: 'u1', username: 'sale1', display_name: 'Chị Sales', role: 'SALES', role_label: 'Kinh doanh (Sales)', sees_cost: false };
const ops = { ...sale, id: 'u2', username: 'ops1', display_name: 'Anh Ops', role: 'OPS', role_label: 'Vận hành (Ops)', sees_cost: true };

/** Máy chủ giả: /auth/me theo người đang đăng nhập; các đường khác trả rỗng */
function fakeServer(initial: typeof sale | null, password = 'dung-mat-khau') {
  let current = initial;
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/api/v1/auth/me')) {
      return new Response(JSON.stringify({ user: current }));
    }
    if (url.endsWith('/api/v1/auth/login')) {
      const body = JSON.parse(String(init?.body)) as { username: string; password: string };
      if (body.password !== password) return new Response(JSON.stringify({ message: 'Tên đăng nhập hoặc mật khẩu không đúng.' }), { status: 401 });
      current = body.username === 'ops1' ? ops : sale;
      return new Response(JSON.stringify(current));
    }
    if (url.endsWith('/api/v1/auth/logout')) {
      current = null;
      return new Response('{"ok":true}');
    }
    if (url.includes('/health/readiness')) return new Response('{"status":"READY","batches_in_db":0,"rates_in_db":0}');
    if (url.includes('/system/ai-config/')) return new Response('[]');
    if (url.includes('/system/ai-config')) return new Response('{"enabled":false,"configured":false,"lastStatus":"MISSING_KEY","providers":[]}');
    return new Response('[]');
  });
  return calls;
}

function renderApp() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Theme>
        <Home />
      </Theme>
    </QueryClientProvider>,
  );
}

describe('đăng nhập', () => {
  it('chưa đăng nhập thì chỉ thấy màn đăng nhập; sai mật khẩu báo lỗi; đúng thì vào màn của Sales', async () => {
    fakeServer(null);
    renderApp();
    const user = await screen.findByLabelText('Tên đăng nhập');
    expect(screen.queryByRole('navigation', { name: 'Điều hướng chính' })).toBeNull();

    fireEvent.change(user, { target: { value: 'sale1' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'sai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect((await screen.findByRole('alert')).textContent).toContain('không đúng');

    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'dung-mat-khau' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    expect(nav.textContent).toContain('So sánh giá');
    expect(nav.textContent).not.toContain('Trợ lý bảng giá');
    expect(nav.textContent).not.toContain('Cài đặt AI');
    expect(screen.queryByRole('button', { name: 'Nạp bảng giá mới' })).toBeNull();
    expect(screen.getByText('Chị Sales')).toBeTruthy();
  });

  it('Sales mở link màn của Ops thì về màn của mình, không gọi API của Ops', async () => {
    window.history.replaceState({}, '', '/?tab=assistant');
    const calls = fakeServer(sale);
    renderApp();
    await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('So Sánh Giá');
    await waitFor(() => expect(calls.length).toBeGreaterThan(2));
    expect(calls.some((c) => c.includes('/intake/uploads'))).toBe(false);
  });

  it('Ops thấy màn nạp bảng giá nhưng không thấy Cài đặt AI; đăng xuất thì về màn đăng nhập', async () => {
    fakeServer(ops);
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    expect(nav.textContent).toContain('Trợ lý bảng giá');
    expect(nav.textContent).not.toContain('Cài đặt AI');
    expect(screen.getByRole('button', { name: 'Nạp bảng giá mới' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(await screen.findByLabelText('Tên đăng nhập')).toBeTruthy();
    // Tự đăng xuất thì không báo "phiên đã hết"
    expect(screen.queryByText('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.')).toBeNull();
  });

  it('phiên hết giữa chừng (API trả 401) thì hiện lại màn đăng nhập và nói rõ lý do', async () => {
    fakeServer(sale);
    renderApp();
    await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    fakeServer(null);
    window.dispatchEvent(new Event('k33:session-expired'));
    expect(await screen.findByText('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.')).toBeTruthy();
  });
});
