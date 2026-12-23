import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { BulkActionBar } from '@/components/features/intake-gate/BulkActionBar';
import type { IntakeGateModel } from '@/components/features/intake-gate/useIntakeGate';

afterEach(cleanup);

function renderBar(fuel: string, vat: string) {
  const handleBulkUpdate = vi.fn();
  const model = {
    selectedIds: ['i1'], setSelectedIds: vi.fn(), bulkFuelPercent: fuel, setBulkFuelPercent: vi.fn(),
    bulkVatPercent: vat, setBulkVatPercent: vi.fn(), isBatchLocked: false, bulkMutation: { isPending: false },
    activeStep: 'review', handleBulkUpdate,
  } as unknown as IntakeGateModel;
  render(<Theme><BulkActionBar model={model} /></Theme>);
  return handleBulkUpdate;
}

describe('thanh áp % hàng loạt', () => {
  it('F93: ô % là ô chữ; "8,5" gửi 8,5 cho PPXD và VAT', () => {
    const update = renderBar('8,5', '8,5');
    expect((screen.getByLabelText('Tỷ lệ % PPXD áp dụng hàng loạt') as HTMLInputElement).type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Áp Chưa gồm + %' }));
    expect(update).toHaveBeenLastCalledWith('EXCL', undefined, 8.5);
    fireEvent.click(screen.getByRole('button', { name: 'Áp Chưa gồm VAT' }));
    expect(update).toHaveBeenLastCalledWith(undefined, undefined, undefined, 'EXCL', 8.5);
  });

  it('F93: gõ sai thì gửi NaN để bước cập nhật báo lỗi; ô trống thì không kèm %', () => {
    const update = renderBar('8,5,1', '');
    fireEvent.click(screen.getByRole('button', { name: 'Áp Chưa gồm + %' }));
    expect(Number.isNaN(update.mock.lastCall![2])).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Áp Chưa gồm VAT' }));
    expect(update).toHaveBeenLastCalledWith(undefined, undefined, undefined, 'EXCL', null);
  });
});
