import { Button } from '@/components/ui';
import { AlertTriangle } from 'lucide-react';
import type { IntakeGateModel } from './useIntakeGate';

export function SheetTabs({ model }: { model: IntakeGateModel }) {
  const {
    selectedSheet, setSelectedSheet, reviewView, setReviewView, setFocusCell, setPolicySheetFilter,
    batchSheets, batchSummary, activeStep,
  } = model;
  return (
    <>
      {activeStep === 'review' && batchSheets.length > 0 && (
          <nav aria-label="Trang tính trong file" className="sticky bottom-0 z-20 flex items-stretch border-t border-slate-300 bg-slate-100">
            {(() => {
              const urgent = new Set(
                (batchSummary?.validator_findings ?? []).filter((f) => f.severity !== 'INFO' && !f.reviewed).map((f) => f.code),
              ).size;
              return (
                <Button variant="plain"
                  type="button"
                  aria-current={reviewView === 'check' ? 'true' : undefined}
                  onClick={() => setReviewView('check')}
                  className={`flex items-center gap-1.5 shrink-0 rounded-none border-t-2 px-3 py-2 text-sm whitespace-nowrap ${reviewView === 'check' ? 'border-blue-600 bg-white font-semibold text-blue-700' : 'border-transparent text-slate-700 hover:bg-slate-200'}`}
                >
                  Cần kiểm tra
                  {urgent > 0 && (
                    <span title={`${urgent} loại vấn đề`} className="rounded-full bg-amber-200 px-1.5 text-xs font-bold tabular-nums text-amber-950">
                      {urgent}
                    </span>
                  )}
                </Button>
              );
            })()}
            <Button variant="plain"
              type="button"
              aria-current={reviewView === 'fees' ? 'true' : undefined}
              onClick={() => {
                setPolicySheetFilter('');
                setReviewView('fees');
              }}
              className={`shrink-0 rounded-none border-t-2 px-3 py-2 text-sm whitespace-nowrap ${reviewView === 'fees' ? 'border-blue-600 bg-white font-semibold text-blue-700' : 'border-transparent text-slate-700 hover:bg-slate-200'}`}
            >
              Phụ phí &amp; vùng xa
            </Button>
            <span aria-hidden="true" className="mx-2 my-1.5 w-px shrink-0 bg-slate-400" />
            <ul className="flex min-w-0 flex-1 overflow-x-auto">
              {batchSheets.map((sh) => {
                const cellWarn = sh.cellWarningCount ?? sh.warningCount;
                const isSelected = reviewView === 'prices' && selectedSheet === sh.sheetName;
                return (
                  <li key={sh.sheetName} className="flex shrink-0">
                    <Button variant="plain"
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={(e) => {
                        setSelectedSheet(sh.sheetName);
                        setFocusCell(null);
                        setReviewView('prices');
                        e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                      }}
                      className={`flex items-center gap-1.5 shrink-0 rounded-none border-t-2 px-3 py-2 text-sm whitespace-nowrap ${isSelected ? 'border-blue-600 bg-white font-semibold text-blue-700' : 'border-transparent text-slate-700 hover:bg-slate-200'}`}
                    >
                      {sh.sheetName}
                      {(cellWarn > 0 ||
                        (batchSummary?.validator_findings ?? []).some(
                          (f) => f.sheetName === sh.sheetName && f.severity === 'BLOCKER' && !f.reviewed,
                        )) && (
                        <span title="Sheet này có ô cần kiểm hoặc việc phải xử lý" className="text-amber-700">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          <span className="sr-only">cần kiểm</span>
                        </span>
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
    </>
  );
}
