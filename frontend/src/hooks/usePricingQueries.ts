'use client';

import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchApi, isEditConflict } from '@/lib/api-client';
import { trackUpload } from '@/lib/upload-tray';
import { actorName } from '@/lib/assistant';
import type {
  ReadinessResponse,
  AssistantSummary,
  ExpiringTable,
  AiConfigStatus,
  AiProviderId,
  BatchItem,
  BatchItemsResponse,
  CandidateItem,
  BatchSheetSummary,
  BatchSummaryResponse,
  BatchDiffResponse,
  CandidateEditLog,
  UploadJob,
  UploadResponse,
  ImportModelOption,
  RateItem,
  ActiveMandatoryFeeItem,
  RegionsServicesResponse,
  QuoteResult,
  CompareQuotesResponse,
  QuoteSnapshotItem,
  FuelSurchargeRuleItem,
  SheetPreviewResponse,
  CountryZoneItem,
  CommodityRuleItem,
  FxRateConfigItem,
  ExcelNoteItem,
  SmartQueryResponse,
  ReplaceMode,
  BatchClarificationsResponse,
  PartnerSkillItem,
  RuleAnswer,
  SheetRulesView,
  BasicAllinView,
} from '@/types/pricing';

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
  rates: (region: string) => ['rates', region] as const,
  mandatoryFees: ['mandatory-fees'] as const,
  regionServices: ['region-services'] as const,
  zones: (country: string, carrier: string) => ['zones', country, carrier] as const,
};

export function useReadiness() {
  return useQuery({
    queryKey: pricingKeys.readiness,
    queryFn: ({ signal }) => fetchApi<ReadinessResponse>('/api/v1/health/readiness', { signal }),
    // Máy chủ bận đọc file lớn vài giây thì chưa coi là mất kết nối: thử lại 3 lần (1 s, 2 s, 4 s)
    retry: 3,
  });
}

export function useAiConfig() {
  return useQuery({
    queryKey: pricingKeys.aiConfig,
    queryFn: ({ signal }) => fetchApi<AiConfigStatus>('/api/v1/system/ai-config', { signal }),
    retry: 3,
  });
}

export function useAiModels(provider: AiProviderId, enabled: boolean) {
  return useQuery({
    queryKey: [...pricingKeys.aiConfig, 'models', provider],
    queryFn: ({ signal }) => fetchApi<string[]>(`/api/v1/system/ai-config/models?provider=${provider}`, { signal }),
    enabled,
    staleTime: 5 * 60_000,
    retry: 0,
  });
}

export function useSaveAiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { provider: AiProviderId; apiKey?: string; model?: string; validateConnection: boolean }) =>
      fetchApi<AiConfigStatus>('/api/v1/system/ai-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}

export function useTestAiConfigMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      fetchApi<AiConfigStatus>('/api/v1/system/ai-config/test', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}

export function useSetAiEnabledMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      fetchApi<AiConfigStatus>('/api/v1/system/ai-config/enabled', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
      void queryClient.invalidateQueries({ queryKey: ['import-models'] });
    },
  });
}

