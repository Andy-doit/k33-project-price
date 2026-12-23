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

const skill = {
  id: 'sk1', partner_id: 'NCC_TEST', partner_name: 'NCC TEST', skill_code: 'SKILL_TEST', version: 1, status: 'ACTIVE',
  source_batch_id: null, sheet_signature: [],
  defaults: { vatStatus: 'UNKNOWN', vatRatePercent: null, fuelStatus: 'UNKNOWN', fuelRatePercent: null, currency: 'VND', dimDivisor: 5000 },
  sheet_overrides: [], surcharge_templates: [], qa_history: [], skill_markdown: '# TEST',
  // 22:18 UTC ngày 23/12 = 05:18 sáng 24/12 giờ Việt Nam
  created_by: 'ops', created_at: '2026-12-23T22:18:57.000Z',
};

describe('giờ tạo ghi nhớ theo đại lý', () => {
  it('F106: hiện theo giờ Việt Nam, không in thẳng giờ UTC', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/api/v1/skills') ? [skill] : [])));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme><PartnerSkillsTab onNotify={() => undefined} /></Theme>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Tạo lúc\s+24\/12\/2026 05:18/)).toBeTruthy();
    expect(screen.queryByText(/2026-12-23 22:18/)).toBeNull();
  });
});
