import { isOnDemandRule, isRequiredRule } from '@/lib/rule-review';
import { Layers, Search } from 'lucide-react';
import { Button, Select, Checkbox, Input } from '@/components/ui';
import { PolicyRuleActions } from '../PolicyRuleActions';
import { hasTiers } from '@/lib/group-rules';
import { ruleNoteText } from '@/lib/labels';
import { RULE_STATUS_LABEL, RULE_CATEGORY_LABEL } from './constants';
import type { IntakeGateModel } from './useIntakeGate';

export function PolicyPanel({ model }: { model: IntakeGateModel }) {
  const {
    reviewView, policySheetFilter, setPolicySheetFilter, policyCatFilter, setPolicyCatFilter,
    policySearch, setPolicySearch, policyOnlyNeedReview, setPolicyOnlyNeedReview, isBulkReviewing,
    isBatchLocked, batchSummary, reviewRuleMutation, handleReviewRule, handleBulkReview, currentBatch,
  } = model;
  if (!batchSummary) return null;
  return (
    <>
      {/* Policies, Surcharges & Remote ZIP Control Panel: full inspection + APPROVE/HOLD actions */}
        {reviewView === 'fees' &&
          ((batchSummary.mandatory_surcharges?.length || 0) > 0 ||
            (batchSummary.remote_zip_groups?.length || 0) > 0) && (() => {
            const allRules = batchSummary.mandatory_surcharges || [];
            const remoteGroups = batchSummary.remote_zip_groups || [];
            const uniqueSheets = Array.from(
              new Set(allRules.map((r) => r.source_sheet_name).filter((s): s is string => Boolean(s))),
            );
            const activeCount = allRules.filter((r) => ['ACTIVE', 'APPROVED'].includes(r.rule_status)).length;
            const holdCount = allRules.filter((r) => r.rule_status === 'HOLD').length;
            const needReviewCount = allRules.filter(isRequiredRule).length;
            const onDemandCount = allRules.filter(isOnDemandRule).length;
            const pendingCount = allRules.length - activeCount - holdCount - needReviewCount - onDemandCount;
            const canReviewLater = ['APPROVED', 'SCHEDULED', 'ACTIVE'].includes(currentBatch?.batch_status || '');
            const filteredRules = allRules.filter((r) => {
              if (policySheetFilter && r.source_sheet_name !== policySheetFilter) return false;
              if (policyCatFilter && r.rule_category !== policyCatFilter) return false;
              if (policyOnlyNeedReview && r.rule_status !== 'NEED_REVIEW') return false;
              if (policySearch.trim()) {
                const q = policySearch.trim().toLowerCase();
                const hay = `${r.commodity_name_vi || ''} ${r.notes || ''} ${r.source_sheet_name || ''} ${r.commodity_code || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            });
            const bulkRules = filteredRules.filter((r) => r.rule_status === 'NEED_REVIEW');
            const bulkApproveIds = bulkRules.filter((r) => r.rule_category !== 'UNSUPPORTED_RULE').map((r) => r.id);

            return (
              <div
                className="rounded-xl border border-amber-200 bg-amber-50/40 overflow-hidden"
              >
                <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white/85 border-b border-amber-100">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Layers className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-bold text-slate-900">
                      Phụ phí &amp; điều kiện ({allRules.length} khoản)
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px] font-semibold tabular-nums">
                      Đang áp dụng: {activeCount}
                    </span>
                    {holdCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums">
                        Tạm giữ, chưa tính: {holdCount}
                      </span>
                    )}
                    {pendingCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-semibold tabular-nums">
                        Chờ rà: {pendingCount}
                      </span>
                    )}
                    {onDemandCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-900 text-[11px] font-semibold tabular-nums">
                        Chưa duyệt, duyệt khi cần: {onDemandCount}
                      </span>
                    )}
                    {needReviewCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[11px] font-bold tabular-nums">
                        Cần kiểm trước khi chốt duyệt: {needReviewCount}
                      </span>
                    )}
                  </div>
                  
                </div>

                {(
                  <div className="p-3 space-y-2.5 text-xs">
                    {onDemandCount > 0 && (
                      <p role="note" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] leading-relaxed text-blue-950">
                        <strong>{onDemandCount} khoản &quot;Chưa duyệt&quot;</strong> là phụ phí chỉ áp cho một số loại hàng (hàng fake, pin, mỹ phẩm…). Chúng không chặn
                        việc duyệt bảng và <strong>không được cộng vào giá</strong>. Khi Sales báo giá đúng loại hàng đó, báo giá bị chặn cho tới khi khoản đó được duyệt.
                        {canReviewLater
                          ? ' Bảng đang dùng vẫn duyệt được các khoản này ngay tại đây, không cần tạo bản mới: kiểm số tiền với file rồi bấm "Duyệt", hoặc "Giữ lại" nếu không nhận loại hàng đó.'
                          : ' Duyệt ngay bây giờ hoặc để sau khi bảng đã đưa vào dùng đều được.'}
                      </p>
                    )}
                    {remoteGroups.length > 0 && (
                      <details className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <summary className="cursor-pointer text-xs font-semibold text-slate-900">
                          Vùng xa theo mã bưu chính ({remoteGroups.length} nhóm)
                        </summary>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {remoteGroups.map((zg, idx) => {
                          const isHighlighted = !policySheetFilter || zg.source_sheet_name === policySheetFilter;
                          const curLabel = zg.currency && zg.currency !== 'VND' ? ` ${zg.currency}` : ' đ';
                          return (
                            <Button variant="plain"
                              key={`${zg.source_sheet_name}_${zg.zone_type}_${idx}`}
                              type="button"
                              onClick={() =>
                                setPolicySheetFilter(
                                  policySheetFilter === zg.source_sheet_name ? '' : zg.source_sheet_name,
                                )
                              }
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] tabular-nums transition ${
                                isHighlighted
                                  ? 'border-blue-300 bg-blue-50/80 text-blue-950'
                                  : 'border-slate-200 bg-white/60 text-slate-500 opacity-70'
                              }`}
                            >
                              <span className="font-bold">{zg.source_sheet_name}</span>
                              <span>({zg.zip_count.toLocaleString('vi-VN')} mã {zg.zone_type}):</span>
                              <span className="font-extrabold">
                                {zg.surcharge_amount > 0
                                  ? `${zg.surcharge_amount.toLocaleString('vi-VN')}${curLabel}${zg.surcharge_unit === 'PER_KG' ? '/kg' : zg.surcharge_unit === 'PER_PACKAGE' ? '/kiện' : '/lô'}`
                                  : 'Chưa có tiền'}
                              </span>
                              <span className="px-1.5 py-0.2 rounded bg-white border border-blue-200 text-[11px] font-semibold">
                                {RULE_STATUS_LABEL[zg.rule_status] || zg.rule_status}
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                      </details>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={policySheetFilter}
                        onChange={(e) => setPolicySheetFilter(e.target.value)}
                      >
                        <option value="">Tất cả Sheet ({uniqueSheets.length})</option>
                        {uniqueSheets.map((s) => (
                          <option key={s} value={s}>
                            {s} ({allRules.filter((r) => r.source_sheet_name === s).length})
                          </option>
                        ))}
                      </Select>
                      <Select
                        value={policyCatFilter}
                        onChange={(e) => setPolicyCatFilter(e.target.value)}
                      >
                        <option value="">Tất cả nhóm quy tắc ({allRules.length})</option>
                        <option value="COMMODITY">Phụ thu mặt hàng</option>
                        <option value="CONDITION_NOTE">Chính sách / Điều khoản</option>
                        <option value="MANDATORY_FEE">Phụ phí bắt buộc</option>
                        <option value="UNSUPPORTED_RULE">Đặc thù CBM / Pallet</option>
                        <option value="IMPORT_SURCHARGE">Phụ phí nhập khẩu</option>
                        <option value="EXEMPTION">Miễn trừ</option>
                        <option value="LIMIT">Giới hạn</option>
                      </Select>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                        <Checkbox
                          checked={policyOnlyNeedReview}
                          onChange={(e) => setPolicyOnlyNeedReview(e.target.checked)}
                        />
                        Chỉ cần kiểm
                      </label>
                      <div className="relative flex-1 min-w-[180px]">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                        <Input
                          type="text"
                          value={policySearch}
                          onChange={(e) => setPolicySearch(e.target.value)}
                          placeholder="Tìm mặt hàng, điều khoản (VD: Thuốc Tây, Sơn Gel, đền bù)..."
                          className="w-full pl-8"
                        />
                      </div>
                    </div>

                    {!isBatchLocked && bulkRules.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
                        {policySheetFilter ? (
                          <>
                            <span className="font-semibold">
                              {bulkRules.length} khoản cần kiểm đang hiện của sheet {policySheetFilter}:
                            </span>
                            <Button variant="success" size="1"
                              type="button"
                              disabled={isBulkReviewing || bulkApproveIds.length === 0}
                              onClick={() => void handleBulkReview(bulkApproveIds, 'APPROVED', policySheetFilter)}
                            >
                              Duyệt {bulkApproveIds.length}
                            </Button>
                            <Button variant="secondary" size="1"
                              type="button"
                              disabled={isBulkReviewing}
                              onClick={() =>
                                void handleBulkReview(bulkRules.map((r) => r.id), 'HOLD', policySheetFilter)
                              }
                            >
                              Giữ lại {bulkRules.length}
                            </Button>
                          </>
                        ) : (
                          <span>Chọn một sheet để duyệt hoặc giữ nhiều khoản cùng lúc.</span>
                        )}
                      </div>
                    )}

                    <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                      {filteredRules.length === 0 ? (
                        <div className="p-4 text-center text-[11px] text-slate-500">
                          Không tìm thấy quy tắc phù hợp bộ lọc hiện tại.
                        </div>
                      ) : (
                        filteredRules.map((f) => {
                          const cur = f.currency || 'VND';
                          const curLabel = cur === 'VND' ? 'đ' : ` ${cur}`;
                          return (
                            <div
                              key={f.id}
                              className="px-3 py-2 flex flex-wrap items-start justify-between gap-2 text-[11px] hover:bg-slate-50"
                            >
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-bold">
                                    {f.source_sheet_name || 'N/A'}
                                    {f.source_row_index ? ` · dòng ${f.source_row_index}` : ''}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold">
                                    {RULE_CATEGORY_LABEL[f.rule_category || ''] || f.rule_category}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                                      ['ACTIVE', 'APPROVED'].includes(f.rule_status)
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : f.rule_status === 'HOLD'
                                          ? 'bg-slate-200 text-slate-700'
                                          : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {isOnDemandRule(f) ? 'Chưa duyệt · chưa tính vào giá' : RULE_STATUS_LABEL[f.rule_status] || f.rule_status}
                                  </span>
                                </div>
                                <div className="font-semibold text-slate-900">
                                  {f.commodity_name_vi || f.commodity_code || 'Quy tắc'}
                                </div>
                                {f.notes && f.notes !== f.commodity_name_vi && (
                                  <div className="text-slate-600">{ruleNoteText(f.notes)}</div>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right tabular-nums">
                                  {f.surcharge_amount > 0 ? (
                                    <div className="font-extrabold text-indigo-700">
                                      {f.surcharge_amount.toLocaleString('vi-VN')}
                                      {f.surcharge_unit === 'PERCENT' ? '%' : curLabel}
                                      {f.surcharge_unit === 'PER_KG' ? '/kg' : ''}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] font-semibold text-slate-500">
                                      {f.surcharge_unit === 'NOTE_ONLY'
                                        ? ''
                                        : f.surcharge_unit === 'MANUAL_CHECK_CASE'
                                          ? 'Xét từng lô, không có số tiền'
                                          : 'Chưa có số tiền'}
                                    </span>
                                  )}
                                  {hasTiers(f.tiers_json) && (
                                    <div className="text-[11px] text-emerald-700 font-semibold">
                                      Có nấc tự nhảy
                                    </div>
                                  )}
                                </div>
                                {(!isBatchLocked || (canReviewLater && isOnDemandRule(f))) && (
                                  <PolicyRuleActions
                                    rule={f}
                                    pending={reviewRuleMutation.isPending || isBulkReviewing}
                                    onReview={(status, edits) => handleReviewRule(f.id, status, edits)}
                                    allowChargeChange={!isBatchLocked}
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
    </>
  );
}
