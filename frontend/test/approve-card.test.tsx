import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { ApproveCard } from '@/components/features/assistant/ApproveCard';
import type { AssistantSummary } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('nút "Duyệt & áp dụng"', () => {
  it('bấm đúp chỉ gửi một lệnh duyệt và một lệnh áp dụng', async () => {
    const calls: string[] = [];
    const activateBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') calls.push(url.replace(/^.*\/batches\/[^/]+\//, ''));
      if (init?.method === 'POST' && url.endsWith('/activate')) activateBodies.push(JSON.parse(String(init.body)));
      const body = url.includes('/auth/me')
        ? { username: 'ops', display_name: 'Ops Thử', role: 'OPS' }
        : url.endsWith('/activate')
          ? { handoff_message: 'Đã áp dụng' }
          : url.includes('/replace-preview')
            ? { effective_from: null, same: [], other: [] }
            : {};
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const summary = { batch_id: 'b1', batch_status: 'PENDING_REVIEW', total_items: 5, effective_from: null, effective_to: null } as unknown as AssistantSummary;
    const onActivated = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <ApproveCard summary={summary} onNotify={() => undefined} onActivated={onActivated} />
        </Theme>
      </QueryClientProvider>,
    );
    const reviewer = screen.queryByPlaceholderText('Gõ tên của bạn');
    if (reviewer) fireEvent.change(reviewer, { target: { value: 'Ops Thử' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /chịu trách nhiệm/ }));
    const button = screen.getByRole('button', { name: 'Duyệt & áp dụng' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(onActivated).toHaveBeenCalled());
    expect(calls.filter((c) => c === 'approve')).toHaveLength(1);
    expect(calls.filter((c) => c === 'activate')).toHaveLength(1);
    // F301: gửi kèm trạng thái đang thấy để người khác vừa hẹn ngày thì máy chủ báo, không ghi đè
    expect(activateBodies[0].expected_status).toBe('APPROVED');
  });
});

describe('B4: dùng câu trả lời cho file sau của đại lý', () => {
  const run = async (untick: boolean) => {
    const skillBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST' && url.endsWith('/generate-skill')) skillBodies.push(JSON.parse(String(init.body)));
      const body = url.includes('/auth/me')
        ? { username: 'ops', display_name: 'Ops Thử', role: 'OPS' }
        : url.endsWith('/activate')
          ? { handoff_message: 'Đã áp dụng' }
          : url.includes('/replace-preview')
            ? { effective_from: null, same: [], other: [] }
            : {};
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const summary = { batch_id: 'b1', batch_status: 'PENDING_REVIEW', total_items: 5, effective_from: null, effective_to: null } as unknown as AssistantSummary;
    const onActivated = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <ApproveCard summary={summary} onNotify={() => undefined} onActivated={onActivated} />
        </Theme>
      </QueryClientProvider>,
    );
    const remember = await screen.findByRole('checkbox', { name: /Dùng câu trả lời này cho file sau/ });
    expect(remember.getAttribute('aria-checked')).toBe('true');
    if (untick) fireEvent.click(remember);
    fireEvent.click(screen.getByRole('checkbox', { name: /chịu trách nhiệm/ }));
    const button = screen.getByRole('button', { name: 'Duyệt & áp dụng' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(onActivated).toHaveBeenCalled());
    await waitFor(() => expect(skillBodies).toHaveLength(1));
    return skillBodies[0];
  };

  it('mặc định bật: ghi nhớ được dùng ngay cho file sau', async () => {
    expect((await run(false)).activate).toBe(true);
  });

  it('bỏ chọn: ghi nhớ lưu Nháp như trước', async () => {
    expect((await run(true)).activate).toBeUndefined();
  });

  it('bảng đã duyệt (chỉ còn bước áp dụng) thì không hiện ô này', () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const summary = { batch_id: 'b1', batch_status: 'APPROVED', total_items: 5, effective_from: null, effective_to: null } as unknown as AssistantSummary;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <ApproveCard summary={summary} onNotify={() => undefined} onActivated={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('checkbox', { name: /Dùng câu trả lời này cho file sau/ })).toBeNull();
  });
});

describe('F36: sheet chờ đại lý trả lời', () => {
  const mount = (lockedSheets?: string[], reuploadSheets?: string[]) => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const summary = { batch_id: 'b1', batch_status: 'PENDING_REVIEW', total_items: 3, effective_from: null, effective_to: null } as unknown as AssistantSummary;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <ApproveCard summary={summary} onNotify={() => undefined} onActivated={() => undefined} lockedSheets={lockedSheets} reuploadSheets={reuploadSheets} />
        </Theme>
      </QueryClientProvider>,
    );
  };

  it('không hứa "sẽ dùng để báo giá" khi còn sheet đang khóa, và nói rõ sheet nào', () => {
    mount(['CSV']);
    expect(screen.queryByText('Dòng giá sẽ dùng để báo giá')).toBeNull();
    expect(screen.getByText('Dòng giá trong bảng')).toBeTruthy();
    expect(screen.getByText(/Sheet CSV còn chờ đại lý trả lời: duyệt xong vẫn khóa báo giá/)).toBeTruthy();
  });

  it('F41: câu PPXD/VAT chờ đại lý thì nói trước là duyệt rồi phải nạp lại file', () => {
    mount(['CSV'], ['CSV']);
    expect(screen.getByText(/không sửa được sau khi duyệt/)).toBeTruthy();
    cleanup();
    mount(['CSV'], []);
    expect(screen.queryByText(/không sửa được sau khi duyệt/)).toBeNull();
  });

  it('không có sheet khóa thì giữ nguyên câu cũ', () => {
    mount([]);
    expect(screen.getByText('Dòng giá sẽ dùng để báo giá')).toBeTruthy();
    expect(screen.queryByText(/còn chờ đại lý/)).toBeNull();
  });
});
