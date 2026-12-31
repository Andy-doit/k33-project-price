import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { BulkRulePanel } from '@/components/features/BulkRulePanel';

const rule = (id: string, sheet: string) => ({
  id, rule_category: 'COMMODITY', commodity_name_vi: 'Yến thô', commodity_code: id, surcharge_amount: 300000,
  surcharge_unit: 'PER_KG', currency: 'VND', notes: `Ô E1: 300,000 VND/kg`, source_sheet_name: sheet, source_row_index: 1,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('duyệt gộp phụ thu', () => {
  it('khoản có mức tối thiểu: dòng "Số máy đọc được" ghi cả mức tối thiểu', () => {
    const groups = [
      ['Phụ thu mặt hàng', [{ ...rule('a', 'LOG_AU'), surcharge_amount: 50000, min_surcharge_amount: 300000 }]],
    ] as unknown as Parameters<typeof BulkRulePanel>[0]['groups'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <BulkRulePanel batchId="b1" groups={groups} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText('50.000 đ/kg, tối thiểu 300.000 đ')).toBeTruthy();
  });

  it('không chọn sẵn; "chọn tất cả" chọn mọi khoản ở mọi nhóm', () => {
    const groups = [
      ['Phụ thu mặt hàng', [rule('a', 'LOG_AU')]],
      ['Điều khoản', [{ ...rule('b', 'LOG_US'), commodity_name_vi: 'Phí lưu kho' }]],
    ] as unknown as Parameters<typeof BulkRulePanel>[0]['groups'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <BulkRulePanel batchId="b1" groups={groups} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Duyệt 0 khoản')).toBeTruthy();
    fireEvent.click(screen.getByText('Chọn tất cả 2 khoản'));
    expect(screen.getByText('Duyệt 2 khoản')).toBeTruthy();
  });

  it('một dòng cho khoản giống nhau ở hai sheet, tích một lần gửi cả hai', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ status: 'UPDATED', updated: 2, skipped: [] }), { status: 200 });
    });
    vi.stubGlobal('confirm', () => true);
    window.confirm = () => true;
    const groups = [
      ['LOG_AU', [rule('a', 'LOG_AU')]],
      ['LOG_US', [rule('b', 'LOG_US')]],
    ] as unknown as Parameters<typeof BulkRulePanel>[0]['groups'];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <BulkRulePanel batchId="b1" groups={groups} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );

    expect(screen.getAllByText('Yến thô')).toHaveLength(1);
    expect(screen.getByText('Giống nhau ở 2 chỗ:')).toBeTruthy();
    fireEvent.click(screen.getByText('Yến thô'));
    fireEvent.click(screen.getByText('Duyệt 2 khoản'));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(JSON.parse(bodies[0]).rule_ids).toEqual(['a', 'b']);
  });
});
