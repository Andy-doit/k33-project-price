import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { PartnerSkillsTab } from '@/components/features/PartnerSkillsTab';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu tự tạo
const skill = {
  id: 'sk1', partner_id: 'NCC_TEST', partner_name: 'NCC TEST', skill_code: 'SKILL_TEST', version: 1, status: 'ACTIVE',
  source_batch_id: null, sheet_signature: [],
  defaults: { vatStatus: 'UNKNOWN', vatRatePercent: null, fuelStatus: 'UNKNOWN', fuelRatePercent: null, currency: 'VND', dimDivisor: 5000 },
  sheet_overrides: [], surcharge_templates: [], qa_history: [], skill_markdown: '# TEST',
  created_by: 'ops', created_at: '2026-12-23T22:18:57.000Z',
};

describe('Ghi nhớ theo đại lý: xoá (F284)', () => {
  it('hỏi lại trước khi xoá hẳn; bấm Thôi thì không gọi máy chủ', async () => {
    const deletes: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        deletes.push(String(url));
        return new Response(JSON.stringify({ deleted: true, id: 'sk1' }));
      }
      return new Response(JSON.stringify(String(url).includes('/api/v1/skills') ? [skill] : []));
    });
    // Không có ConfirmProvider trong test: hộp hỏi rơi về window.confirm
    const asked: string[] = [];
    let answer = false;
    vi.stubGlobal('confirm', (msg: string) => {
      asked.push(msg);
      return answer;
    });
    const notices: string[] = [];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <PartnerSkillsTab onNotify={(n) => notices.push(n.message)} />
        </Theme>
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: 'Xóa ghi nhớ này' });
    fireEvent.click(button);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatch(/Xóa hẳn ghi nhớ SKILL_TEST\?.*"Lưu trữ"/);
    await new Promise((r) => setTimeout(r, 50));
    expect(deletes).toEqual([]);

    answer = true;
    fireEvent.click(button);
    await waitFor(() => expect(deletes).toHaveLength(1));
    expect(deletes[0]).toMatch(/\/api\/v1\/skills\/sk1$/);
    await waitFor(() => expect(notices).toContain('Đã xóa ghi nhớ SKILL_TEST.'));
  });
});
