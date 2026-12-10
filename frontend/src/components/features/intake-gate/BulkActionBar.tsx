import { CheckSquare } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import type { IntakeGateModel } from './useIntakeGate';

export function BulkActionBar({ model }: { model: IntakeGateModel }) {
  const {
    selectedIds, setSelectedIds, bulkFuelPercent, setBulkFuelPercent, bulkVatPercent, setBulkVatPercent,
    isBatchLocked, bulkMutation, activeStep, handleBulkUpdate,
  } = model;
  return (
    <>
      {/* Bulk Action Bar */}
        {activeStep === 'review' && !isBatchLocked && selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-600 text-white px-4 py-2.5 rounded-xl text-xs shadow-sm">
            <div className="flex items-center gap-2 font-bold">
              <CheckSquare className="w-4 h-4" />
              <span>Đã chọn {selectedIds.length} dòng cước</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="opacity-90">Đổi nhanh PPXD:</span>
              <Button variant="secondary" size="1"
                type="button"
                disabled={bulkMutation.isPending}
                onClick={() => void handleBulkUpdate('INCLUDED')}
              >
                Đã gồm PPXD
              </Button>
              <div className="inline-flex items-center gap-1 bg-white/15 rounded-md p-0.5">
                <Input
                  type="number"
                  min="0"
                  step="0.5"
                  value={bulkFuelPercent}
                  onChange={(e) => setBulkFuelPercent(e.target.value)}
                  aria-label="Tỷ lệ % PPXD áp dụng hàng loạt"
                  className="w-12"
                />
                <span className="text-[11px] font-bold px-0.5">%</span>
                <Button variant="secondary" size="1"
                  type="button"
                  disabled={bulkMutation.isPending}
                  onClick={() => {
                    const pct = parseFloat(bulkFuelPercent);
                    void handleBulkUpdate('EXCL', undefined, Number.isFinite(pct) ? pct : undefined);
                  }}
                >
                  Áp Chưa gồm + %
                </Button>
              </div>
              <Button variant="warn" size="1"
                type="button"
                disabled={bulkMutation.isPending}
                onClick={() => void handleBulkUpdate('UNKNOWN')}
              >
                Chưa rõ PPXD
              </Button>
              <span className="opacity-70 px-1">|</span>
              <span className="opacity-90">VAT:</span>
              <Button variant="secondary" size="1"
                type="button"
                disabled={bulkMutation.isPending}
                onClick={() => void handleBulkUpdate(undefined, undefined, undefined, 'INCLUDED', null)}
              >
                Đã gồm VAT
              </Button>
              <div className="inline-flex items-center gap-1 bg-white/15 rounded-md p-0.5">
                <Input
                  type="number"
                  min="0"
                  step="0.5"
                  value={bulkVatPercent}
                  onChange={(e) => setBulkVatPercent(e.target.value)}
                  aria-label="Tỷ lệ % VAT áp dụng hàng loạt"
                  className="w-11"
                />
                <span className="text-[11px] font-bold px-0.5">%</span>
                <Button variant="secondary" size="1"
                  type="button"
                  disabled={bulkMutation.isPending}
                  onClick={() => {
                    const vpct = parseFloat(bulkVatPercent);
                    void handleBulkUpdate(
                      undefined,
                      undefined,
                      undefined,
                      'EXCL',
                      Number.isFinite(vpct) ? vpct : null,
                    );
                  }}
                >
                  Áp Chưa gồm VAT
                </Button>
              </div>
              <Button variant="secondary" size="1"
                type="button"
                onClick={() => setSelectedIds([])}
              >
                Bỏ chọn
              </Button>
            </div>
          </div>
        )}
    </>
  );
}
