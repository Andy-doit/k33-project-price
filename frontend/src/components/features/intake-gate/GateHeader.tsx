import { Select, Button } from '@/components/ui';
import { formatBatchStatus, formatIngestionMode, shortFileName } from '@/lib/labels';
import { Tabs } from '@radix-ui/themes';
import { AlertTriangle, KeyRound, RefreshCw, Cpu } from 'lucide-react';
import { IntakeTaskBoard } from '@/components/features/IntakeTaskBoard';
import { SourceBrowser } from '@/components/blocks/SourceBrowser';
import { useState } from 'react';
import type { IntakeGateModel } from './useIntakeGate';

export function GateHeader({ model }: { model: IntakeGateModel }) {
  const {
    selectedBatchId, onSelectBatch, onOpenAiConfig, onNotify, batches, aiConfig, setStep, stepSetFor,
    currentBatch, isBatchLocked, batchSummary, reviewRuleMutation, requiredCount, mustConfirmCount,
    activeStep, rejectMutation, cloneMutation, reparseMutation, handleReparseBatch, handleCloneRevision, revisionLabel,
    handleReviewRule, handleRejectBatch, onOpenAssistant, rulesToCheckCount, assistantQuestionCount,
  } = model;
  const [browsing, setBrowsing] = useState(false);
  const isExcel = /\.xlsx$/i.test(currentBatch?.source_filename ?? '');
  // Bảng đọc lúc chưa có AI Key: dải cảnh báo đã có nút đọc lại, bước 1 không lặp nút đó
  const missingKeyBanner = Boolean(
    currentBatch &&
      currentBatch.batch_status === 'PENDING_REVIEW' &&
      currentBatch.ingestion_mode === 'RULE_ONLY_NO_AI' &&
      currentBatch.ai_status === 'MISSING_KEY',
  );
  return (
    <>
      {currentBatch && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select
              aria-label="Chọn bảng giá"
              value={selectedBatchId}
              onChange={(e) => onSelectBatch(e.target.value)}
              className="w-full min-w-0 max-w-md"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {/* Bản và trạng thái trước tên file: ô hẹp cắt đuôi thì vẫn thấy đang xem bản nào */}
                  {b.partner_name} · bản {b.version_number ?? 1} · {formatBatchStatus(b.batch_status, b)} ·{' '}
                  {shortFileName((b.source_filename || b.batch_code).normalize('NFC'))}
                </option>
              ))}
            </Select>

            {isExcel && (
              <Button variant="secondary" type="button" onClick={() => setBrowsing(true)}>
                Tra file gốc
              </Button>
            )}

            {currentBatch.batch_status === 'ACTIVE' && (
              <div className="mr-auto flex flex-wrap items-center gap-2 text-xs">
                <span
                  title={currentBatch.p0_handoff_id ? `Mã áp dụng: ${currentBatch.p0_handoff_id}` : 'Bảng đang áp dụng: chỉ xem, sửa thì tạo bản chỉnh sửa'}
                  className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-900"
                >
                  Chỉ xem
                </span>
                {mustConfirmCount > 0 && (
                  <span title="Xem ở tab Cần kiểm tra" className="rounded-md bg-amber-50 px-2 py-1 text-amber-950">
                    <strong>{mustConfirmCount}</strong> chỗ chưa xác nhận
                  </span>
                )}
                <Button variant="dark" size="1"
                  type="button"
                  disabled={cloneMutation.isPending}
                  onClick={() => void handleCloneRevision()}
                >
                  {cloneMutation.isPending ? 'Đang tạo bản nháp...' : revisionLabel}
                </Button>
              </div>
            )}

            <div className="max-w-full overflow-x-auto">
            <Tabs.Root
              value={activeStep}
              onValueChange={(next) => {
                // Người dùng đã tự chọn bước thì dữ liệu tải xong không được đổi lại
                stepSetFor.current = currentBatch.id;
                if (next === 'tasks' && !isBatchLocked) setStep('tasks');
                if (next === 'review') setStep('review');
                if (next === 'apply' && (isBatchLocked || requiredCount === 0)) setStep('apply');
              }}
            >
              <Tabs.List aria-label="Các bước xử lý bảng giá">
              {/* Các tab chỉ là thanh chọn bước; nội dung hiện ở dưới, không có Tabs.Content nên bỏ aria-controls trỏ vào chỗ không có */}
              <Tabs.Trigger value="tasks" disabled={isBatchLocked} aria-controls={undefined}>
                1. Duyệt phụ phí{!isBatchLocked && rulesToCheckCount > 0 ? ` (${rulesToCheckCount})` : ''}
              </Tabs.Trigger>
              <Tabs.Trigger value="review" aria-controls={undefined}>2. Xem giá</Tabs.Trigger>
              <Tabs.Trigger value="apply" disabled={!isBatchLocked && requiredCount > 0} aria-controls={undefined}>
                3. Đưa vào dùng
              </Tabs.Trigger>
            </Tabs.List>
            </Tabs.Root>
            </div>
            {/* Bước 1 và 2 đã có nút sang Trợ lý riêng, không lặp ở đây */}
            {!isBatchLocked && assistantQuestionCount > 0 && activeStep === 'apply' && (
              <Button variant="link" type="button" onClick={onOpenAssistant}>
                {assistantQuestionCount} câu hỏi · trả lời ở Trợ lý →
              </Button>
            )}
          </div>
        )}
        {browsing && currentBatch && (
          <SourceBrowser
            key={`source-${currentBatch.id}`}
            batchId={currentBatch.id}
            fileName={(currentBatch.source_filename || currentBatch.batch_code).normalize('NFC')}
            onClose={() => setBrowsing(false)}
          />
        )}
        {currentBatch && batchSummary?.reader_outdated && (
          <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <strong>Bản này được đọc bằng bộ đọc cũ.</strong> Giá và phụ phí có thể khác kết quả đúng.{' '}
            {isBatchLocked ? 'Bấm "Tạo bản chỉnh sửa" rồi "Đọc lại file".' : 'Ở bước 1 bấm "Đọc lại file" (câu đã trả lời và chỗ đã sửa được giữ nếu file vẫn đọc ra đúng số cũ).'}
          </p>
        )}
        {currentBatch && !isBatchLocked && (requiredCount > 0 || assistantQuestionCount > 0) && activeStep === 'review' && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
            <p className="text-sm text-amber-950">
              <strong>
                Còn {[assistantQuestionCount > 0 ? `${assistantQuestionCount} câu hỏi` : '', rulesToCheckCount > 0 ? `${rulesToCheckCount} phụ phí cần duyệt` : ''].filter(Boolean).join(' và ')}
              </strong>{' '}
              trước khi dùng bảng giá này để báo giá.
            </p>
            <Button variant="primary"
              type="button"
              onClick={() => (assistantQuestionCount > 0 ? onOpenAssistant() : setStep('tasks'))}
            >
              {assistantQuestionCount > 0 ? 'Trả lời ở Trợ lý →' : 'Duyệt phụ phí →'}
            </Button>
          </div>
        )}

        {/* AI Unavailable Alert (Image/PDF failed without key — Zero Mock) */}
        {currentBatch && ['AI_UNAVAILABLE', 'INGESTING'].includes(currentBatch.batch_status) && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 border border-rose-300 px-4 py-3 rounded-lg text-xs text-rose-950"
          >
            <div className="space-y-1 max-w-2xl">
              <div className="font-bold flex items-center gap-1.5 text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {currentBatch.batch_status === 'INGESTING' && currentBatch.saving
                    ? 'Đang lưu file vừa nạp, bảng chưa dùng được'
                    : currentBatch.batch_status === 'INGESTING'
                    ? 'Lần nạp trước bị đứt giữa chừng, bảng này chưa dùng được'
                    : 'Chưa đọc được file ảnh/PDF vì thiếu hoặc lỗi AI'}
                </span>
              </div>
              <p className="text-[11px] text-rose-900">
                {currentBatch.batch_status === 'INGESTING' && currentBatch.saving
                  ? 'File lớn mất tới khoảng một phút. Lưu xong màn này tự cập nhật, không cần đọc lại.'
                  : currentBatch.batch_status === 'INGESTING'
                  ? 'File gốc vẫn còn. Bấm đọc lại bên cạnh để làm lại từ đầu.'
                  : currentBatch.ai_warning ||
                    'File gốc đã được lưu bất biến an toàn (0 dòng giả được sinh). Hãy cấp AI Key rồi bấm "Cho AI đọc lại".'}
              </p>
            </div>
            {/* min-w-0 thay shrink-0: màn hẹp thì các nút xuống dòng trong khung, không tràn ra ngoài (như LockBanners) */}
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Button variant="softDanger"
                type="button"
                onClick={onOpenAiConfig}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Cấp / Sửa AI Key
              </Button>
              <Button variant="danger"
                type="button"
                disabled={reparseMutation.isPending || Boolean(currentBatch.saving)}
                onClick={() => void handleReparseBatch()}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reparseMutation.isPending ? 'animate-spin' : ''}`} />
                {reparseMutation.isPending ? 'Đang gọi AI...' : 'Cho AI đọc lại'}
              </Button>
              <Button variant="secondary"
                type="button"
                disabled={rejectMutation.isPending}
                onClick={() => void handleRejectBatch()}
              >
                Hủy đợt này
              </Button>
            </div>
            {reparseMutation.isPending && (
              <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] font-medium text-amber-900">
                AI đang quét tuần tự từng sheet (~15–30 giây), vui lòng giữ màn hình...
              </div>
            )}
          </div>
        )}

        {/* Rule-Only Missing Key Warning */}
        {missingKeyBanner && currentBatch && (
            <div
              role="status"
              className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs ${
                currentBatch.ai_status === 'MISSING_KEY'
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-blue-50/70 border-blue-200 text-slate-800'
              }`}
            >
              <div className="flex items-start gap-2 max-w-3xl">
                {currentBatch.ai_status === 'MISSING_KEY' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <Cpu className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                )}
                <div className="text-[11px] leading-relaxed">
                  <strong className="text-xs">
                    {currentBatch.ai_status === 'MISSING_KEY'
                      ? 'Đọc bằng quy tắc, chưa có AI đọc ghi chú'
                      : `Đọc bởi: ${formatIngestionMode(currentBatch.ingestion_mode)}`}
                  </strong>
                  {' — '}
                  <span>
                    {aiConfig?.enabled === false
                      ? 'AI đang tắt nên ghi chú chân bảng chưa được AI đọc; hãy đối chiếu ghi chú chân bảng. Muốn AI đọc thì bật AI rồi đọc lại file.'
                      : aiConfig?.configured
                      ? 'Lúc đọc file này chưa có AI Key nên ghi chú chân bảng chưa được AI đọc. Key đã có: bấm "Đọc lại bằng AI" để đọc lại.'
                      : currentBatch.ai_warning ||
                        'Bảng này được bóc tách bằng bộ Quy tắc chuẩn; Ops vui lòng đối chiếu lại ghi chú chân bảng.'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!aiConfig?.configured && (
                  <Button variant="warn" size="1"
                    type="button"
                    onClick={onOpenAiConfig}
                  >
                    <KeyRound className="w-3 h-3" />
                    {aiConfig?.enabled === false && aiConfig.providers.some((p) => p.configured) ? 'Bật AI' : 'Cấp AI Key'}
                  </Button>
                )}
                <Button variant="secondary" size="1"
                  type="button"
                  disabled={reparseMutation.isPending}
                  onClick={() => void handleReparseBatch()}
                >
                  <RefreshCw className={`w-3 h-3 ${reparseMutation.isPending ? 'animate-spin' : ''}`} />
                  {aiConfig?.configured ? 'Đọc lại bằng AI' : 'Đọc lại file'}
                </Button>
              </div>
            </div>
          )}

        {activeStep === 'tasks' && currentBatch && batchSummary && batchSummary.variant_breakdown.length > 0 && (
          <IntakeTaskBoard
            key={`tasks-${currentBatch.id}`}
            batchId={currentBatch.id}
            rules={batchSummary.mandatory_surcharges}
            rulePending={reviewRuleMutation.isPending}
            onReviewRule={handleReviewRule}
            onContinue={() => setStep('review')}
            onReparse={missingKeyBanner ? undefined : () => void handleReparseBatch()}
            isReparsing={reparseMutation.isPending}
            onOpenAssistant={onOpenAssistant}
            onNotify={onNotify}
          />
        )}

        {activeStep === 'review' && (batchSummary?.guidance_used?.length || 0) > 0 && (
          <p className="text-[11px] text-slate-600">
            AI đã tham khảo hướng dẫn:{' '}
            {batchSummary!.guidance_used!.map((g) => `${g.title} (bản ${g.version})`).join(', ')}
          </p>
        )}
    </>
  );
}