export function useClearAiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (provider: AiProviderId) =>
      fetchApi<AiConfigStatus>(`/api/v1/system/ai-config?provider=${provider}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}

export function useReparseBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) =>
      fetchApi<UploadResponse>(`/api/v1/intake/batches/${batchId}/reparse`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: (_d, batchId) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: ['batch-items'] });
      void queryClient.invalidateQueries({ queryKey: ['batch-sheets'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.aiConfig });
    },
  });
}

/** enabled = false khi người dùng không được xem danh sách bảng giá (Sales chưa được xem giá vốn) */
export function useBatches(enabled = true) {
  return useQuery({
    queryKey: pricingKeys.batches,
    queryFn: ({ signal }) => fetchApi<BatchItem[]>('/api/v1/intake/batches', { signal }),
    enabled,
  });
}

export interface ReplacedFile {
  name: string;
  effective_from: string | null;
  /** Sheet giá của file đang dùng mà file mới không có */
  lost_sheets: string[];
}

export interface ReplacePreview {
  effective_from: string | null;
  same: ReplacedFile[];
  other: ReplacedFile[];
}

export function useReplacePreview(batchId: string) {
  return useQuery({
    queryKey: [...pricingKeys.batches, batchId, 'replace-preview'],
    queryFn: ({ signal }) =>
      fetchApi<ReplacePreview>(`/api/v1/intake/batches/${batchId}/replace-preview`, { signal }),
    enabled: Boolean(batchId),
  });
}

export function useBatchSheets(batchId: string) {
  return useQuery({
    queryKey: pricingKeys.batchSheets(batchId),
    queryFn: ({ signal }) =>
      fetchApi<BatchSheetSummary[]>(`/api/v1/intake/batches/${batchId}/sheets`, { signal }),
    enabled: Boolean(batchId),
  });
}

export function useBatchSummary(batchId: string) {
  return useQuery({
    queryKey: pricingKeys.batchSummary(batchId),
    queryFn: ({ signal }) =>
      fetchApi<BatchSummaryResponse>(`/api/v1/intake/batches/${batchId}/summary`, { signal }),
    enabled: Boolean(batchId),
  });
}

export function useBatchDiff(batchId: string, enabled: boolean) {
  return useQuery({
    queryKey: pricingKeys.batchDiff(batchId),
    queryFn: ({ signal }) =>
      fetchApi<BatchDiffResponse>(`/api/v1/intake/batches/${batchId}/diff`, { signal }),
    enabled: Boolean(batchId) && enabled,
  });
}

/** Tóm tắt cho trợ lý bảng giá: việc còn chặn duyệt, giá đổi, câu tự trả lời */
export function useAssistantSummary(batchId: string) {
  return useQuery({
    queryKey: pricingKeys.assistant(batchId),
    queryFn: ({ signal }) => fetchApi<AssistantSummary>(`/api/v1/intake/batches/${batchId}/assistant`, { signal }),
    enabled: Boolean(batchId),
  });
}

/** Bảng giá đang dùng sắp hết hạn (hoặc đã hết hạn) */
export function useExpiringTables(days = 7) {
  return useQuery({
    queryKey: ['expiring-tables', days],
    queryFn: ({ signal }) => fetchApi<ExpiringTable[]>(`/api/v1/intake/active-tables/expiring?days=${days}`, { signal }),
  });
}

export function useBatchItems(
  batchId: string,
  statusFilter: string,
  search: string,
  sheetName: string,
  offset: number,
  limit = 50,
) {
  return useQuery({
    queryKey: pricingKeys.batchItems(batchId, statusFilter, search, sheetName, offset, limit),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        status_filter: statusFilter,
        limit: String(limit),
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      if (sheetName.trim()) params.set('sheet_name', sheetName.trim());
      return fetchApi<BatchItemsResponse>(
        `/api/v1/intake/batches/${batchId}/items?${params.toString()}`,
        { signal },
      );
    },
    enabled: Boolean(batchId),
    placeholderData: keepPreviousData,
  });
}

export function useItemLogs(itemId: string | null) {
  return useQuery({
    queryKey: pricingKeys.itemLogs(itemId || ''),
    queryFn: ({ signal }) =>
      fetchApi<CandidateEditLog[]>(`/api/v1/intake/items/${itemId}/logs`, { signal }),
    enabled: Boolean(itemId),
  });
}

/** Toàn bộ dòng giá của một sheet (gom nhiều trang) để dựng bảng dạng Excel. Key bắt đầu bằng 'batch-items' nên tự làm mới khi sửa. */
export function useAllSheetItems(batchId: string, sheetName: string, enabled: boolean) {
  return useQuery({
    queryKey: ['batch-items', 'all-in-sheet', batchId, sheetName] as const,
    queryFn: async ({ signal }) => {
      const out: CandidateItem[] = [];
      const pageSize = 200;
      for (let offset = 0; offset < 20000; offset += pageSize) {
        const params = new URLSearchParams({
          status_filter: 'ALL',
          limit: String(pageSize),
          offset: String(offset),
          sheet_name: sheetName,
        });
        const page = await fetchApi<BatchItemsResponse>(
          `/api/v1/intake/batches/${batchId}/items?${params.toString()}`,
          { signal },
        );
        out.push(...page.items);
        if (page.items.length < pageSize || out.length >= page.total) break;
      }
      return out;
    },
    enabled: enabled && Boolean(batchId) && Boolean(sheetName),
  });
}

export function useSheetPreview(
  batchId: string,
  sheet: string,
  cell: string,
  row: number,
  col: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['sheet-preview', batchId, sheet, cell, row, col] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        sheet,
        cell,
        row: String(row),
        col: String(col),
      });
      return fetchApi<SheetPreviewResponse>(
        `/api/v1/intake/batches/${batchId}/sheet-preview?${params.toString()}`,
        { signal },
      );
    },
    enabled: enabled && Boolean(batchId),
  });
}

export interface SourceSearchResponse {
  sheets: Array<{ name: string; rows: number }>;
  results: Array<{ sheet: string; row: number; cells: Array<{ address: string; value: string }> }>;
  total: number;
  offset: number;
  limit: number;
}

/** Tìm chữ hoặc xem từng dòng của file Excel gốc. */
export function useSourceSearch(batchId: string, query: { q: string; sheet: string; offset: number; row: number }) {
  return useQuery({
    queryKey: ['source-search', batchId, query] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ q: query.q, sheet: query.sheet, offset: String(query.offset), row: String(query.row) });
      return fetchApi<SourceSearchResponse>(`/api/v1/intake/batches/${batchId}/source-search?${params.toString()}`, { signal });
    },
    placeholderData: (previous) => previous,
  });
}

export function useRates(region: string, enabled: boolean) {
  return useQuery({
    queryKey: pricingKeys.rates(region),
    queryFn: ({ signal }) =>
      fetchApi<RateItem[]>(`/api/v1/rates?region=${encodeURIComponent(region)}&max_weight=10000`, { signal }),
    enabled,
  });
}

export function useActiveMandatoryFees(enabled: boolean) {
  return useQuery({
    queryKey: pricingKeys.mandatoryFees,
    queryFn: ({ signal }) => fetchApi<ActiveMandatoryFeeItem[]>('/api/v1/rates/mandatory-fees', { signal }),
    enabled,
  });
}

export function useCommodities(draftBatchId = '') {
  return useQuery({
    queryKey: ['commodities', draftBatchId] as const,
    queryFn: ({ signal }) =>
      fetchApi<CommodityRuleItem[]>(
        `/api/v1/catalog/surcharges/commodities${draftBatchId ? `?batch_id=${encodeURIComponent(draftBatchId)}` : ''}`,
        { signal },
      ),
  });
}

export function useFxRates() {
  return useQuery({
    queryKey: ['fx-rates'] as const,
    queryFn: ({ signal }) => fetchApi<FxRateConfigItem[]>('/api/v1/catalog/fx-rates', { signal }),
  });
}

export function useUpsertFxRateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { currency: string; rate_to_vnd: number; actor_name?: string; confirm_unusual?: boolean }) =>
      fetchApi<FxRateConfigItem>(`/api/v1/catalog/fx-rates/${encodeURIComponent(payload.currency)}`, {
        method: 'PUT',
        body: JSON.stringify({ rate_to_vnd: payload.rate_to_vnd, actor_name: payload.actor_name, confirm_unusual: payload.confirm_unusual }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fx-rates'] });
    },
  });
}

export function useExcelNotes(partnerId?: string, sheetName?: string, enabled = true) {
  return useQuery({
    queryKey: ['excel-notes', partnerId || '', sheetName || ''] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (partnerId?.trim()) params.set('partner_id', partnerId.trim());
      if (sheetName?.trim()) params.set('sheet_name', sheetName.trim());
      return fetchApi<ExcelNoteItem[]>(`/api/v1/catalog/excel-notes?${params.toString()}`, { signal });
    },
    enabled,
  });
}

export function useRegionServices(draftBatchId = '') {
  return useQuery({
    queryKey: [...pricingKeys.regionServices, draftBatchId],
    queryFn: ({ signal }) =>
      fetchApi<RegionsServicesResponse>(
        `/api/v1/rates/regions${draftBatchId ? `?batch_id=${encodeURIComponent(draftBatchId)}` : ''}`,
        { signal },
      ),
  });
}

export function useCountryZones(country: string, carrier: string, enabled: boolean) {
  return useQuery({
    queryKey: pricingKeys.zones(country, carrier),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (country.trim()) params.set('country', country.trim());
      if (carrier && carrier !== 'ALL') params.set('carrier', carrier);
      return fetchApi<CountryZoneItem[]>(`/api/v1/catalog/zones?${params.toString()}`, { signal });
    },
    enabled,
  });
}

/** Nhà cung cấp có sẵn và nhà từng nạp file, mã đúng như lúc đọc file giá. */
export function usePartners() {
  return useQuery({
    queryKey: ['partners'],
    queryFn: () => fetchApi<Array<{ id: string; name: string }>>('/api/v1/guidance/partners'),
  });
}

export function useImportModels() {
  return useQuery({
    queryKey: ['import-models'],
    queryFn: () => fetchApi<ImportModelOption[]>('/api/v1/system/ai-config/import-models'),
  });
}

const isReading = (job: UploadJob) => job.status === 'QUEUED' || job.status === 'RUNNING';

/** Tiến độ đọc file; chỉ hỏi liên tục khi còn file đang chờ hoặc đang đọc. */
export function useUploadJobs() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['upload-jobs'],
    queryFn: () => fetchApi<UploadJob[]>('/api/v1/intake/uploads'),
    refetchInterval: (q) => (q.state.data?.some(isReading) ? 1500 : false),
  });
  const finished = (query.data ?? []).filter((j) => !isReading(j)).length;
  useEffect(() => {
    if (finished === 0) return;
    void queryClient.invalidateQueries({ queryKey: ['partners'] });
    void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
    void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
  }, [finished, queryClient]);
  return query;
}

export function useUploadFileMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, partnerId, model }: { file: File; partnerId: string; model?: string }) => {
      const formData = new FormData();
      formData.append('file', file);
      return fetchApi<UploadJob>(
        `/api/v1/intake/uploads?partner_id=${encodeURIComponent(partnerId)}${model ? `&model=${encodeURIComponent(model)}` : ''}`,
        { method: 'POST', body: formData },
      );
    },
    onSuccess: (job, { file }) => {
      // Mọi lượt gửi đều hiện ở khung tiến độ góc dưới phải, kể cả khi người dùng chuyển màn
      trackUpload(job.id, file);
      return queryClient.invalidateQueries({ queryKey: ['upload-jobs'] });
    },
  });
}

export function useFindingReviewMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, keys, done }: { batchId: string; keys: string[]; done: boolean }) =>
      fetchApi<{ updated: number; done: boolean }>(`/api/v1/intake/batches/${batchId}/finding-reviews`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // Ghi ai đã xác nhận; chưa có đăng nhập nên lấy tên gõ gần nhất trên máy này
        body: JSON.stringify({ keys, done, reviewer_name: actorName() }),
      }),
    onSuccess: (_res, { batchId }) =>
      queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(batchId) }),
  });
}

/** Giá trị một dòng cước người sửa đang thấy (gửi kèm để máy chủ phát hiện sửa đè) */
export interface ItemExpectedValues {
  base_rate?: number | null;
  fuel_status?: string | null;
  fuel_rate_percent?: number | null;
  vat_status?: string | null;
  vat_rate_percent?: number | null;
}

/** Người khác vừa sửa: tải lại dữ liệu đợt để màn hình hiện giá trị mới */
function refreshBatchData(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ['batch-items'] });
  void queryClient.invalidateQueries({ queryKey: ['batch-sheets'] });
  void queryClient.invalidateQueries({ queryKey: ['batch-summary'] });
  void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
}

export function useEditItemMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      base_rate,
      fuel_status,
      fuel_rate_percent,
      vat_status,
      vat_rate_percent,
      notes,
      expected,
    }: {
      id: string;
      base_rate: number;
      fuel_status: string;
      fuel_rate_percent?: number;
      vat_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
      vat_rate_percent?: number | null;
      notes: string;
      /** Giá trị đang thấy trên màn hình; máy chủ từ chối (409) nếu người khác vừa đổi */
      expected?: ItemExpectedValues;
    }) =>
      fetchApi<{ status: string }>(`/api/v1/intake/items/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          base_rate,
          fuel_status,
          fuel_rate_percent,
          vat_status,
          vat_rate_percent,
          notes,
          editor_name: actorName(),
          expected,
        }),
      }),
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['batch-items'] });
      void queryClient.invalidateQueries({ queryKey: ['batch-sheets'] });
      void queryClient.invalidateQueries({ queryKey: ['batch-summary'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.itemLogs(variables.id) });
    },
  });
}

