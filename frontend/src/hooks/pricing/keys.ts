'use client';

/** Khóa cache dùng chung cho mọi truy vấn bảng giá */
export const pricingKeys = {
  readiness: ['readiness'] as const,
  aiConfig: ['ai-config'] as const,
  batches: ['batches'] as const,
  batchSheets: (batchId: string) => ['batch-sheets', batchId] as const,
  batchSummary: (batchId: string) => ['batch-summary', batchId] as const,
  batchClarifications: (batchId: string) => ['batch-clarifications', batchId] as const,
  sheetRules: (batchId: string) => ['sheet-rules', batchId] as const,
  basicAllin: (batchId: string, service: string) => ['basic-allin', batchId, service] as const,
  skills: (partnerId = '') => ['partner-skills', partnerId] as const,
  batchDiff: (batchId: string) => ['batch-diff', batchId] as const,
  assistant: (batchId: string) => ['assistant-summary', batchId] as const,
  batchItems: (batchId: string, filter: string, search: string, sheetName: string, offset: number, limit: number) =>
    ['batch-items', batchId, filter, search, sheetName, offset, limit] as const,
  itemLogs: (itemId: string) => ['item-logs', itemId] as const,
  ratesPage: (region: string, q: string, local: boolean, offset: number, limit: number) =>
    ['rates', 'page', region, q, local, offset, limit] as const,
  mandatoryFees: ['mandatory-fees'] as const,
  regionServices: ['region-services'] as const,
  zones: (country: string, carrier: string) => ['zones', country, carrier] as const,
};
