import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { AuditLogModal, ProvenanceModal } from '@/components/blocks/CandidateModals';
import { SourceGrid } from '@/components/blocks/SourceGrid';
import { AssistantTab } from '@/components/features/assistant/AssistantTab';
import { DraftTablePanel } from '@/components/features/assistant/DraftTablePanel';
import { PartnerSkillsTab } from '@/components/features/PartnerSkillsTab';
import { SkillsScreen } from '@/components/features/SkillsScreen';
import { UsersScreen } from '@/components/features/admin/UsersScreen';
import { AuditScreen } from '@/components/features/admin/AuditScreen';
import { PoliciesScreen } from '@/components/features/admin/PoliciesScreen';
import { CustomersScreen } from '@/components/features/CustomersScreen';
import { QuoteSimulatorTab } from '@/components/features/QuoteSimulatorTab';
import type { CandidateItem } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const none = () => undefined;
const item = {
  id: 'i1', batch_id: 'b1', source_sheet_name: 'SHEET TEST', source_cell_address: 'B3', source_row_index: 3, source_col_index: 2,
  provenance_type: 'EXCEL_CELL', raw_text_value: '1', base_rate: 1, baseline_allin_rate: 1, currency: 'VND', rate_unit: 'PER_KG',
  fuel_status: 'EXCL', fuel_rate_percent: 0, rule_violation_reasons: '[]',
} as unknown as CandidateItem;

const cases: Array<[string, React.ReactElement, string]> = [
  ['hộp đối chiếu ô gốc', <ProvenanceModal key="p" item={item} onClose={none} />, 'Đang đọc lưới ô từ file Excel gốc...'],
  ['lịch sử sửa một dòng giá', <AuditLogModal key="a" itemId="i1" logs={[]} isLoading onClose={none} />, 'Đang tải lịch sử...'],
  ['lưới ô gốc', <SourceGrid key="s" batchId="b1" sheet="SHEET TEST" cell="B3" />, 'Đang đọc lưới ô từ file gốc…'],
  ['Trợ lý mở một bảng', <AssistantTab key="t" selectedBatchId="b1" onSelectBatch={none} onOpenDetail={none} onOpenRates={none} onNotify={none} />, 'Đang mở bảng giá…'],
  ['bảng nháp trong Trợ lý', <DraftTablePanel key="d" batchId="b1" batchStatus="PENDING_REVIEW" onOpenDetail={none} onClose={none} />, 'Đang tải…'],
  ['Skill đại lý', <PartnerSkillsTab key="k" onNotify={none} />, 'Đang tải danh sách Skill...'],
  ['tài liệu hướng dẫn', <SkillsScreen key="g" onNotify={none} />, 'Đang tải danh sách…'],
  ['Người dùng', <UsersScreen key="u" onNotify={none} />, 'Đang tải…'],
  ['Nhật ký thao tác', <AuditScreen key="l" />, 'Đang tải…'],
  ['Mức lời', <PoliciesScreen key="m" onNotify={none} />, 'Đang tải…'],
  ['Khách hàng', <CustomersScreen key="c" onNotify={none} />, 'Đang tải…'],
  ['Tính giá nhanh', <QuoteSimulatorTab key="q" onNotify={none} />, 'Đang tải danh sách dịch vụ...'],
];

describe('R114: đang tải thì trình đọc màn hình được báo (role=status)', () => {
  it.each(cases)('%s', (_name, ui, text) => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => undefined));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>{ui}</Theme>
      </QueryClientProvider>,
    );
    const status = screen.queryAllByRole('status').find((e) => e.textContent === text);
    expect(status, text).toBeTruthy();
    // Trong vùng aria-busy="true" trình đọc màn hình được phép không đọc gì
    expect(status!.closest('[aria-busy="true"]')).toBeNull();
  });
});
