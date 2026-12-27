import { CheckCircle2, Play } from 'lucide-react';
import { Input, Select, Button } from '@/components/ui';
import { type ReplaceMode } from '@/types/pricing';
import { formatBatchStatus } from '@/lib/labels';
import type { IntakeGateModel } from './useIntakeGate';
import { ReplaceWarning } from './ReplaceWarning';
import { ReviewerFields } from '@/components/blocks/ReviewerFields';

export function LockBanners({ model }: { model: IntakeGateModel }) {
  const {
    replaceMode, setReplaceMode, effectiveFrom, setEffectiveFrom, confirmAction, setConfirmAction,
    currentBatch, isBatchLocked, activateMutation, cloneMutation, handleCloneRevision, revisionLabel,
    handleActivateBatch, reviewerName, setReviewerName, signer,
  } = model;
  return (
    <>
      {/* Lifecycle Lock Banners (APPROVED != ACTIVE per B02 §3 & DA-CP03/Q08) */}
        {isBatchLocked && currentBatch && ['APPROVED', 'SCHEDULED'].includes(currentBatch.batch_status) && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 border border-blue-200 px-4 py-3 rounded-lg text-xs text-blue-950">
            <div className="space-y-1 max-w-2xl">
              <div className="font-bold flex items-center gap-1.5 text-blue-900">
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  Đã duyệt — CHƯA áp dụng
                </span>
              </div>
              <p className="text-[11px] text-blue-900">
                Bộ phận bán hàng chưa thấy bảng giá này cho tới khi bạn bấm <strong>Áp dụng bảng giá</strong>.
              </p>
            </div>
            {/* min-w-0 thay shrink-0: màn hẹp thì các nút xuống dòng trong khung, không tràn ra ngoài */}
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2 bg-white/80 border border-blue-200 px-2.5 py-1.5 rounded-lg">
                <label htmlFor="act-eff-from" className="text-[11px] font-semibold text-slate-600">
                  Hiệu lực từ:
                </label>
                <Input
                  id="act-eff-from"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
                <Select
                  aria-label="Chế độ thay thế khi áp dụng"
                  value={replaceMode}
                  onChange={(e) => setReplaceMode(e.target.value as ReplaceMode)}
                >
                  <option value="REPLACE_SAME">Thay bảng cũ cùng dịch vụ</option>
                  <option value="REPLACE_ALL">Thay mọi bảng của đại lý này</option>
                  <option value="KEEP_OLD">Giữ song song bản cũ</option>
                </Select>
              </div>
              {currentBatch && <ReplaceWarning batchId={currentBatch.id} mode={replaceMode} effectiveFrom={effectiveFrom} />}
              <ReviewerFields name={reviewerName} onNameChange={setReviewerName} className="bg-white/80 rounded-lg border border-blue-200 px-2.5 py-1.5" />
              {confirmAction === 'ACTIVATE' ? (
                <div className="flex items-center gap-2 bg-white border border-blue-300 px-3 py-1.5 rounded-lg">
                  <span className="font-bold text-blue-900">Áp dụng bảng giá này?</span>
                  <Button variant="primary" size="1"
                    type="button"
                    disabled={activateMutation.isPending}
                    onClick={() => void handleActivateBatch()}
                  >
                    {activateMutation.isPending ? 'Đang kích hoạt...' : 'Xác nhận Kích hoạt'}
                  </Button>
                  <Button variant="secondary" size="1"
                    type="button"
                    onClick={() => setConfirmAction(null)}
                  >
                    Thôi
                  </Button>
                </div>
              ) : (
                <Button variant="primary"
                  type="button"
                  disabled={!signer}
                  title={!signer ? 'Gõ tên người áp dụng trước' : undefined}
                  onClick={() => setConfirmAction('ACTIVATE')}
                >
                  <Play className="w-3.5 h-3.5" /> Áp dụng bảng giá
                </Button>
              )}
              <Button variant="secondary"
                type="button"
                disabled={cloneMutation.isPending}
                onClick={() => void handleCloneRevision()}
              >
                {cloneMutation.isPending
                  ? 'Đang tạo bản nháp...'
                  : revisionLabel}
              </Button>
            </div>
          </div>
        )}

        {isBatchLocked &&
          currentBatch &&
          !['AI_UNAVAILABLE', 'INGESTING', 'APPROVED', 'SCHEDULED', 'ACTIVE'].includes(currentBatch.batch_status) && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 border border-amber-200 px-4 py-2.5 rounded-lg text-xs text-amber-950">
            <div>
              <strong>
                Bảng giá này đang ở trạng thái &ldquo;{formatBatchStatus(currentBatch.batch_status, currentBatch)}&rdquo;
              </strong>{' '}
              nên đã khóa sửa trực tiếp.
            </div>
            <Button variant="dark"
              type="button"
              disabled={cloneMutation.isPending}
              onClick={() => void handleCloneRevision()}
              className="shrink-0"
            >
              {cloneMutation.isPending
                ? 'Đang tạo bản nháp...'
                : revisionLabel}
            </Button>
          </div>
        )}
    </>
  );
}
