'use client';

import { Upload } from 'lucide-react';
import { Button } from '@/components/ui';
import { useBatches } from '@/hooks/usePricingQueries';
import { FindingsPanel } from '@/components/features/FindingsPanel';
import { useIntakeGate, type IntakeGateTabProps } from './intake-gate/useIntakeGate';
import { GateHeader } from './intake-gate/GateHeader';
import { LockBanners } from './intake-gate/LockBanners';
import { BulkActionBar } from './intake-gate/BulkActionBar';
import { ListTools } from './intake-gate/ListTools';
import { ItemsTable } from './intake-gate/ItemsTable';
import { SheetInspector } from './intake-gate/SheetInspector';
import { PolicyPanel } from './intake-gate/PolicyPanel';
import { SheetTabs } from './intake-gate/SheetTabs';
import { ApprovalFooter } from './intake-gate/ApprovalFooter';
import { GateModals } from './intake-gate/GateModals';

export function IntakeGateTab(props: IntakeGateTabProps) {
  const model = useIntakeGate(props);
  const { isError, isPending, refetch } = useBatches();
  const {
    fitScreen, fitTasks,
    onOpenUpload, batches, setSelectedSheet, setViewMode, reviewView, setReviewView, setFocusCell,
    setStep, currentBatch, isBatchLocked, batchSheets, batchSummary, activeStep,
    reviewMutation, handleReview, setPendingEdit, handleCloneRevision, cloneMutation,
  } = model;

  // Chưa tải được danh sách thì không được nói là chưa có bảng giá nào
  if (batches.length === 0 && (isError || isPending)) {
    return (
      <div role={isError ? 'alert' : 'status'} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 text-center space-y-4">
        {isError ? (
          <>
            <h2 className="text-lg font-bold text-slate-900">Không kết nối được máy chủ</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Dữ liệu đã lưu không mất. Có thể máy chủ đang khởi động lại sau khi cập nhật: đợi ít phút rồi bấm Thử lại.
            </p>
            <Button variant="primary" type="button" onClick={() => void refetch()}>Thử lại</Button>
          </>
        ) : (
          <p className="text-xs text-slate-500">Đang tải danh sách bảng giá…</p>
        )}
      </div>
    );
  }

  if (batches.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
          <Upload className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">Chưa có bảng giá nào được nạp</h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Tải lên file Excel, CSV, PDF hoặc ảnh bảng giá từ nhà cung cấp để hệ thống tự động bóc tách, phân loại PPXD và kiểm tra sai lệch.
          </p>
        </div>
        <Button variant="primary"
          type="button"
          onClick={onOpenUpload}
        >
          <Upload className="w-4 h-4" /> Nạp bảng giá đầu tiên
        </Button>
      </div>
    );
  }


  return (
    <div className={`bg-white rounded-lg border border-slate-200 overflow-clip flex flex-col ${fitScreen || fitTasks ? 'h-[calc(100dvh-97px)] min-h-[520px]' : ''}`}>
      {/* Toolbar */}
      <div className={`px-4 py-2 border-b border-slate-200 bg-slate-50/70 ${fitTasks ? 'flex min-h-0 flex-1 flex-col gap-2' : 'shrink-0 space-y-2'}`}>
        <GateHeader model={model} />

        <LockBanners model={model} />

        <BulkActionBar model={model} />
      </div>

      <div className={activeStep === 'review' ? `flex flex-col ${fitScreen ? 'min-h-0 flex-1' : ''}` : ''}>
        <div className={`min-w-0 flex-1 ${fitScreen ? (reviewView === 'prices' ? 'flex min-h-0 flex-col' : 'min-h-0 overflow-y-auto') : ''}`}>
      <ListTools model={model} />

      <ItemsTable model={model} />

      {activeStep === 'review' && reviewView === 'check' && currentBatch && batchSummary && (
        <FindingsPanel
          batchId={currentBatch.id}
          findings={batchSummary.validator_findings ?? []}
          rateSheets={batchSheets.map((sh) => sh.sheetName)}
          locked={isBatchLocked}
          onCreateRevision={currentBatch.batch_status === 'ACTIVE' ? () => void handleCloneRevision() : undefined}
          revisionLabel={`Tạo bản chỉnh sửa (v${(currentBatch.version_number ?? 1) + 1}) để xử lý`}
          creatingRevision={cloneMutation.isPending}
          onGoTasks={props.onOpenAssistant}
          onEditPrice={(sheet, cell) => setPendingEdit({ sheet, cell })}
          onReview={(keys, done) => void handleReview(keys, done)}
          saving={reviewMutation.isPending}
          onOpenPrices={(sheet, cell) => {
            setSelectedSheet(sheet);
            setViewMode('matrix');
            setFocusCell(cell);
            setReviewView('prices');
          }}
        />
      )}
      {activeStep === 'review' && reviewView !== 'prices' && currentBatch && batchSummary && (
        <div className="space-y-3 px-5 pb-4">
        <SheetInspector model={model} />

        <PolicyPanel model={model} />

        </div>
      )}

        </div>
        <SheetTabs model={model} />
      </div>

      <ApprovalFooter model={model} />

      <GateModals model={model} />
    </div>
  );
}
