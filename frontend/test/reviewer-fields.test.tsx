// Người duyệt: đã đăng nhập thì ghi theo tài khoản, không cho gõ tên khác.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReviewerFields } from '@/components/blocks/ReviewerFields';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function Harness({ onName }: { onName: (n: string) => void }) {
  const [name, setName] = useState('');
  return <ReviewerFields name={name} onNameChange={(n) => { setName(n); onName(n); }} />;
}

function renderWith(user: unknown) {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ user }), { status: 200 }));
  const names: string[] = [];
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Harness onName={(n) => names.push(n)} />
    </QueryClientProvider>,
  );
  return names;
}

describe('ô người duyệt', () => {
  it('đã đăng nhập: hiện tên tài khoản, không có ô gõ, tên gửi lên là tên tài khoản', async () => {
    localStorage.setItem('k33.reviewers', JSON.stringify(['Tên cũ trên máy']));
    const names = renderWith({ id: 'u1', username: 'ops1', display_name: 'Nguyễn Thử', role: 'OPS', role_label: 'Ops', sees_cost: true });
    expect(await screen.findByText('Nguyễn Thử')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Gõ tên của bạn')).toBeNull();
    await waitFor(() => expect(names.at(-1)).toBe('Nguyễn Thử'));
  });

  it('chưa có phiên: vẫn có ô gõ tên', async () => {
    renderWith(null);
    expect(await screen.findByPlaceholderText('Gõ tên của bạn')).toBeTruthy();
  });
});
