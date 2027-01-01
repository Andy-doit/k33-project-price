'use client';

/** Sửa dòng, duyệt phụ phí, duyệt / áp dụng / từ chối đợt */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi, isEditConflict } from '@/lib/api-client';
import { actorName } from '@/lib/assistant';
import type { ReplaceMode } from '@/types/pricing';

import { pricingKeys } from './keys';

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
export function refreshBatchData(queryClient: ReturnType<typeof useQueryClient>) {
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
      confirm_unusual,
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
      /** Đã xác nhận giá lệch xa giá đang có; không gửi thì máy chủ trả "Giá bất thường" để hỏi lại */
      confirm_unusual?: boolean;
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
          confirm_unusual,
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
      charge_for,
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
      charge_for?: 'ALL_SHIPMENTS' | 'WHEN_SELECTED';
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
            charge_for,
            notes,
            reviewer_name: actorName(),
          }),
        },
      ),
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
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
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchClarifications(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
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
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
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
      expectedStatus,
    }: {
      batchId: string;
      replaceMode: ReplaceMode;
      effectiveFrom?: string;
      effectiveTo?: string;
      reviewerName: string;
      /** Trạng thái bảng màn hình đang thấy; người khác vừa đổi thì máy chủ báo 409 thay vì ghi đè */
      expectedStatus?: 'APPROVED' | 'SCHEDULED';
    }) =>
      fetchApi<{ status: string; handoff_message: string }>(`/api/v1/intake/batches/${batchId}/activate`, {
        method: 'POST',
        body: JSON.stringify({
          reviewer_name: reviewerName.trim(),
          replace_mode: replaceMode,
          effective_from: effectiveFrom || undefined,
          effective_to: effectiveTo || undefined,
          expected_status: expectedStatus,
        }),
      }),
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batchSummary(vars.batchId) });
      void queryClient.invalidateQueries({ queryKey: ['rates'] });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.mandatoryFees });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.regionServices });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
      // Bảng mới thay hoặc nối tiếp bảng sắp hết hạn: danh sách hết hạn và chuông báo đổi ngay (F269)
      void queryClient.invalidateQueries({ queryKey: ['expiring-tables'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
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
    // Bị chặn vì người khác vừa tạo bản sửa (F274): tải lại danh sách để nút chuyển thành "Mở bản vN đang sửa"
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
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
    onError: (err) => {
      if (isEditConflict(err)) refreshBatchData(queryClient);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
      void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
    },
  });
}
