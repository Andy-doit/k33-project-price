import { useId } from 'react';
import { AlertTriangle, CheckCircle2, FileCheck2 } from 'lucide-react';
import { formatConfidence, formatQuoteStatus, ruleNoteText } from '@/lib/labels';
import { breakdownSourceLine, readableCellRefs } from '@/lib/cell-ref';
import type { QuoteResult } from '@/types/pricing';
import { formatPercent, formatSurcharge, formatSurchargeWithMin } from '@/lib/money';
import { formatKg } from '@/lib/weight';

/** Khung kết quả của màn Tính giá nhanh: giá mua → giá vốn → giá bán, giả định và ghi chú từ file. */
export function QuoteResultPanel({ quoteResult }: { quoteResult: QuoteResult | null }) {
  // Ô Cấp 3 "Tạm khóa" phải chỉ tới lý do (nằm ở khung đỏ phía trên), không để người dùng tự tìm (góp ý v1 F-004)
  const lockReasonId = useId();
  const showLockReason = () => {
    const box = document.getElementById(lockReasonId);
    box?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    box?.focus({ preventScroll: true });
  };
  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm h-full flex flex-col">
      <h2 className="text-base font-bold text-slate-800 mb-4">Kết quả: giá mua → giá vốn → giá bán</h2>

      {!quoteResult ? (
        <div className="flex-1 min-h-[16rem] flex flex-col items-center justify-center text-slate-500 text-xs text-center border-2 border-dashed border-slate-200 rounded-xl p-6">
          Chọn tuyến và dịch vụ bên trái, sau đó bấm "Tính giá &amp; lưu phiếu" để xem chi tiết.
        </div>
      ) : (
        <div className="space-y-4">
          {quoteResult.snapshot_code && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-100 px-3 py-2 rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                  <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                  Mã lưu vết: <span className="text-blue-700">{quoteResult.snapshot_code}</span>
                </span>
                {quoteResult.quote_status && (
                  <span
                    className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                      quoteResult.quote_status === 'QUOTABLE'
                        ? 'bg-emerald-100 text-emerald-800'
                        : quoteResult.quote_status === 'QUOTABLE_WITH_ASSUMPTIONS'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {formatQuoteStatus(quoteResult.quote_status)}
                  </span>
                )}
                {quoteResult.confidence && (
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold text-[11px]">
                    {formatConfidence(quoteResult.confidence)}
                  </span>
                )}
                {quoteResult.is_preview_unconfirmed && (
                  <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold text-[11px]">
                    Chờ Ops xác nhận (Lần 1)
                  </span>
                )}
              </div>
              <span className="text-slate-600 tabular-nums">
                Cân tính cước: <strong>{formatKg(quoteResult.chargeable_weight_kg ?? quoteResult.weight_kg)}</strong>
                {quoteResult.dim_weight_kg ? ` (Quy đổi: ${formatKg(quoteResult.dim_weight_kg)})` : ''}
              </span>
            </div>
          )}

          {!quoteResult.is_quotable && (
            <div
              id={lockReasonId}
              tabIndex={-1}
              className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-xs text-rose-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <div>
                <div className="font-bold">BỊ CHẶN BÁO GIÁ ALL-IN (BLOCKED)</div>
                <div className="mt-1">{quoteResult.unquotable_reason}</div>
              </div>
            </div>
          )}

          {quoteResult.assumptions && quoteResult.assumptions.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-1.5 text-xs text-amber-950">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Giả định &amp; Cảnh báo ({quoteResult.assumptions.length} mục — giá có thể thay đổi sau khi chốt với đại lý):</span>
              </div>
              <ul className="space-y-1 pl-1">
                {quoteResult.assumptions.map((a, aIdx) => (
                  <li key={`${a.code}_${aIdx}`} className="flex flex-wrap items-start justify-between gap-2 bg-white/80 rounded px-2.5 py-1.5 border border-amber-200/80 text-[11px]">
                    <div>
                      <span className="font-semibold">{a.message_vi}</span>
                      {a.source_ref && (
                        <span className="ml-1.5 text-[11px] text-slate-500">({readableCellRefs(a.source_ref)})</span>
                      )}
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold text-[11px] shrink-0 ${
                        a.price_impact === 'RAISES'
                          ? 'bg-rose-100 text-rose-800'
                          : a.price_impact === 'LOWERS'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {a.price_impact === 'RAISES'
                        ? 'Giá thực có thể CAO HƠN'
                        : a.price_impact === 'LOWERS'
                          ? 'Có thể THẤP HƠN'
                          : a.price_impact === 'UNKNOWN'
                            ? 'Cần kiểm tra'
                            : a.price_impact}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(() => {
            const curUnit =
              quoteResult.currency && quoteResult.currency !== 'VND'
                ? quoteResult.currency
                : 'đ';
            return (
              <>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-[11px] font-bold text-slate-500 uppercase">Cấp 1: Cước Gốc</div>
                    <div className="font-bold text-sm text-slate-800 mt-1 tabular-nums">
                      {quoteResult.level1_raw_rate.toLocaleString('vi-VN')} {curUnit}
                    </div>
                  </div>
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <div className="text-[11px] font-bold text-blue-600 uppercase">Cấp 2: ALL-IN Chuẩn</div>
                    <div className="font-bold text-sm text-blue-900 mt-1 tabular-nums">
                      {quoteResult.level2_baseline_allin
                        ? `${quoteResult.level2_baseline_allin.toLocaleString('vi-VN')} ${curUnit}`
                        : 'Tạm khóa'}
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-[11px] font-bold text-emerald-700 uppercase">
                      {quoteResult.markup_percent ? `Giá Bán (+${formatPercent(quoteResult.markup_percent)})` : 'Cấp 3: ALL-IN Cuối'}
                    </div>
                    <div
                      className="font-extrabold text-base text-emerald-700 mt-1 tabular-nums"
                      aria-describedby={!quoteResult.is_quotable ? lockReasonId : undefined}
                    >
                      {(quoteResult.sell_price ?? quoteResult.level3_final_allin)
                        ? `${(quoteResult.sell_price ?? quoteResult.level3_final_allin ?? 0).toLocaleString('vi-VN')} ${curUnit}`
                        : 'Tạm khóa'}
                    </div>
                    {!quoteResult.is_quotable && (
                      <button
                        type="button"
                        onClick={showLockReason}
                        className="mt-1 text-[11px] font-semibold text-rose-700 underline underline-offset-2 hover:text-rose-800"
                      >
                        Xem lý do khóa
                      </button>
                    )}
                    {quoteResult.markup_percent && quoteResult.level3_final_allin != null ? (
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        Vốn: {quoteResult.level3_final_allin?.toLocaleString('vi-VN')} {curUnit}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Stacked Bar 100% All-In Composition (fe-viz) */}
                {(() => {
                  const baseAmt = quoteResult.breakdown
                    .filter((b) => b.code === 'BASE_FREIGHT' && b.amount > 0)
                    .reduce((s, b) => s + b.amount, 0);
                  const fuelAmt = quoteResult.breakdown
                    .filter((b) => b.code === 'FUEL_SURCHARGE' && b.amount > 0)
                    .reduce((s, b) => s + b.amount, 0);
                  const vatAmt = quoteResult.breakdown
                    .filter((b) => b.code === 'TAX_VAT' && b.amount > 0)
                    .reduce((s, b) => s + b.amount, 0);
                  const isManual = (code: string) => code.startsWith('MANUAL_FEE_') || code === 'TAX_VAT_MANUAL';
                  const feeAmt = quoteResult.breakdown
                    .filter(
                      (b) =>
                        !['BASE_FREIGHT', 'FUEL_SURCHARGE', 'TAX_VAT'].includes(b.code) &&
                        !isManual(b.code) &&
                        b.amount > 0,
                    )
                    .reduce((s, b) => s + b.amount, 0);
                  const manual = quoteResult.manual_fee_totals ?? { amount: 0, vat: 0, pass_through: 0, pass_through_vat: 0 };
                  const allin = quoteResult.level3_final_allin ?? 0;
                  const gap =
                    quoteResult.sell_price && allin > 0 && quoteResult.sell_price > allin
                      ? quoteResult.sell_price - allin
                      : 0;
                  // Giá bán = phần được cộng lời × (1 + lãi%) + phí "chi hộ" giữ nguyên. Phần được cộng lời đã gồm VAT,
                  // nên trong phần chênh có cả VAT trên tiền lãi: tách ra để "Biên lãi" chỉ là tiền lãi thật (chưa VAT).
                  const markupBase = allin - manual.pass_through;
                  const vatInBase = vatAmt + manual.vat - manual.pass_through_vat;
                  const markupAmt = markupBase > 0 ? Math.round((gap * (markupBase - vatInBase)) / markupBase) : 0;
                  const vatTotal = vatAmt + manual.vat + (gap - markupAmt);
                  const segments = [
                    { label: 'Cước cơ bản', amount: baseAmt, color: 'bg-sky-600', dot: 'bg-sky-600' },
                    { label: 'PPXD', amount: fuelAmt, color: 'bg-amber-500', dot: 'bg-amber-500' },
                    { label: 'Phụ phí', amount: feeAmt, color: 'bg-violet-600', dot: 'bg-violet-600' },
                    { label: 'Phí nhập tay', amount: manual.amount, color: 'bg-slate-500', dot: 'bg-slate-500' },
                    { label: 'Thuế VAT', amount: vatTotal, color: 'bg-pink-600', dot: 'bg-pink-600' },
                    { label: 'Biên lãi', amount: markupAmt, color: 'bg-emerald-600', dot: 'bg-emerald-600' },
                  ].filter((seg) => seg.amount > 0);
                  const totalSum = segments.reduce((s, seg) => s + seg.amount, 0);
                  if (totalSum <= 0 || segments.length < 2) return null;
                  return (
                    <div
                      role="img"
                      aria-label={`Tỷ trọng cấu thành giá: ${segments
                        .map((s) => `${s.label} ${Math.round((s.amount / totalSum) * 100)}%`)
                        .join(', ')}`}
                      className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2 text-xs"
                    >
                      <div className="font-bold text-slate-700 text-[11px]">
                        Tỷ Trọng Cấu Thành Giá All-In
                      </div>
                      <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-200">
                        {segments.map((seg) => (
                          <div
                            key={seg.label}
                            className={`${seg.color} h-full`}
                            style={{ width: `${(seg.amount / totalSum) * 100}%` }}
                            title={`${seg.label}: ${seg.amount.toLocaleString('vi-VN')} ${curUnit}`}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums">
                        {segments.map((seg) => (
                          <span key={seg.label} className="inline-flex items-center gap-1.5 text-slate-700">
                            <span className={`w-2 h-2 rounded-full ${seg.dot}`} />
                            <span>{seg.label}:</span>
                            <strong>{Math.round((seg.amount / totalSum) * 100)}%</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                  <div className="bg-slate-100 px-3 py-2 font-bold text-slate-700 border-b border-slate-200">
                    Chi Tiết Cấu Thành
                  </div>
                  <div className="divide-y divide-slate-100">
                    {quoteResult.breakdown.map((item, i) => (
                      <div key={i} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-800 flex flex-wrap items-center gap-1.5">
                            <span>{item.label_vi}</span>
                            {item.confidence && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                                  item.confidence === 'OPS_CONFIRMED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.confidence === 'INFERRED_AI'
                                      ? 'bg-purple-100 text-purple-800'
                                      : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {formatConfidence(item.confidence)}
                              </span>
                            )}
                          </div>
                          {(item.source_ref || item.notes) && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {breakdownSourceLine(item.source_ref, item.notes)}
                            </div>
                          )}
                        </div>
                        <div className="text-right tabular-nums shrink-0">
                          <div className="font-bold text-slate-900">
                            {item.amount > 0
                              ? `+${item.amount.toLocaleString('vi-VN')} ${curUnit}`
                              : `0 ${curUnit}`}
                          </div>
                          <span
                            className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                              item.status === 'CHARGED'
                                ? 'bg-blue-100 text-blue-800'
                                : item.status === 'INCLUDED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : item.status === 'UNKNOWN'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {item.status === 'CHARGED'
                              ? 'Tính thêm'
                              : item.status === 'INCLUDED'
                                ? 'Đã gồm'
                                : item.status === 'UNKNOWN'
                                  ? 'Chưa rõ'
                                  : 'Chưa gồm'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {quoteResult.may_incur && quoteResult.may_incur.length > 0 && (
                  <div className="border border-orange-200 bg-orange-50/60 rounded-lg p-3 space-y-1.5 text-xs">
                    <div className="font-bold text-orange-950 flex items-center justify-between text-[11px]">
                      <span>Chi phí có thể phát sinh (KHÔNG cộng vào tổng All-In):</span>
                      <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[11px]">
                        {quoteResult.may_incur.length} mục
                      </span>
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1">
                      {quoteResult.may_incur.map((m, mIdx) => (
                        <div
                          key={`${m.code}_${mIdx}`}
                          className="bg-white border border-orange-200/70 rounded px-2.5 py-1.5 text-[11px] flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800">{m.name_vi}</div>
                            <div className="text-[11px] text-slate-500">
                              Nguồn: {readableCellRefs(m.source_ref)}
                              {m.notes ? ` · ${ruleNoteText(m.notes)}` : ''}
                            </div>
                          </div>
                          {m.amount !== null && m.amount > 0 && (
                            <span className="font-bold text-orange-800 tabular-nums shrink-0 text-[11px]">
                              {formatSurcharge(m.amount, m.unit, m.currency)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            );
          })()}

          {quoteResult.excel_notes && quoteResult.excel_notes.length > 0 && (
            <div className="border border-amber-200 bg-amber-50/60 rounded-lg p-3 space-y-1.5 text-xs">
              <div className="font-bold text-amber-950 flex items-center gap-1.5 text-[11px]">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>Các mục hàng &amp; lưu ý đối chiếu từ file Excel gốc (AI + Code):</span>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {quoteResult.excel_notes.map((n, idx) => (
                  <div key={idx} className="bg-white border border-amber-200/70 rounded px-2.5 py-1.5 text-[11px] flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 flex items-center gap-1">
                        {n.is_ai_extracted && (
                          <span className="px-1 py-0.5 rounded bg-purple-100 text-purple-800 text-[11px] font-extrabold shrink-0">
                            AI
                          </span>
                        )}
                        <span>{n.notes && n.notes.length > n.title.length && n.notes.includes(n.title) ? `${n.title}…` : n.title}</span>
                        {(n.source_sheet || n.source_row) && (
                          <span className="text-[11px] text-slate-500 font-normal">
                            ({n.source_sheet || ''} {n.source_row ? `Dòng ${n.source_row}` : ''})
                          </span>
                        )}
                      </div>
                      {n.notes && <div className="text-[11px] text-slate-600">{ruleNoteText(n.notes)}</div>}
                    </div>
                    {n.amount !== null && n.amount > 0 && (
                      <span className="font-bold text-rose-700 tabular-nums shrink-0 text-[11px]">
                        +{formatSurchargeWithMin(n.amount, n.unit, n.currency, n.min_amount)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
