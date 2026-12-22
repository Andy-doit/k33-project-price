import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuditLogModal } from '@/components/blocks/CandidateModals';
import type { CandidateEditLog } from '@/types/pricing';

afterEach(cleanup);

describe('lịch sử sửa một dòng giá', () => {
  it('hiện tên trường bằng tiếng Việt, không hiện tên kỹ thuật', () => {
    const log = (fieldName: string, oldValue: string, newValue: string) =>
      ({ id: fieldName, itemId: 'i1', batchId: 'b1', editedBy: 'QA', fieldName, oldValue, newValue, reason: null, editedAt: '2026-12-23 01:00:00' }) as CandidateEditLog;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <AuditLogModal itemId="i1" isLoading={false} onClose={() => {}} logs={[log('base_rate', '620293', '621293'), log('fuel_rate_percent', '0', '12')]} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Giá cước')).toBeTruthy();
    expect(screen.getByText('% PPXD')).toBeTruthy();
    expect(screen.queryByText(/base_rate|fuel_rate_percent/)).toBeNull();
  });
});
