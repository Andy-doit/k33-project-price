'use client';

import { Button } from '@/components/ui';
import { useConfirm } from '@/components/blocks/ConfirmDialog';
import { useAiConfig, useReparseBatchMutation } from '@/hooks/usePricingQueries';
import type { ToastNotice } from '@/types/pricing';

const EXCEL_FILE = /\.(xlsx|xlsm|xls)$/i;

/**
 * Màn hội thoại của một bảng Excel nạp lúc chưa có AI (máy chủ báo MISSING_KEY): nút đọc lại bằng AI ngay tại đây,
 * khỏi phải sang "Màn chi tiết". Chưa có key / AI tắt thì chỉ chỉ chỗ cấp key (bấm lúc này AI cũng không đọc được).
 */
export function AiRereadButton({ batchId, fileName, onNotify }: { batchId: string; fileName: string; onNotify: (n: ToastNotice) => void }) {
  const reparse = useReparseBatchMutation();
  const confirm = useConfirm();
  const { data: aiConfig } = useAiConfig();
  if (!EXCEL_FILE.test(fileName) || !aiConfig) return null;
  const aiReady = aiConfig.configured && aiConfig.enabled !== false;
  if (!aiReady) {
    return (
      <p className="mt-1 text-xs text-slate-600">
        Muốn AI rà ghi chú: {aiConfig.enabled === false ? 'bật AI' : 'lưu AI Key'} ở mục &quot;Cài đặt AI&quot; (nút trên cùng), rồi quay lại đây bấm &quot;Đọc lại bằng AI&quot;.
      </p>
    );
  }
  const pending = reparse.isPending;
  const run = async () => {
    if (pending) return;
    const ok = await confirm(
      'Đọc lại file bằng AI sẽ dựng lại toàn bộ giá và phụ phí. Câu đã trả lời, giá sửa tay và phụ phí đã duyệt được giữ nếu file vẫn đọc ra đúng số cũ; chỗ nào đọc ra số khác sẽ được báo để sửa lại. Mất khoảng 15 giây tới vài phút tuỳ số sheet. Tiếp tục?',
      { confirmLabel: 'Đọc lại bằng AI', danger: true },
    );
    if (!ok) return;
    try {
      const res = await reparse.mutateAsync(batchId);
      onNotify(
        res.aiUsed === false
          ? { type: 'error', message: res.aiWarning || 'AI vẫn chưa đọc được file. Kiểm tra lại mục "Cài đặt AI".' }
          : res.skippedEdits?.length
            ? { type: 'info', message: res.message }
            : { type: 'success', message: res.carriedEdits ? `AI đã đọc lại file, giữ ${res.carriedEdits} chỗ đã sửa / đã duyệt.` : 'AI đã đọc lại file.' },
      );
    } catch (err) {
      onNotify({ type: 'error', message: err instanceof Error ? err.message : 'Không đọc lại được.' });
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {/* Không dùng disabled: nút đang có tiêu điểm mà bị khoá thì tiêu điểm rơi về đầu trang */}
      <Button variant="secondary" size="1" type="button" aria-disabled={pending} className={pending ? 'opacity-60' : undefined} onClick={() => void run()}>
        {pending ? 'AI đang đọc…' : 'Đọc lại bằng AI'}
      </Button>
      <span role="status" className="text-xs text-slate-600">
        {pending ? 'AI đang đọc lại file, 15 giây tới vài phút. Đừng đóng trang.' : ''}
      </span>
    </div>
  );
}
