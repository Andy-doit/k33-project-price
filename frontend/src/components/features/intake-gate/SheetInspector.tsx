import { Sparkles, ChevronUp, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui';
import type { IntakeGateModel } from './useIntakeGate';
import { formatPercent, formatSurcharge } from '@/lib/money';
import type { BatchSummaryResponse } from '@/types/pricing';
import { formatFuelStatus, formatVatStatus } from '@/lib/labels';

type ZipGroup = NonNullable<BatchSummaryResponse['remote_zip_groups']>[number];

/**
 * Nhãn danh sách vùng xa của một sheet: cộng mọi nhóm của sheet (một sheet có thể có nhiều mức phí),
 * không chỉ lấy nhóm đầu tiên.
 */
export function zipSummary(groups: ZipGroup[] | undefined, sheetName: string): string | null {
  const mine = (groups ?? []).filter((z) => z.source_sheet_name === sheetName);
  if (mine.length === 0) return null;
  const total = mine.reduce((n, z) => n + z.zip_count, 0).toLocaleString('vi-VN');
  const fees = new Map<string, ZipGroup>();
  for (const z of mine) if (z.surcharge_amount > 0) fees.set(`${z.surcharge_amount}|${z.surcharge_unit}|${z.currency ?? ''}`, z);
  const missing = mine.some((z) => !(z.surcharge_amount > 0));
  if (fees.size === 0) return `${total} mã ZIP · Chưa gắn phí`;
  if (fees.size === 1 && !missing) {
    const z = Array.from(fees.values())[0];
    return `${total} mã ZIP · ${formatSurcharge(z.surcharge_amount, z.surcharge_unit, z.currency)}`;
  }
  return `${total} mã ZIP · ${fees.size} mức phí${missing ? ', có mã chưa gắn phí' : ''}`;
}

export function SheetInspector({ model }: { model: IntakeGateModel }) {
  const {
    setSelectedSheet, showAiInsightsInspector, setShowAiInsightsInspector, reviewView, jumpToPolicySheet,
    batchSummary,
  } = model;
  if (!batchSummary) return null;
  return (
    <>
      {/* AI + Code Per-Sheet Analysis Inspector: lets Ops verify all sheets in the file */}
        {reviewView === 'check' &&
          ((batchSummary.ai_insights?.length || 0) > 0 ||
            (batchSummary.sheet_catalog?.length || 0) > 0) && (() => {
            const aiList = batchSummary.ai_insights || [];
            const catalogList = [...(batchSummary.sheet_catalog || [])].sort(
              (a, b) => a.sheetIndex - b.sheetIndex,
            );
            const aiMap = new Map(aiList.map((ins) => [ins.sheet_name.trim().toLowerCase(), ins]));
            const matchedKeys = new Set<string>();

            const sheetEntries: Array<{
              sheetName: string;
              catalog: (typeof catalogList)[number] | null;
              insight: (typeof aiList)[number] | null;
            }> = catalogList.map((c) => {
              const key = c.sheetName.trim().toLowerCase();
              const insight = aiMap.get(key) || null;
              if (insight) matchedKeys.add(key);
              return { sheetName: c.sheetName, catalog: c, insight };
            });

            for (const ins of aiList) {
              const key = ins.sheet_name.trim().toLowerCase();
              if (!matchedKeys.has(key)) {
                sheetEntries.push({ sheetName: ins.sheet_name, catalog: null, insight: ins });
              }
            }


            const resolveRoleLabel = (
              cat?: string,
              role?: string,
            ): string => {
              const key = role || cat || '';
              if (key === 'GUIDE_OR_META' || key === 'META') return 'Chính sách / Quy định';
              if (key === 'SURCHARGE_TABLE' || key === 'SURCHARGE') return 'Bảng phụ phí';
              if (key === 'ZONE_REMOTE') return 'Mã vùng xa (ZIP)';
              if (key === 'COUNTRY_ZONE') return 'Mã vùng / Quốc gia';
              return 'Bảng cước';
            };

            return (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 overflow-hidden">
                <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white/80 border-b border-indigo-100">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="font-bold text-slate-900">
                      Hệ thống đã đọc gì ở từng sheet ({sheetEntries.length} sheet)
                    </span>
                  </div>
                  <Button variant="secondary" size="1"
                    type="button"
                    onClick={() => setShowAiInsightsInspector((v) => !v)}
                  >
                    {showAiInsightsInspector ? (
                      <>
                        Thu gọn <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Mở chi tiết từng sheet <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </Button>
                </div>

                {showAiInsightsInspector && (
                  <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto text-xs">
                    {sheetEntries.map(({ sheetName, catalog, insight }) => {
                      const roleLabel = resolveRoleLabel(catalog?.category, insight?.sheet_role);
                      const isRateSheet =
                        catalog ? catalog.category === 'RATE_TABLE' : insight?.sheet_role === 'RATE_TABLE';
                      const zipLabel = zipSummary(batchSummary.remote_zip_groups, sheetName);
                      const matchedPolicyCount = (batchSummary.mandatory_surcharges || []).filter(
                        (r) => r.source_sheet_name === sheetName,
                      ).length;

                      return (
                        <div
                          key={sheetName}
                          className={`rounded-lg border p-3 space-y-2 shadow-2xs ${
                            insight
                              ? 'border-slate-200 bg-white'
                              : 'border-slate-200 bg-slate-50/90'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <Button variant="plain"
                              type="button"
                              onClick={() =>
                                isRateSheet ? setSelectedSheet(sheetName) : jumpToPolicySheet(sheetName)
                              }
                              className="font-bold text-slate-900 hover:text-indigo-700 underline decoration-dotted text-left"
                              title={
                                isRateSheet
                                  ? 'Bấm để lọc bảng cước theo sheet này'
                                  : 'Bấm để nhảy tới bảng Chính sách / Phụ phí / Vùng xa của sheet này'
                              }
                            >
                              {sheetName}
                            </Button>
                            <div className="flex flex-wrap items-center gap-1">
                              {!insight && (
                                <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                                  Code đọc trực tiếp
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                                {roleLabel}
                              </span>
                            </div>
                          </div>

                          {catalog?.reconciliationNote && (
                            <div className="text-[11px] text-slate-600 bg-slate-100/80 rounded px-2 py-1 font-medium tabular-nums">
                              Đối chiếu: {catalog.reconciliationNote}
                            </div>
                          )}

                          {insight ? (
                            <>
                              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                                <span
                                  className={`px-1.5 py-0.5 rounded ${
                                    insight.fuel_status === 'INCLUDED'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : insight.fuel_status === 'EXCL'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {formatFuelStatus(insight.fuel_status)}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded ${
                                    insight.vat_status === 'UNKNOWN'
                                      ? 'bg-slate-100 text-slate-600'
                                      : 'bg-blue-50 text-blue-800'
                                  }`}
                                >
                                  {formatVatStatus(insight.vat_status)}
                                  {insight.vat_percent ? ` ${formatPercent(insight.vat_percent)}` : ''}
                                </span>
                                {insight.dim_divisor_hint && (
                                  <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-800">
                                    DIM: {insight.dim_divisor_hint}
                                  </span>
                                )}
                                {insight.effective_date_hint && (
                                  <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800">
                                    Hiệu lực: {insight.effective_date_hint}
                                  </span>
                                )}
                                {catalog && catalog.extractedItems > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                                    {catalog.extractedItems.toLocaleString('vi-VN')} dòng cước
                                  </span>
                                )}
                              </div>

                              {insight.ai_notes && (
                                <p className="text-[11px] text-slate-700 leading-relaxed">{insight.ai_notes}</p>
                              )}

                              {insight.missed_table_alert && (
                                <div className="rounded bg-rose-50 border border-rose-200 px-2 py-1 text-[11px] text-rose-800 font-medium">
                                  Cảnh báo sót bảng: {insight.missed_table_alert}
                                </div>
                              )}

                              {insight.extracted_rules && insight.extracted_rules.length > 0 && (
                                <div className="border-t border-slate-100 pt-1.5 space-y-1">
                                  <div className="text-[11px] font-bold text-slate-500 uppercase">
                                    Quy tắc AI bóc được ({insight.extracted_rules.length}):
                                  </div>
                                  <ul className="space-y-1 text-[11px]">
                                    {insight.extracted_rules.map((r, idx) => (
                                      <li
                                        key={`${insight.sheet_name}_r_${idx}`}
                                        className="flex items-start justify-between gap-2 bg-slate-50 rounded px-2 py-1"
                                      >
                                        <span className="text-slate-800">
                                          <span className="font-semibold text-slate-500 mr-1">
                                            [{r.source_cell_or_row}]
                                          </span>
                                          <span className="font-medium">{r.name_vi}</span>
                                          {r.condition_summary && r.condition_summary !== r.name_vi && (
                                            <span className="text-slate-500"> — {r.condition_summary}</span>
                                          )}
                                        </span>
                                        {r.amount !== null && r.amount > 0 && (
                                          <span className="font-bold text-indigo-700 shrink-0 tabular-nums">
                                            {r.amount.toLocaleString('vi-VN')}
                                            {r.unit === 'PERCENT'
                                              ? '%'
                                              : ` ${r.currency === 'VND' || !r.currency ? 'đ' : r.currency}`}
                                            {r.unit === 'PER_KG' ? '/kg' : ''}
                                          </span>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                                {zipLabel && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 tabular-nums">
                                    {zipLabel}
                                  </span>
                                )}
                                {!zipLabel && (catalog?.extractedRules || matchedPolicyCount) > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 tabular-nums">
                                    {(matchedPolicyCount || catalog?.extractedRules || 0).toLocaleString('vi-VN')}{' '}
                                    quy tắc đã bóc
                                  </span>
                                )}
                                {catalog && catalog.extractedItems > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                                    {catalog.extractedItems.toLocaleString('vi-VN')} dòng cước
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-600 leading-relaxed">
                                {catalog?.category === 'ZONE_REMOTE' || catalog?.category === 'COUNTRY_ZONE'
                                  ? 'Sheet danh sách mã vùng/ZIP có cấu trúc thuần mã số nên hệ thống bóc trực tiếp bằng Code để đảm bảo đủ 100% mã và không tốn token AI.'
                                  : catalog?.category === 'SURCHARGE'
                                    ? 'Bảng phụ phí có cấu trúc chuẩn nên Code đã bóc trực tiếp toàn bộ dòng mặt hàng/phụ phí — không cần gửi lại cho AI.'
                                    : 'Sheet đã đủ 100% thông số chuẩn nên Code đọc trực tiếp không cần gọi AI.'}
                              </p>
                              {(matchedPolicyCount > 0 || Boolean(zipLabel)) && (
                                <Button variant="link" size="1"
                                  type="button"
                                  onClick={() => jumpToPolicySheet(sheetName)}
                                >
                                  Mở & kiểm soát chi tiết ở bảng Chính sách / Phụ phí bên dưới →
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
    </>
  );
}
