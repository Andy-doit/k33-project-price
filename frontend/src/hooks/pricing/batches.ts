'use client';

/** Đợt bảng giá: danh sách, sheet, dòng giá, xem file gốc */
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { AssistantSummary, ExpiringTable, BatchItem, BatchItemsResponse, CandidateItem, BatchSheetSummary, BatchSummaryResponse, BatchDiffResponse, CandidateEditLog, UploadResponse, SheetPreviewResponse } from '@/types/pricing';
import { pricingKeys } from './keys';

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
      // Đọc lại thay toàn bộ dữ liệu của bảng (câu hỏi, quy tắc theo sheet, tóm tắt trợ lý...):
      // làm mới mọi truy vấn có mã bảng này, để không hiện câu hỏi cũ của lần đọc trước
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey.includes(batchId) });
    },
  });
}

/** enabled = false khi người dùng không được xem danh sách bảng giá (Sales chưa được xem giá vốn) */
export function useBatches(enabled = true) {
  return useQuery({
    queryKey: pricingKeys.batches,
    queryFn: ({ signal }) => fetchApi<BatchItem[]>('/api/v1/intake/batches', { signal }),
    enabled,
    // Có bảng đang lưu (file lớn tới khoảng một phút): hỏi lại để màn tự mở khi lưu xong
    refetchInterval: (q) => (q.state.data?.some((b) => b.saving) ? 2000 : false),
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
