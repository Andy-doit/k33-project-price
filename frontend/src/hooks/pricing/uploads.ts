'use client';

/** Nạp file và theo dõi hàng đợi đọc file */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchApi } from '@/lib/api-client';
import { trackUpload } from '@/lib/upload-tray';
import type { UploadJob } from '@/types/pricing';
import { pricingKeys } from './keys';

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
