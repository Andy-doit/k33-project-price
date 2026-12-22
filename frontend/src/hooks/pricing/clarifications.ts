'use client';

/** Câu hỏi làm rõ và trả lời */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi, isEditConflict } from '@/lib/api-client';
import { actorName } from '@/lib/assistant';
import type { BatchClarificationsResponse, RuleAnswer, SheetRulesView, BasicAllinView } from '@/types/pricing';
import { pricingKeys } from './keys';
import { refreshBatchData } from './review';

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
