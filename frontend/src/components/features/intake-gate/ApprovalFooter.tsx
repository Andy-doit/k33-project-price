import { Button, Input, Select } from '@/components/ui';
import { ChevronLeft, ChevronRight, XCircle, ShieldCheck } from 'lucide-react';
import { formatBatchStatus } from '@/lib/labels';
import { formatPlainDate } from '@/lib/datetime';
import { type ReplaceMode } from '@/types/pricing';
import { PAGE_LIMIT } from './constants';
import type { IntakeGateModel } from './useIntakeGate';
import { ReplaceWarning } from './ReplaceWarning';
import { ReviewerFields } from '@/components/blocks/ReviewerFields';
import { RememberAnswersField } from '@/components/blocks/RememberAnswersField';

export function ApprovalFooter({ model }: { model: IntakeGateModel }) {
  const {
    fitScreen,
    onOpenRates, onOpenQuote, pageIndex, setPageIndex, setReviewView, setStep, replaceMode,
    setReplaceMode, effectiveFrom, setEffectiveFrom, effectiveTo, setEffectiveTo, confirmAction,
    setConfirmAction, currentBatch, isBatchLocked, batchSummary, showMatrix, requiredQuestionCount,
    rulesToCheckCount, requiredCount, mustConfirmCount, activeStep, approveMutation, rejectMutation,
    totalItems, totalPages, handleApproveBatch, handleRejectBatch,
    reviewerName, setReviewerName, agreed, setAgreed, signer, rememberAnswers, setRememberAnswers,
  } = model;
  return (
    <>
      {/* Pagination + Approval Footer */}
      <div
        className={`px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex-col gap-3 ${activeStep === 'tasks' || fitScreen ? 'hidden' : 'flex'}`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className={`items-center gap-4 text-xs text-slate-600 tabular-nums ${activeStep === 'review' && !showMatrix ? 'flex' : 'hidden'}`}>
          <span>
            {totalItems > 0
              ? `${pageIndex * PAGE_LIMIT + 1}–${Math.min((pageIndex + 1) * PAGE_LIMIT, totalItems)} / ${totalItems.toLocaleString('vi-VN')} dòng`
              : '0 dòng'}
          </span>
          {totalItems > PAGE_LIMIT && (
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="1"
                type="button"
                disabled={pageIndex === 0}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Trước
              </Button>
              <span className="font-bold px-1">
                {pageIndex + 1}/{totalPages}
              </span>
              <Button variant="secondary" size="1"
                type="button"
                disabled={pageIndex + 1 >= totalPages}
                onClick={() => setPageIndex((p) => p + 1)}
              >
                Sau <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>

        {isBatchLocked ? (
          <div className="text-xs font-semibold text-slate-600">
            Trạng thái:{' '}
            <span className="font-bold text-slate-900">
              {formatBatchStatus(currentBatch?.batch_status || '', currentBatch ?? undefined)}
            </span>
            {currentBatch?.effective_from && (
              <span className="ml-2 text-slate-500 tabular-nums">
                (Hiệu lực: {formatPlainDate(currentBatch.effective_from)} → {currentBatch.effective_to ? formatPlainDate(currentBatch.effective_to) : 'chưa có ngày hết hạn'})
              </span>
            )}
            {currentBatch?.batch_status === 'ACTIVE' && (
              <span className="ml-3 inline-flex flex-wrap gap-2">
                <Button variant="primary"
                  type="button"
                  onClick={onOpenRates}
                >
                  Xem bảng giá đang áp dụng
                </Button>
                <Button variant="secondary"
                  type="button"
                  onClick={onOpenQuote}
                >
                  Tính thử một giá
                </Button>
              </span>
            )}
          </div>
        ) : activeStep !== 'apply' ? (
          <Button variant="primary"
            type="button"
            disabled={requiredCount > 0}
            onClick={() => setStep('apply')}
            title={requiredCount > 0 ? `Còn ${requiredCount} việc bắt buộc` : undefined}
          >
            Tiếp: đưa vào dùng →
          </Button>
        ) : (
          <div className="mx-auto w-full max-w-2xl space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">Chốt duyệt bảng giá</h3>
              <p className="text-xs text-slate-600">Chốt xong, bán hàng vẫn chưa thấy. Còn một nút "Áp dụng" ở bước sau.</p>
            </div>
            {(() => {
              const rules = (batchSummary?.mandatory_surcharges || []).filter(
                (r) => !['ZIP_ZONE_MAP', 'REMOTE_ZIPCODE'].includes(r.rule_category || ''),
              );
              const count = (status: string[]) => rules.filter((r) => status.includes(r.rule_status)).length;
              const clear = count(['PENDING_REVIEW']);
              const rows: Array<[string, number]> = [
                ['Dòng giá sẽ được duyệt', currentBatch?.total_rows_extracted ?? 0],
                ['Phụ phí bạn đã duyệt', count(['APPROVED', 'ACTIVE'])],
                ...(clear > 0 ? [['Phụ phí đọc rõ từ file, duyệt cùng', clear] as [string, number]] : []),
                ['Khoản giữ lại, không dùng để báo giá', count(['HOLD'])],
                ['Duyệt khi cần, chưa duyệt', count(['NEED_REVIEW'])],
              ];
              return (
                <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                  {rows.map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
                      <dt className="text-slate-700">{label}</dt>
                      <dd className="font-bold tabular-nums text-slate-900">{value.toLocaleString('vi-VN')}</dd>
                    </div>
                  ))}
                </dl>
              );
            })()}
            {(() => {
              const open = (batchSummary?.validator_findings ?? []).filter((f) => f.severity !== 'INFO' && !f.reviewed);
              if (open.length === 0) return null;
              return (
                <p
                  role={mustConfirmCount > 0 ? 'alert' : undefined}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
                    mustConfirmCount > 0 ? 'bg-rose-50 text-rose-950' : 'bg-amber-50 text-amber-950'
                  }`}
                >
                  <span>
                    {mustConfirmCount > 0 ? (
                      <>
                        <strong>{mustConfirmCount}</strong> chỗ phải xác nhận xong mới chốt duyệt được.
                      </>
                    ) : (
                      <>
                        Còn <strong>{open.length}</strong> chỗ nên xem trong "Cần kiểm tra". Vẫn chốt được.
                      </>
                    )}
                  </span>
                  <Button variant="link" type="button" onClick={() => { setStep('review'); setReviewView('check'); }}>
                    Xem →
                  </Button>
                </p>
              );
            })()}
            <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-2 text-xs">
              <label htmlFor="eff-from" className="font-semibold text-slate-600">
                Từ ngày:
              </label>
              <Input
                id="eff-from"
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
              />
              <label htmlFor="eff-to" className="font-semibold text-slate-600 ml-1">
                Hết hạn:
              </label>
              <Input
                id="eff-to"
                type="date"
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
                title="Để trống nếu áp dụng đến khi có bản mới"
              />
            </div>

            <Select
              className="w-full"
              aria-label="Chế độ cập nhật khi duyệt"
              value={replaceMode}
              onChange={(e) => setReplaceMode(e.target.value as ReplaceMode)}
            >
              <option value="REPLACE_SAME">Thay bảng cũ cùng dịch vụ</option>
              <option value="REPLACE_ALL">Thay mọi bảng của đại lý này</option>
              <option value="KEEP_OLD">Giữ song song bảng giá cũ</option>
            </Select>
            {currentBatch && <ReplaceWarning batchId={currentBatch.id} mode={replaceMode} effectiveFrom={effectiveFrom} />}

            <RememberAnswersField checked={rememberAnswers} onChange={setRememberAnswers} />
            <ReviewerFields name={reviewerName} onNameChange={setReviewerName} agreed={agreed} onAgreedChange={setAgreed} />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            {confirmAction === 'REJECT' ? (
              <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg text-xs">
                <span className="font-bold text-rose-800">Hủy bảng giá này?</span>
                <Button variant="danger" size="1"
                  type="button"
                  onClick={() => void handleRejectBatch()}
                  disabled={rejectMutation.isPending}
                >
                  {rejectMutation.isPending ? 'Đang hủy...' : 'Xác nhận'}
                </Button>
                <Button variant="secondary" size="1"
                  type="button"
                  onClick={() => setConfirmAction(null)}
                >
                  Thôi
                </Button>
              </div>
            ) : (
              <Button variant="softDanger"
                type="button"
                disabled={!signer}
                title={!signer ? 'Gõ tên người duyệt trước' : undefined}
                onClick={() => setConfirmAction('REJECT')}
              >
                <XCircle className="w-4 h-4" /> Từ chối
              </Button>
            )}

            {confirmAction === 'APPROVE' ? (
              <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg text-xs">
                <span className="font-bold text-emerald-900">Chốt duyệt? (chưa áp dụng cho bán hàng)</span>
                <Button variant="success" size="1"
                  type="button"
                  onClick={() => void handleApproveBatch()}
                  disabled={approveMutation.isPending}
                >
                  {approveMutation.isPending ? 'Đang duyệt...' : 'Xác nhận'}
                </Button>
                <Button variant="secondary" size="1"
                  type="button"
                  onClick={() => setConfirmAction(null)}
                >
                  Thôi
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {requiredQuestionCount + rulesToCheckCount > 0 && (
                  <span className="text-[11px] font-semibold text-amber-800">
                    Chưa duyệt được: {requiredQuestionCount} câu bắt buộc, {rulesToCheckCount} phụ phí cần kiểm
                    {rulesToCheckCount > 0 && (
                      <Button variant="link" type="button" onClick={() => setStep('tasks')} className="ml-1.5">
                        Xem
                      </Button>
                    )}
                  </span>
                )}
                <Button variant="success"
                  type="button"
                  disabled={requiredQuestionCount + rulesToCheckCount > 0 || mustConfirmCount > 0 || !signer || !agreed}
                  title={!signer || !agreed ? 'Gõ tên người duyệt và tick cam kết trước' : undefined}
                  onClick={() => setConfirmAction('APPROVE')}
                >
                  <ShieldCheck className="w-4 h-4" /> Chốt duyệt
                </Button>
              </div>
            )}
            </div>
          </div>
        )}
        </div>
      </div>
    </>
  );
}
