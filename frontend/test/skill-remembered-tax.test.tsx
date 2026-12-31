import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { PartnerSkillsTab } from '@/components/features/PartnerSkillsTab';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dữ liệu tự tạo: sheet S1 có câu VAT 8% đã trả lời, sheet S2 đọc VAT thẳng từ file (không có gì để nhớ)
const skill = {
  id: 'sk1', partner_id: 'NCC_TEST', partner_name: 'NCC TEST', skill_code: 'SKILL_TEST', version: 1, status: 'ACTIVE',
  source_batch_id: null, sheet_signature: ['S1', 'S2'],
  defaults: { vatStatus: 'UNKNOWN', vatRatePercent: null, fuelStatus: 'UNKNOWN', fuelRatePercent: null, currency: 'VND', dimDivisor: 5000 },
  sheet_overrides: [
    { sheetName: 'S1', carrierCode: null, fuelStatus: 'UNKNOWN', fuelRatePercent: null, vatStatus: 'EXCL', vatRatePercent: 8 },
    { sheetName: 'S2', carrierCode: null, fuelStatus: 'UNKNOWN', fuelRatePercent: null, vatStatus: 'UNKNOWN', vatRatePercent: null },
  ],
  surcharge_templates: [], qa_history: [], skill_markdown: '# TEST', created_by: 'ops', created_at: '2026-12-31T10:00:00.000Z',
};

describe('ghi nhớ đại lý: PPXD / VAT không có câu trả lời để nhớ', () => {
  it('không ghi "Chưa rõ", nói rõ là đọc theo file hoặc khác nhau theo sheet', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/api/v1/skills') ? [skill] : [])));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><PartnerSkillsTab onNotify={() => undefined} /></Theme>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Khác nhau theo sheet (xem bảng dưới)')).toBeTruthy();
    // PPXD mặc định + PPXD của 2 sheet + VAT của S2
    expect(screen.getAllByText('Không ghi nhớ, đọc theo file')).toHaveLength(4);
    expect(screen.getByText('Chưa gồm VAT (8%)')).toBeTruthy();
    expect(screen.queryByText(/Chưa rõ VAT|Chưa rõ PPXD/)).toBeNull();
  });
});

describe('ghi nhớ đại lý gộp từ bản trước (N63)', () => {
  it('sheet và câu giữ lại từ ghi nhớ trước ghi "Giữ từ bản N"', async () => {
    const merged = {
      ...skill,
      version: 4,
      sheet_overrides: [
        { sheetName: 'S1', carrierCode: null, fuelStatus: 'INCLUDED', fuelRatePercent: 0, vatStatus: 'EXCL', vatRatePercent: 8 },
        { sheetName: 'HCM AIR', carrierCode: null, fuelStatus: 'EXCL', fuelRatePercent: 25, vatStatus: 'EXCL', vatRatePercent: 8, keptFrom: 'SKILL_NCC_TEST_V3' },
      ],
      qa_history: [{ questionKey: 'Q1', category: 'VAT', targetSheet: 'HCM AIR', questionVi: 'Câu thử?', answerRaw: 'Đã gồm', answeredAt: null, keptFrom: 'SKILL_NCC_TEST_V3' }],
    };
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/api/v1/skills') ? [merged] : [])));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><PartnerSkillsTab onNotify={() => undefined} /></Theme>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/không có trong bảng vừa duyệt, nên giữ câu trả lời của ghi nhớ trước/)).toBeTruthy();
    expect(screen.getAllByText('Giữ từ bản 3')).toHaveLength(2);
  });
});