export function useBulkEditItemsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      batchId,
      itemIds,
      sheetName,
      fuelStatus,
      fuelRatePercent,
      vatStatus,
      vatRatePercent,
      expectedItems,
    }: {
      batchId: string;
      itemIds?: string[];
      sheetName?: string;
      fuelStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
      fuelRatePercent?: number;
      vatStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';
      vatRatePercent?: number | null;
      /** Theo id dòng: giá trị đang thấy; máy chủ từ chối cả đợt (409) nếu có dòng vừa bị đổi */
      expectedItems?: Record<string, ItemExpectedValues>;
    }) =>
      fetchApi<{ status: string; updatedCount: number }>(
        `/api/v1/intake/batches/${batchId}/items/bulk`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            item_ids: itemIds,
            sheet_name: sheetName,
            fuel_status: fuelStatus,
            fuel_rate_percent: fuelRatePercent,
            vat_status: vatStatus,
            vat_rate_percent: vatRatePercent,
            editor_name: actorName(),
            expected_items: expectedItems,
          }),
        },
      ),
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['batch-items'] });
      void queryClient.invalidateQueries({ queryKey: ['batch-sheets'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
    },
  });
}

export function useReviewSurchargeRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ruleId,
      rule_status,
      surcharge_amount,
      surcharge_unit,
      currency,
      min_surcharge_amount,
      tier_amounts,
      notes,
    }: {
      ruleId: string;
      batchId: string;
      rule_status: 'APPROVED' | 'HOLD' | 'PENDING_REVIEW' | 'NEED_REVIEW';
      surcharge_amount?: number;
      surcharge_unit?: string;
      currency?: string;
      min_surcharge_amount?: number;
      tier_amounts?: Record<string, number | number[] | undefined>;
      notes?: string;
    }) =>
      fetchApi<{ status: string; message: string; rule_status: string }>(
        `/api/v1/intake/surcharges/${ruleId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            rule_status,
            surcharge_amount,
            surcharge_unit,
            currency,
            min_surcharge_amount,
            tier_amounts,
            notes,
            reviewer_name: actorName(),
          }),
        },
      ),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['excel-notes'] });
      void queryClient.invalidateQueries({ queryKey: ['commodities'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.mandatoryFees });
    },
  });
}

export function useBulkReviewRulesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, rule_ids, rule_status }: { batchId: string; rule_ids: string[]; rule_status: 'APPROVED' | 'HOLD' }) =>
      fetchApi<{ updated: number; skipped: Array<{ id: string; name: string; reason: string }> }>(
        `/api/v1/intake/batches/${batchId}/surcharges/bulk`,
        { method: 'PATCH', body: JSON.stringify({ rule_ids, rule_status, reviewer_name: actorName() }) },
      ),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchClarifications(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['excel-notes'] });
      void queryClient.invalidateQueries({ queryKey: ['commodities'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.mandatoryFees });
    },
  });
}

export function useApproveBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      batchId,
      replaceMode,
      effectiveFrom,
      effectiveTo,
      reviewerName,
    }: {
      batchId: string;
      replaceMode: ReplaceMode;
      effectiveFrom?: string;
      effectiveTo?: string;
      /** Người duyệt gõ trên màn; không tự điền tên thay người dùng */
      reviewerName: string;
    }) =>
      fetchApi<{ status: string; handoff_message: string }>(`/api/v1/intake/batches/${batchId}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          reviewer_name: reviewerName.trim(),
          replace_mode: replaceMode,
          effective_from: effectiveFrom || undefined,
          effective_to: effectiveTo || undefined,
        }),
      }),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
    },
  });
}

