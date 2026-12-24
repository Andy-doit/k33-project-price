'use client';

/** Nạp file và theo dõi hàng đợi đọc file */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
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
  // Theo id, không theo số đếm: máy chủ bỏ bớt file đã xong cũ (giữ 24 giờ, tối đa 200) nên số đếm có thể đứng yên khi có file mới xong
  const finishedIds = query.data ? query.data.filter((j) => !isReading(j)).map((j) => j.id).join('|') : null;
  // Lần đầu thấy danh sách chỉ ghi nhận mốc: file đã đọc xong từ trước thì dữ liệu đã mới, không tải lại
  const seenFinished = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (finishedIds === null) return;
    const ids = finishedIds ? finishedIds.split('|') : [];
    const before = seenFinished.current;
    seenFinished.current = new Set(ids);
    if (before === null || ids.every((id) => before.has(id))) return;
    void queryClient.invalidateQueries({ queryKey: ['partners'] });
    void queryClient.invalidateQueries({ queryKey: pricingKeys.batches });
    void queryClient.invalidateQueries({ queryKey: pricingKeys.readiness });
  }, [finishedIds, queryClient]);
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
