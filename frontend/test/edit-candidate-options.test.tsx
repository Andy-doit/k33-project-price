import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EditCandidateModal } from '@/components/blocks/CandidateModals';
import type { CandidateItem } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

describe('hộp sửa một dòng giá (F252)', () => {
  it('lựa chọn PPXD/VAT không lộ mã kỹ thuật và nói đúng hệ quả của "Chưa rõ"', () => {
    const noop = () => {};
    const item = { id: 'i1', batch_id: 'b1', base_rate: 100000, currency: 'VND' } as unknown as CandidateItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <EditCandidateModal
            item={item}
            editRate="100000"
            editFuel="UNKNOWN"
            editFuelPercent=""
            editVat="UNKNOWN"
            editVatPercent=""
            editNotes=""
            editError={null}
            isSaving={false}
            onChangeRate={noop}
            onChangeFuel={noop}
            onChangeFuelPercent={noop}
            onChangeVat={noop}
            onChangeVatPercent={noop}
            onChangeNotes={noop}
            onSave={noop}
            onClose={noop}
          />
        </Theme>
      </QueryClientProvider>,
    );
    // Hộp chọn đang ở "Chưa rõ": ô chọn hiện đúng chữ của lựa chọn đó
    const fuel = screen.getByLabelText('Phụ phí xăng dầu (PPXD):').textContent ?? '';
    const vat = screen.getByLabelText('Thuế GTGT (VAT):').textContent ?? '';
    expect(fuel).toBe('Chưa rõ PPXD — bảng chưa duyệt được');
    expect(vat).toBe('Chưa rõ VAT — bảng chưa duyệt được');
    expect(`${fuel} ${vat}`).not.toMatch(/INCLUDED|EXCL|UNKNOWN|xuất HĐ/);
  });
});