export function useActivateBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      batchId,
      replaceMode,
      effectiveFrom,
      effectiveTo,
      reviewerName,
    }: {
      batchId: string;
      replaceMode: ReplaceMode;
      effectiveFrom?: string;
      effectiveTo?: string;
      reviewerName: string;
    }) =>
      fetchApi<{ status: string; handoff_message: string }>(`/api/v1/intake/batches/${batchId}/activate`, {
        method: 'POST',
        body: JSON.stringify({
          reviewer_name: reviewerName.trim(),
          replace_mode: replaceMode,
          effective_from: effectiveFrom || undefined,
          effective_to: effectiveTo || undefined,
        }),
      }),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['rates'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.mandatoryFees });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.regionServices });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
    },
  });
}

export function useCloneRevisionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) =>
      fetchApi<{ id: string; batch_code: string; version_number: number; message: string }>(
        `/api/v1/intake/batches/${batchId}/clone-revision`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: ['batch-items'] });
      void queryClient.invalidateQueries({ queryKey: ['batch-sheets'] });
    },
  });
}

export function useRejectBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, reviewerName }: { batchId: string; reviewerName: string }) =>
      fetchApi<{ message: string }>(`/api/v1/intake/batches/${batchId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reviewer_name: reviewerName.trim() }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
    },
  });
}

export function useSimulateQuoteMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      /** Người xem được giá vốn gửi mã dịch vụ + tuyến; người không xem được gửi option_ref từ kết quả so sánh */
      service_code?: string;
      region?: string;
      option_ref?: string;
      /** Khách nhận báo giá; bỏ trống = khách lẻ */
      customer_id?: string;
      /** Phiếu trả lời yêu cầu báo giá nào của khách */
      request_id?: string;
      weight_kg: number;
      length_cm?: number;
      width_cm?: number;
      height_cm?: number;
      commodity_code?: string;
      item_count?: number;
      package_count?: number;
      destination_zip?: string;
      require_vat: boolean;
      ship_date?: string;
      country?: string;
      batch_id?: string;
      cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';
      markup_percent?: number;
    }) =>
      fetchApi<QuoteResult>('/api/v1/quotes/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['quote-snapshots'] });
    },
  });
}

export function useSmartQueryQuotesMutation() {
  return useMutation({
    mutationFn: (payload: {
      query: string;
      weight_kg?: number;
      require_vat?: boolean;
      markup_percent?: number;
      ship_date?: string;
    }) =>
      fetchApi<SmartQueryResponse>('/api/v1/quotes/smart-query', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });
}

export function useQuoteSnapshots(search: string, customerId = '') {
  return useQuery({
    queryKey: ['quote-snapshots', search, customerId] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (customerId) params.set('customer_id', customerId);
      return fetchApi<QuoteSnapshotItem[]>(`/api/v1/quotes/snapshots?${params.toString()}`, { signal });
    },
  });
}

export function useCompareQuotesMutation() {
  return useMutation({
    mutationFn: (payload: {
      region: string;
      customer_id?: string;
      country?: string;
      weight_kg: number;
      length_cm?: number;
      width_cm?: number;
      height_cm?: number;
      commodity_code?: string;
      item_count?: number;
      package_count?: number;
      destination_zip?: string;
      require_vat: boolean;
      ship_date?: string;
      batch_id?: string;
      cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';
      markup_percent?: number;
    }) =>
      fetchApi<CompareQuotesResponse>('/api/v1/quotes/compare', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });
}


export function useFuelSurcharges(partnerId = '') {
  return useQuery({
    queryKey: ['fuel-surcharges', partnerId] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (partnerId.trim()) params.set('partner_id', partnerId.trim());
      return fetchApi<FuelSurchargeRuleItem[]>(
        `/api/v1/catalog/surcharges/fuel?${params.toString()}`,
        { signal },
      );
    },
  });
}

export function useCreateFuelSurchargeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      partner_id: string;
      account_code?: string;
      service_code?: string;
      target_region: string;
      surcharge_amount: number;
      combination_mode: 'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE';
      effective_from?: string;
      effective_to?: string;
      confirmation_channel: 'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE';
      confirmation_ref: string;
      evidence_notes?: string;
    }) =>
      fetchApi<{ id: string; version: number; rule_status: string; message: string }>(
        '/api/v1/catalog/surcharges/fuel',
        { method: 'POST', body: JSON.stringify(payload) },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['fuel-surcharges'] });
    },
  });
}

export function useFuelSurchargeActionMutation(action: 'approve' | 'activate' | 'hold') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchApi<{ id: string; rule_status: string; message: string }>(
        `/api/v1/catalog/surcharges/fuel/${id}/${action}`,
        { method: 'POST', body: JSON.stringify({}) },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['fuel-surcharges'] });
    },
  });
}

export function useBatchClarifications(batchId: string) {
  return useQuery({
    queryKey: pricingKeys.batchClarifications(batchId),
    queryFn: ({ signal }) =>
      fetchApi<BatchClarificationsResponse>(`/api/v1/intake/batches/${batchId}/clarifications`, {
        signal,
      }),
    enabled: Boolean(batchId),
  });
}

export function useSheetRules(batchId: string, enabled = true) {
  return useQuery({
    queryKey: pricingKeys.sheetRules(batchId),
    queryFn: ({ signal }) => fetchApi<SheetRulesView>(`/api/v1/intake/batches/${batchId}/sheet-rules`, { signal }),
    enabled: Boolean(batchId) && enabled,
  });
}

/** Basic All-in của một dịch vụ; service rỗng thì máy chủ chọn dịch vụ đầu tiên */
export function useBasicAllin(batchId: string, service: string, enabled = true) {
  return useQuery({
    queryKey: pricingKeys.basicAllin(batchId, service),
    queryFn: ({ signal }) =>
      fetchApi<BasicAllinView>(`/api/v1/quotes/basic-allin/${batchId}${service ? `?service=${encodeURIComponent(service)}` : ''}`, { signal }),
    enabled: Boolean(batchId) && enabled,
    placeholderData: (prev) => prev,
  });
}

/** Trả lời nhiều câu một lần (xác nhận gợi ý của đại lý, chép từ sheet giống, chốt cả một sheet) */
export function useAnswerManyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, answers }: { batchId: string; answers: RuleAnswer[] }) =>
      fetchApi<{ answered: number; failed: Array<{ question_id: string; message: string }> }>(
        `/api/v1/intake/batches/${batchId}/clarifications/answer-many`,
        { method: 'POST', body: JSON.stringify({ answers, editor_name: actorName() }) },
      ),
    onSettled: (_d, _e, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.sheetRules(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['basic-allin', vars.batchId] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchClarifications(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.assistant(vars.batchId) });
      refreshBatchData(queryClient);
    },
  });
}

export interface AnswerPreview {
  preview: true;
  preview_token: string;
  summary_vi: string;
  action: string;
  scope_sheet: string | null;
}

export function useAnswerClarificationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      batchId,
      questionId,
      selected_option_value,
      free_text_answer,
      save_to_skill = true,
      apply_to_all_same_category = false,
      payload,
      preview,
      preview_token,
      expected_answered_at,
    }: {
      batchId: string;
      questionId: string;
      selected_option_value?: string;
      free_text_answer?: string;
      payload?: Record<string, unknown>;
      save_to_skill?: boolean;
      apply_to_all_same_category?: boolean;
      /** true: chỉ xem hệ thống hiểu câu gõ tay thế nào, chưa ghi */
      preview?: boolean;
      preview_token?: string;
      /** true khi ghi cả nhóm: chỉ tải lại ở mục cuối, không tải lại sau từng mục */
      skipRefresh?: boolean;
      /** answered_at của câu đang thấy (null = chưa ai trả lời); máy chủ từ chối (409) nếu vừa có người trả lời */
      expected_answered_at?: string | null;
    }) =>
      fetchApi<BatchClarificationsResponse & Partial<AnswerPreview>>(
        `/api/v1/intake/batches/${batchId}/clarifications/${questionId}/answer`,
        {
          method: 'POST',
          body: JSON.stringify({
            selected_option_value,
            free_text_answer,
            payload,
            save_to_skill,
            apply_to_all_same_category,
            editor_name: actorName(),
            preview,
            preview_token,
            // mặc định lấy đúng câu hỏi màn hình đang hiện (trong bộ nhớ đệm) để máy chủ phát hiện người khác vừa trả lời
            expected_answered_at:
              expected_answered_at !== undefined
                ? expected_answered_at
                : queryClient
                    .getQueryData<BatchClarificationsResponse>(pricingKeys.batchClarifications(batchId))
                    ?.questions.find((q) => q.id === questionId)?.answered_at,
          }),
        },
      ),
    onError: (err, vars) => {
      if (!isEditConflict(err)) return;
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchClarifications(vars.batchId) });
      refreshBatchData(queryClient);
    },
    onSuccess: (_d, vars) => {
      if (vars.preview || vars.skipRefresh) return; // xem trước chưa ghi gì; ghi cả nhóm thì tải lại một lần ở cuối
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchClarifications(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.sheetRules(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['basic-allin', vars.batchId] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['batch-items'] });
      void queryClient.invalidateQueries({ queryKey: ['batch-sheets'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
    },
  });
}

export function useGeneratePartnerSkillMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, created_by = actorName() }: { batchId: string; created_by?: string }) =>
      fetchApi<PartnerSkillItem>(`/api/v1/intake/batches/${batchId}/clarifications/generate-skill`, {
        method: 'POST',
        body: JSON.stringify({ created_by }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.skills() });
    },
  });
}

export function usePartnerSkills(partnerId = '') {
  return useQuery({
    queryKey: pricingKeys.skills(partnerId),
    queryFn: ({ signal }) =>
      fetchApi<PartnerSkillItem[]>(
        `/api/v1/skills${partnerId ? `?partner_id=${encodeURIComponent(partnerId)}` : ''}`,
        { signal },
      ),
  });
}

export function useUpdateSkillStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ skillId, status }: { skillId: string; status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED' }) =>
      fetchApi<PartnerSkillItem>(`/api/v1/skills/${skillId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.skills() });
    },
  });
}

