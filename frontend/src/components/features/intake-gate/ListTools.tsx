import { useState } from 'react';
import { Button, Input, Select } from '@/components/ui';
import { Search } from 'lucide-react';
import type { IntakeGateModel } from './useIntakeGate';
import { useConfirm } from '@/components/blocks/ConfirmDialog';
import { formatPercent, parsePercent } from '@/lib/money';

export function ListTools({ model }: { model: IntakeGateModel }) {
  const confirm = useConfirm();
  const [sheetVatPercent, setSheetVatPercent] = useState('');
  const {
    statusFilter, setStatusFilter, selectedSheet, setSelectedSheet, setViewMode, showDiff, searchTerm,
    setSearchTerm, reviewView, currentBatch, isBatchLocked, batchSheets, diffData, toolsOpen,
    viewActions, showMatrix, bulkMutation, activeStep, handleBulkUpdate, onNotify,
  } = model;
  return (
    <>
      {activeStep === 'review' && reviewView === 'prices' && !showMatrix && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
          <Button variant="link" type="button" onClick={() => { setSearchTerm(''); setStatusFilter('ALL'); setViewMode('matrix'); if (!selectedSheet) setSelectedSheet(batchSheets[0]?.sheetName ?? ''); }}>
            ← Quay lại bảng giá
          </Button>
          {viewActions}
        </div>
      )}
      {activeStep === 'review' && reviewView === 'prices' && toolsOpen && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-2 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2" aria-hidden="true" />
            <Input
              type="text"
              aria-label="Tìm trong bảng giá"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setViewMode('list');
              }}
              placeholder="Tìm dịch vụ, tuyến..."
              className="w-56 pl-8"
            />
          </div>
          <Select
            aria-label="Lọc dòng giá"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setViewMode('list');
            }}
          >
            <option value="ALL">Mọi dòng</option>
            <option value="WARNING">Chỉ dòng cần kiểm</option>
            <option value="VALID">Chỉ dòng đạt</option>
            <option value="ERROR">Chỉ dòng lỗi</option>
          </Select>
          <Button variant="link" type="button" onClick={() => setViewMode('list')}>
            Sửa nhiều dòng một lúc
          </Button>
          {!isBatchLocked && selectedSheet && (
            <Button variant="link"
              type="button"
              disabled={bulkMutation.isPending}
              onClick={async () => {
                const rowCount = batchSheets.find((s) => s.sheetName === selectedSheet)?.total ?? 0;
                const question = `Đánh dấu ${rowCount.toLocaleString('vi-VN')} dòng của sheet "${selectedSheet}" là ĐÃ GỒM phụ phí nhiên liệu?\nGiá báo khách của các dòng này sẽ không cộng thêm nhiên liệu.`;
                if (await confirm(question, { confirmLabel: 'Đánh dấu' })) void handleBulkUpdate('INCLUDED', selectedSheet);
              }}
            >
              Đánh dấu cả sheet đã gồm phụ phí xăng dầu
            </Button>
          )}
          {!isBatchLocked && selectedSheet && (
            <span className="inline-flex items-center gap-2">
              <Input
                type="text"
                inputMode="decimal"
                aria-label="Mức VAT (%) cho cả sheet"
                value={sheetVatPercent}
                onChange={(e) => setSheetVatPercent(e.target.value)}
                placeholder="VD: 10"
                className="w-20"
              />
              <span aria-hidden="true">%</span>
              <Button variant="link"
                type="button"
                disabled={bulkMutation.isPending}
                onClick={async () => {
                  const percent = parsePercent(sheetVatPercent);
                  if (percent === null) {
                    onNotify({ type: 'error', message: 'Gõ mức VAT (%) cho cả sheet, VD: 10 hoặc 8,5. Chưa đổi dòng nào.' });
                    return;
                  }
                  const rowCount = batchSheets.find((s) => s.sheetName === selectedSheet)?.total ?? 0;
                  const question = `Đổi VAT ${rowCount.toLocaleString('vi-VN')} dòng của sheet "${selectedSheet}" thành CHƯA GỒM VAT ${formatPercent(percent)}?\nGiá báo khách của các dòng này sẽ cộng thêm ${formatPercent(percent)} VAT.`;
                  if (await confirm(question, { confirmLabel: 'Đổi VAT' })) {
                    void handleBulkUpdate(undefined, selectedSheet, undefined, 'EXCL', percent);
                  }
                }}
              >
                Đổi VAT cả sheet
              </Button>
            </span>
          )}
          {currentBatch && (
            <a
              href={`${process.env.NEXT_PUBLIC_API_URL || ''}/api/v1/intake/batches/${currentBatch.id}/download`}
              className="ml-auto font-semibold text-blue-700 hover:underline"
            >
              Tải file gốc
            </a>
          )}
        </div>
      )}
      {activeStep === 'review' && reviewView === 'prices' && showDiff && (
        <p
          role="status"
          title={diffData?.baselineBatchCode ? `Mã bảng: ${diffData.baselineBatchCode}` : undefined}
          className="border-t border-slate-200 bg-blue-50/60 px-5 py-2 text-xs text-blue-950"
        >
          {!diffData
            ? 'Đang so với bản trước…'
            : !diffData.baselineBatchCode
              ? 'Chưa có bản cũ nào cùng nhà cung cấp để so sánh.'
              : (() => {
                  const all = Object.values(diffData.diffs || {});
                  const count = (t: string) => all.filter((d) => d.changeType === t).length;
                  return `So với bản ${diffData.baselineVersion ?? 'trước'}: ${count('UP')} giá tăng, ${count('DOWN')} giá giảm, ${count('NEW')} dòng mới, ${count('SAME')} không đổi. Ô đổi giá có dấu ▲ (tăng) hoặc ▼ (giảm) trong bảng.`;
                })()}
        </p>
      )}
    </>
  );
}
