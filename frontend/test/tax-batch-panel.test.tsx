import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { TaxBatchPanel } from '@/components/features/TaxBatchPanel';

const question = (id: string, sheet: string) => ({
  id, target_sheet: sheet, question_vi: `Sheet "${sheet}": file ghi giá chưa gồm VAT nhưng không ghi mức.`, suggested_options: [],
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('hỏi chung VAT cho nhiều sheet', () => {
  it('câu gõ chỉ điền bảng; xác nhận mới ghi, và chỉ ghi sheet đã có mức', async () => {
    const writes: Array<{ url: string; body: { payload?: unknown } }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      writes.push({ url, body });
      const reply = url.endsWith('/tax-preview') ? { rows: [{ sheet: 'LOG_US', status: 'EXCL', rate_percent: 10 }] } : {};
      return new Response(JSON.stringify(reply), { status: 200 });
    });
    const questions = [question('a', 'LOG_US'), question('b', 'LOG_AU')] as unknown as Parameters<typeof TaxBatchPanel>[0]['questions'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <TaxBatchPanel batchId="b1" category="VAT" questions={questions} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('Gõ mức VAT cho nhiều sheet'), { target: { value: 'US 10%' } });
    fireEvent.click(screen.getByText('Điền vào bảng'));
    await screen.findByText('Xác nhận 1 sheet');
    expect(writes).toHaveLength(1);

    fireEvent.click(screen.getByText('Xác nhận 1 sheet'));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].url).toContain('/clarifications/a/answer');
    expect(writes[1].body.payload).toEqual({ vat_status: 'EXCL', vat_rate_percent: 10 });
  });

  it('gõ mức quá 100% thì báo rõ lỗi và sheet nào sai, không chỉ khóa nút', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 200 }));
    const questions = [question('a', 'LOG_US'), question('b', 'LOG_AU')] as unknown as Parameters<typeof TaxBatchPanel>[0]['questions'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <TaxBatchPanel batchId="b1" category="VAT" questions={questions} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText('Mức % LOG_US'), { target: { value: '150' } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Nhập mức % từ 0 đến 100');
    expect(alert.textContent).toContain('LOG_US');
    expect(screen.getByText('Xác nhận 0 sheet').closest('button')?.disabled).toBe(true);
  });
});