export function useDeleteSkillMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (skillId: string) =>
      fetchApi<{ deleted: boolean; id: string }>(`/api/v1/skills/${skillId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.skills() });
    },
  });
}

/** Chữ tiêu đề gốc phía trên từng cột giá của một sheet (để cột hiện đúng nghĩa như trong file Excel). */
export function useSheetHeaders(batchId: string, sheetName: string, enabled: boolean) {
  return useQuery({
    queryKey: ['sheet-headers', batchId, sheetName] as const,
    queryFn: ({ signal }) =>
      fetchApi<{ sheet_name: string; columns: Record<string, string[]> }>(
        `/api/v1/intake/batches/${batchId}/sheet-headers?sheet=${encodeURIComponent(sheetName)}`,
        { signal },
      ),
    enabled: enabled && Boolean(batchId) && Boolean(sheetName),
    staleTime: 5 * 60 * 1000,
  });
}

/** Tuyến đang có giá (không kèm giá), cho ô chọn tuyến ở màn so sánh */
export function useQuoteRegions() {
  return useQuery({
    queryKey: ['quotes', 'regions'] as const,
    queryFn: ({ signal }) => fetchApi<string[]>('/api/v1/quotes/regions', { signal }),
  });
}

export interface PricingPolicyTier {
  id: string;
  customer_id: string | null;
  region: string | null;
  markup_percent: number;
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

export const pricingPolicyKey = ['pricing-policies'] as const;

/** Mức lời theo chính sách (khách + tuyến → khách → tuyến → mặc định) */
export function usePricingPolicies() {
  return useQuery({
    queryKey: pricingPolicyKey,
    queryFn: ({ signal }) => fetchApi<PricingPolicyTier[]>('/api/v1/pricing-policies', { signal }),
  });
}

/** Mức lời chính sách cho một tuyến (chưa có khách); null = chưa đặt */
export function policyPercentFor(tiers: PricingPolicyTier[] | undefined, region: string | null, customerId: string | null = null): number | null {
  if (!tiers) return null;
  const r = region && region !== 'ALL' ? region : null;
  const find = (c: string | null, reg: string | null) => tiers.find((t) => t.customer_id === c && t.region === reg)?.markup_percent;
  return (customerId && r ? find(customerId, r) : undefined) ?? (customerId ? find(customerId, null) : undefined) ?? (r ? find(null, r) : undefined) ?? find(null, null) ?? null;
}
