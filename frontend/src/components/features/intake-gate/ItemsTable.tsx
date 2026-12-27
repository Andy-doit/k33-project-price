import { PriceMatrix, reasonTexts } from '@/components/blocks/PriceMatrix';
import { Table } from '@radix-ui/themes';
import { Checkbox, Button } from '@/components/ui';
import { QueryErrorRow, TableSkeletonRows } from '@/components/primitives/TableSkeletonRows';
import { formatRegionName, formatFuelStatus, formatVatStatus, formatRuleStatus, perStepLabel } from '@/lib/labels';
import { addPercent, formatPercent, moneyDecimals } from '@/lib/money';
import { noteText } from '@/lib/note-tags';
import { Sparkles, AlertTriangle, Eye, Edit2, History } from 'lucide-react';
import type { IntakeGateModel } from './useIntakeGate';
import { formatKg, kgNumber } from '@/lib/weight';

export function ItemsTable({ model }: { model: IntakeGateModel }) {
  const {
    statusFilter, setStatusFilter, selectedSheet, showDiff, searchTerm, setSearchTerm, selectedIds,
    reviewView, focusCell, setStep, setEditingItem, setEditRate, setEditFuel, setEditFuelPercent,
    setEditVat, setEditVatPercent, setEditNotes, setEditError, setInspectingItem, setAuditItemId,
    lastTriggerRef, isBatchLocked, batchSummary, diffData, isLoadingItems, isItemsError, itemsError,
    refetchItems, viewActions, showMatrix, matrixItems, isLoadingMatrix, sheetHeaders, activeStep,
    candidateItems, allOnPageSelected, toggleSelectAllPage, toggleRow,
  } = model;
  return (
    <>
      {/* Table */}
      {showMatrix && activeStep === 'review' && reviewView === 'prices' ? (
        <PriceMatrix
          focusCell={focusCell}
          actions={viewActions}
          sheetName={selectedSheet}
          items={matrixItems}
          isLoading={isLoadingMatrix}
          columnHeaders={sheetHeaders?.columns}
          diffs={showDiff ? diffData?.diffs : undefined}
          findings={(batchSummary?.validator_findings ?? [])
            .filter((f) => f.sheetName === selectedSheet && !f.reviewed)
            .map((f) => ({ code: f.code, titleVi: f.titleVi, cellAddress: f.cellAddress }))}
          onInspect={(item) => setInspectingItem(item)}
          onGoTasks={isBatchLocked ? undefined : () => setStep('tasks')}
        />
      ) : (
      <div
        className={`overflow-x-auto max-h-[540px] overflow-y-auto ${activeStep === 'review' && reviewView === 'prices' ? '' : 'hidden'}`}
        aria-busy={isLoadingItems}
      >
        <Table.Root size="1" variant="surface">
          <Table.Header className="bg-slate-50 text-slate-600 font-bold sticky top-0 border-b border-slate-200 z-10">
            <Table.Row>
              {!isBatchLocked && (
                <Table.ColumnHeaderCell scope="col" className="w-8">
                  <Checkbox
                    aria-label="Chọn tất cả dòng trên trang này"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAllPage}
                    className="w-3.5"
                  />
                </Table.ColumnHeaderCell>
              )}
              <Table.ColumnHeaderCell scope="col">Tuyến & Dịch Vụ (Theo Excel)</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Mức Cân</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">Cước Gốc</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">All-In (Lần 1)</Table.ColumnHeaderCell>
              {showDiff && <Table.ColumnHeaderCell scope="col" className="text-right">So Bản Cũ</Table.ColumnHeaderCell>}
              <Table.ColumnHeaderCell scope="col" className="text-center">Đơn Vị</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">PPXD</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Vị Trí File</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Kiểm Tra</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">Thao Tác</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body className="divide-y divide-slate-100">
            {isItemsError ? (
              <QueryErrorRow
                colSpan={isBatchLocked ? 8 : 9}
                message={itemsError instanceof Error ? itemsError.message : undefined}
                onRetry={() => void refetchItems()}
              />
            ) : isLoadingItems ? (
              <TableSkeletonRows columns={isBatchLocked ? 8 : 9} rows={8} />
            ) : candidateItems.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={isBatchLocked ? 8 : 9} className="text-center text-slate-500">
                  <div>Không tìm thấy dòng cước phù hợp với bộ lọc hiện tại.</div>
                  {(statusFilter !== 'ALL' || searchTerm.trim() !== '') && (
                    <Button variant="secondary" size="1"
                      type="button"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setSearchTerm('');
                      }}
                      className="mt-2"
                    >
                      Xem tất cả dòng
                    </Button>
                  )}
                </Table.Cell>
              </Table.Row>
            ) : (
              candidateItems.map((item) => {
                const isWarn = item.rule_check_status === 'WARNING';
                const isError = item.rule_check_status === 'ERROR';
                const isChecked = selectedIds.includes(item.id);
                const weightLabel =
                  item.weight_from !== item.weight_to
                    ? item.weight_to >= 9999
                      ? `${formatKg(item.weight_from)}+`
                      : `${kgNumber(item.weight_from)}–${kgNumber(item.weight_to)} kg`
                    : formatKg(item.weight_to);

                return (
                  <Table.Row
                    key={item.id}
                    className={`transition ${
                      isChecked
                        ? 'bg-blue-50/60'
                        : isError
                          ? 'bg-rose-50/50 hover:bg-rose-50'
                          : isWarn
                            ? 'bg-amber-50/30 hover:bg-amber-50/60'
                            : 'hover:bg-slate-50'
                    }`}
                  >
                    {!isBatchLocked && (
                      <Table.Cell>
                        <Checkbox
                          aria-label={`Chọn dòng ${item.service_name}`}
                          checked={isChecked}
                          onChange={() => toggleRow(item.id)}
                          className="w-3.5"
                        />
                      </Table.Cell>
                    )}
                    <Table.Cell>
                      <div className="font-semibold text-slate-800">{item.dest_zone || item.service_name}</div>
                      <div className="text-[11px] text-slate-600 truncate max-w-xs" title={item.service_name}>
                        {item.service_name}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                        <span className="font-semibold text-blue-700">{formatRegionName(item.region_code)}</span>
                        <span>·</span>
                        <span>Sheet {item.source_sheet_name}</span>
                      </div>
                    </Table.Cell>
                    <Table.Cell className="text-center font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      <div>{weightLabel}</div>
                      {item.min_billable_weight ? (
                        <div className="text-[11px] font-bold text-indigo-700">
                          Min {item.min_billable_weight}kg
                        </div>
                      ) : null}
                    </Table.Cell>
                    <Table.Cell className="text-right tabular-nums whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        {(item.base_rate ?? 0).toLocaleString('vi-VN')}{' '}
                        {item.currency && item.currency !== 'VND' ? item.currency : 'đ'}
                      </div>
                      {item.raw_text_value && (
                        <div className="text-[11px] text-slate-500">
                          Gốc: {item.raw_text_value}
                        </div>
                      )}
                    </Table.Cell>
                    <Table.Cell className="text-right tabular-nums whitespace-nowrap">
                      {(() => {
                        const effectiveAllin =
                          item.baseline_allin_rate !== null && item.baseline_allin_rate !== undefined
                            ? item.baseline_allin_rate
                            : item.fuel_status === 'INCLUDED'
                              ? item.base_rate
                              : item.fuel_status === 'EXCL' &&
                                  item.fuel_rate_percent !== null &&
                                  item.fuel_rate_percent !== undefined
                                ? addPercent(item.base_rate, item.fuel_rate_percent, moneyDecimals(item.currency))
                                : null;
                        return effectiveAllin !== null ? (
                          <div>
                            <span className="font-bold text-emerald-700">
                              {effectiveAllin.toLocaleString('vi-VN')}{' '}
                              {item.currency && item.currency !== 'VND' ? item.currency : 'đ'}
                            </span>
                            {item.fuel_status === 'EXCL' && item.fuel_rate_percent ? (
                              <div className="text-[11px] text-blue-600">+{formatPercent(item.fuel_rate_percent)} PPXD</div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[11px] font-medium text-amber-700">Chờ % PPXD</span>
                        );
                      })()}
                    </Table.Cell>
                    {showDiff && (
                      <Table.Cell className="text-right text-[11px] font-semibold tabular-nums whitespace-nowrap">
                        {(() => {
                          const d = diffData?.diffs?.[item.id];
                          if (!d) return <span className="text-slate-500">—</span>;
                          if (d.changeType === 'NEW') return <span className="text-blue-700">Mới</span>;
                          if (d.changeType === 'SAME') return <span className="text-slate-500">Không đổi</span>;
                          if (d.changeType === 'UP') {
                            return (
                              <span className="text-rose-700">
                                +{d.diffAmount.toLocaleString('vi-VN')} (+{formatPercent(d.diffPercent)})
                              </span>
                            );
                          }
                          return (
                            <span className="text-emerald-700">
                              {d.diffAmount.toLocaleString('vi-VN')} ({formatPercent(d.diffPercent)})
                            </span>
                          );
                        })()}
                      </Table.Cell>
                    )}
                    <Table.Cell className="text-center whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {item.rate_unit === 'PER_KG'
                          ? `${item.currency && item.currency !== 'VND' ? item.currency : 'đ'}/kg`
                          : item.rate_unit === 'PER_STEP'
                          ? perStepLabel(item.weight_step)
                          : 'Theo mốc'}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="text-center whitespace-nowrap">
                      {item.fuel_status === 'INCLUDED' ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          {formatFuelStatus(item.fuel_status)}
                        </span>
                      ) : item.fuel_status === 'EXCL' ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                          {formatFuelStatus(item.fuel_status)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                          {formatFuelStatus(item.fuel_status)}
                        </span>
                      )}
                      {item.vat_status && (
                        <div
                          className={`text-[11px] font-medium mt-0.5 ${
                            item.vat_status === 'UNKNOWN' ? 'text-amber-700' : 'text-slate-600'
                          }`}
                        >
                          {formatVatStatus(item.vat_status)}
                          {item.vat_status === 'EXCL' && item.vat_rate_percent
                            ? ` (${formatPercent(item.vat_rate_percent)})`
                            : ''}
                        </div>
                      )}
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap">
                      <Button variant="plain" size="1"
                        type="button"
                        onClick={(e) => {
                          lastTriggerRef.current = e.currentTarget;
                          setInspectingItem(item);
                        }}
                        title="Bấm để soi lưới Excel gốc quanh ô này"
                        className="text-[11px] text-blue-700 hover:underline font-medium text-left"
                      >
                        {item.source_sheet_name} ({item.source_cell_address})
                      </Button>
                      {item.provenance_type === 'IMAGE_BBOX' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-700 mt-0.5 block">
                          <Sparkles className="w-3 h-3" /> Ảnh OCR
                        </span>
                      )}
                    </Table.Cell>
                    <Table.Cell className="text-center whitespace-nowrap">
                      {isError ? (
                        <span className="text-[11px] font-semibold text-rose-700">
                          {formatRuleStatus(item.rule_check_status)}
                        </span>
                      ) : isWarn ? (
                        <div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <AlertTriangle className="w-3 h-3" /> {formatRuleStatus(item.rule_check_status)}
                          </span>
                          {reasonTexts(item.rule_violation_reasons, item.currency).length > 0 && (
                            <div className="mt-0.5 max-w-[14rem] whitespace-normal text-left text-[11px] leading-snug text-amber-800">
                              {reasonTexts(item.rule_violation_reasons, item.currency).join('; ')}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-600">
                          {formatRuleStatus(item.rule_check_status)}
                        </span>
                      )}
                    </Table.Cell>
                    <Table.Cell className="text-right space-x-1 whitespace-nowrap">
                      <Button variant="secondary" size="1"
                        type="button"
                        onClick={(e) => {
                          lastTriggerRef.current = e.currentTarget;
                          setInspectingItem(item);
                        }}
                      >
                        <Eye className="w-3 h-3" aria-hidden="true" /> Soi
                      </Button>
                      <Button variant="secondary" size="1"
                        type="button"
                        disabled={isBatchLocked}
                        onClick={(e) => {
                          lastTriggerRef.current = e.currentTarget;
                          setEditingItem(item);
                          setEditRate(String(item.base_rate));
                          setEditFuel(item.fuel_status);
                          setEditFuelPercent(
                            item.fuel_rate_percent !== null && item.fuel_rate_percent !== undefined
                              ? String(item.fuel_rate_percent)
                              : '',
                          );
                          setEditVat(item.vat_status || 'UNKNOWN');
                          setEditVatPercent(
                            item.vat_rate_percent !== null && item.vat_rate_percent !== undefined
                              ? String(item.vat_rate_percent)
                              : '',
                          );
                          setEditNotes(noteText(item.footnote_text));
                          setEditError(null);
                        }}
                      >
                        <Edit2 className="w-3 h-3" aria-hidden="true" /> Sửa
                      </Button>
                      <Button variant="secondary" size="1"
                        type="button"
                        onClick={(e) => {
                          lastTriggerRef.current = e.currentTarget;
                          setAuditItemId(item.id);
                        }}
                        aria-label="Xem lịch sử chỉnh sửa"
                      >
                        <History className="w-3 h-3" aria-hidden="true" />
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                );
              })
            )}
          </Table.Body>
        </Table.Root>
      </div>
      )}
    </>
  );
}
