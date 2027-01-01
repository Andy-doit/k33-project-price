import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { BulkRulePanel } from '@/components/features/BulkRulePanel';
import { formatSurcharge } from '@/lib/money';

// Số giả TEST
const rule = (id: string, over: Record<string, unknown> = {}) => ({
  id, rule_category: 'COMMODITY', commodity_name_vi: `Phí ${id}`, commodity_code: id, surcharge_amount: 40000,
  surcharge_unit: 'PER_SHIPMENT', currency: 'VND', notes: 'Ô E1: TEST', source_sheet_name: 'S', source_row_index: 1, ...over,
});

type Groups = Parameters<typeof BulkRulePanel>[0]['groups'];
const renderPanel = (groups: Groups) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <BulkRulePanel batchId="b1" groups={groups} onNotify={() => undefined} />
      </Theme>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('đơn vị phụ phí và duyệt nhiều lượt', () => {
  it('F122: phí theo kiện ghi "/kiện", đơn vị lạ ghi nguyên mã, không đoán là "/lô"', () => {
    expect(formatSurcharge(40000, 'PER_PACKAGE', 'VND')).toBe('40.000 đ/kiện');
    expect(formatSurcharge(3, 'PER_ITEM', 'AUD')).toBe('3 AUD/món, chai, cái');
    expect(formatSurcharge(5, 'ZONE_MAP', 'VND')).toBe('5 đ (ZONE_MAP)');
    expect(formatSurcharge(15, null, 'VND')).toBe('15 đ/lô');
  });

  it('F122: khoản tính theo % hiện "10%", không hiện như tiền đồng', () => {
    renderPanel([['Nhóm', [rule('p', { surcharge_amount: 10, surcharge_unit: 'PERCENT' }), rule('k', { surcharge_unit: 'PER_PACKAGE' })]]] as unknown as Groups);
    expect(screen.getByText('10%')).toBeTruthy();
    expect(screen.getByText('40.000 đ/kiện')).toBeTruthy();
    expect(screen.queryByText(/VND \(PERCENT\)/)).toBeNull();
  });

  it('F123: lượt sau lỗi thì vẫn báo số khoản lượt trước đã duyệt', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ status: 'UPDATED', updated: 500, skipped: [] }), { status: 200 })
        : new Response(JSON.stringify({ message: 'Máy chủ bận' }), { status: 503 });
    });
    window.confirm = () => true;
    // Khoản giống hệt nhau ở 501 chỗ: màn gộp một dòng (vẽ nhanh) nhưng vẫn gửi 501 mã, chia hai lượt 500 + 1
    const rules = Array.from({ length: 501 }, (_, i) => rule(`r${i}`, { commodity_name_vi: 'Phí giống nhau', source_sheet_name: `S${i}` }));
    renderPanel([['Nhóm', rules]] as unknown as Groups);
    fireEvent.click(screen.getByText('Chọn tất cả 501 khoản'));
    fireEvent.click(screen.getByText('Duyệt 501 khoản'));
    await waitFor(() => expect(screen.getByText(/Đã duyệt 500 khoản, phần còn lại chưa cập nhật được/)).toBeTruthy());
    expect(calls).toBe(2);
  });
});
