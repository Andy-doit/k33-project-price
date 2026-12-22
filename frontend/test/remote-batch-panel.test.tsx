import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { RemoteBatchPanel } from '@/components/features/RemoteBatchPanel';

const HOLD = { label: 'Giữ lại', value: 'HOLD_RULE', action: 'SET_SURCHARGE_AMOUNT', payload: {} };
const APPROVE = { label: 'Đúng với file', value: 'APPROVE_AS_READ', action: 'SET_SURCHARGE_AMOUNT', payload: {} };
const question = (id: string, sheet: string, approvable = true) => ({
  id, target_sheet: sheet, question_key: `REMOTE_ZIP_GROUP:${sheet}:REMOTE`, target_cell_or_ref: '474 mã ZIP',
  question_vi: `Vùng xa "REMOTE" (Sheet ${sheet}): file ghi mức thu 1.200.000 VND/kiện. Duyệt đúng số này chưa?`,
  suggested_options: approvable ? [HOLD, APPROVE] : [HOLD],
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('chốt chung vùng xa', () => {
  it('không tích sẵn; chỉ gửi nhóm đã tích', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return new Response('{}', { status: 200 });
    });
    window.confirm = () => true;
    const questions = [question('a', 'AIR UK'), question('b', 'AIR US')] as unknown as Parameters<typeof RemoteBatchPanel>[0]['questions'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <RemoteBatchPanel batchId="b1" questions={questions} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Duyệt 0 nhóm').closest('button')?.disabled).toBe(true);
    fireEvent.click(screen.getByText('AIR UK · REMOTE'));
    fireEvent.click(screen.getByText('Duyệt 1 nhóm'));
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]).toContain('/clarifications/a/answer');
  });
  it('nhóm chưa đủ số tiền: không gửi duyệt (tránh lỗi 400), báo rõ và để lại để giữ', async () => {
    const urls: string[] = [];
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      urls.push(url);
      bodies.push(String(init?.body ?? ''));
      return new Response('{}', { status: 200 });
    });
    window.confirm = () => true;
    const notes: string[] = [];
    const questions = [question('a', 'AIR UK'), question('b', 'AIR US', false)] as unknown as Parameters<typeof RemoteBatchPanel>[0]['questions'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <RemoteBatchPanel batchId="b1" questions={questions} onNotify={(n) => notes.push(n.message)} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText(/chỉ giữ lại được/)).toBeTruthy();
    fireEvent.click(screen.getByText('Chọn cả 2 nhóm'));
    fireEvent.click(screen.getByText('Duyệt 1 nhóm'));
    await waitFor(() => expect(notes).toHaveLength(1));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/clarifications/a/answer');
    expect(notes[0]).toContain('Còn 1 nhóm chưa đủ số tiền');
    // Nhóm còn lại vẫn được tích để bấm Giữ lại
    fireEvent.click(screen.getByText('Giữ lại 1 nhóm'));
    await waitFor(() => expect(urls).toHaveLength(2));
    expect(urls[1]).toContain('/clarifications/b/answer');
    expect(bodies[1]).toContain('HOLD_RULE');
  });
});
