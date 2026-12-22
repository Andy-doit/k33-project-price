import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { AiRunReport } from '@/components/blocks/AiRunReport';
import type { AiRunRecord, UploadResponse } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

const run = { at: '2026-12-22 19:10:51', model: 'm', applied: true, calls: 1, failedCalls: 0, inputTokens: 1, outputTokens: 1, durationMs: 1000, costUsd: 0.01, sheetsRead: 0, sheetsFailed: 0, aiRules: 0, totalRows: 4, blockerFindings: 0, otherFindings: 0 } as unknown as AiRunRecord;

describe('lịch sử chạy AI', () => {
  it('giờ lưu UTC hiện theo giờ Việt Nam', () => {
    render(<Theme><AiRunReport result={{ aiRun: run, aiRuns: [run, { ...run, at: '2026-12-22 18:13:48' }], ingestionMode: 'AI_VISION' } as unknown as UploadResponse} /></Theme>);
    expect(screen.getByText('23/12/2026 02:10')).toBeTruthy();
    expect(screen.queryByText('2026-12-22 19:10:51')).toBeNull();
  });
});
