'use client';

import { parseMoney, formatSurcharge } from '@/lib/money';
import { formatKg, parseSizeCm, parseWeightKg, WEIGHT_HINT, weightText } from '@/lib/weight';
import { formatPlainDate, vnTodayIso } from '@/lib/datetime';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import React, { useState, useEffect, useMemo } from 'react';
import { applicableCommodities } from '@/lib/commodity-scope';
import { Calculator, RefreshCw, Search, Sparkles, Info } from 'lucide-react';
import { QuoteResultPanel } from './QuoteResultPanel';
import {
  useRegionServices,
  useBatches,
  useCommodities,
  useExcelNotes,
  useFxRates,
  useUpsertFxRateMutation,
  useSimulateQuoteMutation,
  useSmartQueryQuotesMutation,
  usePricingPolicies,
  policyPercentFor,
} from '@/hooks/usePricingQueries';
import { useCustomers } from '@/hooks/useCustomers';
import { MarkupControl, MarkupPolicyNote } from '@/components/primitives/MarkupControl';
import { useMe } from '@/hooks/useAuth';
import { formatBatchStatus, formatRegionName, ruleNoteText, shortFileName } from '@/lib/labels';
import type { QuoteResult, ToastNotice } from '@/types/pricing';
import { useConfirm } from '@/components/blocks/ConfirmDialog';
import { ManualFeesEditor } from '@/components/blocks/ManualFeesEditor';
import { readManualFees, type ManualFeeRow } from '@/lib/manual-fees';

export interface QuotePrefill {
  region: string;
  serviceCode: string;
  weightKg: number;
}

interface QuoteSimulatorTabProps {
  onNotify: (notice: ToastNotice) => void;
  prefill?: QuotePrefill | null;
  onConsumedPrefill?: () => void;
}

export function QuoteSimulatorTab({ onNotify, prefill, onConsumedPrefill }: QuoteSimulatorTabProps) {
  const confirm = useConfirm();
  // Rỗng = chỉ dùng bảng đang áp dụng. Bảng chưa duyệt phải được chọn chủ động.
  const [draftBatchId, setDraftBatchId] = useState<string>('');
  const { data: batchList = [] } = useBatches();
  const draftBatches = batchList.filter((b) => ['PENDING_REVIEW', 'APPROVED', 'SCHEDULED'].includes(b.batch_status));
  const {
    data: regionData,
    isLoading: isLoadingRegions,
    isError: isRegionsError,
    refetch: refetchRegions,
  } = useRegionServices(draftBatchId);
  const { data: commoditiesList = [] } = useCommodities(draftBatchId);
  const { data: fxRatesList = [] } = useFxRates();
  const upsertFxMutation = useUpsertFxRateMutation();
  const simulateMutation = useSimulateQuoteMutation();
  const [showFxDrawer, setShowFxDrawer] = useState<boolean>(false);
  const [fxDraftCurrency, setFxDraftCurrency] = useState<string>('GBP');
  const [fxDraftRate, setFxDraftRate] = useState<string>('');
  const smartQueryMutation = useSmartQueryQuotesMutation();

  const regions = regionData?.regions || [];
  const [selectedRegion, setSelectedRegion] = useState<string>('');
  const [selectedService, setSelectedService] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [countryHint, setCountryHint] = useState<string>('');
  const [weightInput, setWeightInput] = useState<string>('2');
  const [lengthCm, setLengthCm] = useState<string>('');
  const [widthCm, setWidthCm] = useState<string>('');
  const [heightCm, setHeightCm] = useState<string>('');
  const [commodityCode, setCommodityCode] = useState<string>('GENERAL');
  const [itemCountInput, setItemCountInput] = useState<string>('');
  const [packageCountInput, setPackageCountInput] = useState<string>('');
  const [destinationZip, setDestinationZip] = useState<string>('');
  const [shipDate, setShipDate] = useState<string>(() => vnTodayIso());
  /** '' = khách lẻ */
  const [customerId, setCustomerId] = useState<string>('');
  const { data: customers = [] } = useCustomers();
  const { data: policyTiers } = usePricingPolicies();
  /** null = chưa chỉnh: máy chủ tự áp mức lời theo chính sách của khách và tuyến */
  const [chosenMarkup, setChosenMarkup] = useState<number | null>(null);
  const me = useMe().data;
  const seesCost = me?.sees_cost ?? false;
  // Lưu tỷ giá chỉ dành cho người sửa giá (Quản trị, Ops); Sales xem giá vốn chỉ xem tỷ giá
  const editsFx = me?.role === 'ADMIN' || me?.role === 'OPS';
  // Phí nhập tay: chỉ Quản trị và Ops (máy chủ cũng chặn Sales)
  const entersManualFees = me?.role === 'ADMIN' || me?.role === 'OPS';
  const [manualFeeRows, setManualFeeRows] = useState<ManualFeeRow[]>([]);
  const policyPercent = policyPercentFor(policyTiers, selectedRegion || null, customerId || null);
  // Ô biên lãi hiện mức theo chính sách cho tới khi người dùng tự chọn, để không lỡ báo giá 0%
  const markupPercent = chosenMarkup ?? policyPercent ?? 0;
  const [requireVat, setRequireVat] = useState<boolean>(true);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);
  // Đổi nguồn giá thì danh sách tuyến/dịch vụ đổi theo: chọn lại từ đầu
  const chooseSource = (batchId: string) => {
    setDraftBatchId(batchId);
    setSelectedRegion('');
    setSelectedService('');
    setQuoteResult(null);
  };


  useEffect(() => {
    if (!prefill) return;
    if (prefill.region) setSelectedRegion(prefill.region);
    if (prefill.serviceCode) setSelectedService(prefill.serviceCode);
    if (prefill.weightKg > 0) setWeightInput(weightText(prefill.weightKg));
    onConsumedPrefill?.();
  }, [prefill, onConsumedPrefill]);

  useEffect(() => {
    if (regions.length > 0 && (!selectedRegion || !regions.includes(selectedRegion))) {
      setSelectedRegion(regions[0]);
    }
  }, [regions, selectedRegion]);

  const rawServicesInRegion = selectedRegion ? regionData?.services_by_region?.[selectedRegion] || [] : [];

  // Instant text filter across services in region (or all regions when search query matches across regions)
  const servicesInRegion = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return rawServicesInRegion;
    const inCur = rawServicesInRegion.filter((s) =>
      `${s.service_name} ${s.service_code} ${s.dest_zone || ''} ${s.source_sheet_name || ''} ${s.partner_id}`
        .toLowerCase()
        .includes(q),
    );
    if (inCur.length > 0) return inCur;
    // Fallback across all regions if user typed e.g. another route/carrier
    const allMatches: typeof rawServicesInRegion = [];
    for (const reg of Object.keys(regionData?.services_by_region || {})) {
      for (const s of regionData?.services_by_region?.[reg] || []) {
        if (
          `${s.service_name} ${s.service_code} ${s.dest_zone || ''} ${s.source_sheet_name || ''} ${reg}`
            .toLowerCase()
            .includes(q)
        ) {
          allMatches.push(s);
        }
      }
    }
    return allMatches.length > 0 ? allMatches : rawServicesInRegion;
  }, [rawServicesInRegion, regionData?.services_by_region, searchInput]);

  useEffect(() => {
    if (
      servicesInRegion.length > 0 &&
      !servicesInRegion.some((s) => s.service_code === selectedService)
    ) {
      setSelectedService(servicesInRegion[0].service_code);
    }
  }, [servicesInRegion, selectedService]);

  const selectedServiceObj = useMemo(
    () =>
      servicesInRegion.find((s) => s.service_code === selectedService) ||
      rawServicesInRegion.find((s) => s.service_code === selectedService),
    [servicesInRegion, rawServicesInRegion, selectedService],
  );

  // Đại lý của dịch vụ đang chọn còn bảng chưa áp dụng (chờ duyệt, chờ hiệu lực): nói ra ngay chỗ chọn,
  // để không tưởng giá bảng mới đã được dùng (góp ý v1 F-007)
  const notAppliedYet = !draftBatchId && selectedServiceObj
    ? draftBatches.filter((b) => b.partner_id === selectedServiceObj.partner_id)
    : [];

  const { data: liveExcelNotes = [] } = useExcelNotes(
    selectedServiceObj?.partner_id,
    selectedServiceObj?.source_sheet_name,
    Boolean(selectedServiceObj?.partner_id),
  );

  const scopedCommodities = useMemo(
    () => applicableCommodities(commoditiesList, selectedServiceObj),
    [commoditiesList, selectedServiceObj],
  );

  const selectedCommodityObj = useMemo(
    () => scopedCommodities.find((c) => c.commodity_code === commodityCode) || null,
    [scopedCommodities, commodityCode],
  );

  const requiresItemCount = useMemo(() => {
    if (!selectedCommodityObj) return false;
    if (selectedCommodityObj.surcharge_unit === 'PER_ITEM') return true;
    if (selectedCommodityObj.tiers_json) {
      try {
        const t = JSON.parse(selectedCommodityObj.tiers_json) as { requiresItemCount?: boolean };
        if (t.requiresItemCount) return true;
      } catch {
        // ignore
      }
    }
    return false;
  }, [selectedCommodityObj]);

  // Prevent stale cross-partner commodityCode when user switches service/partner
  useEffect(() => {
    if (
      commodityCode !== 'GENERAL' &&
      !scopedCommodities.some((c) => c.commodity_code === commodityCode)
    ) {
      setCommodityCode('GENERAL');
    }
  }, [commodityCode, scopedCommodities]);

  // Auto-fill draft FX rate from active DB config when switching currency
  useEffect(() => {
    const matched = fxRatesList.find((fx) => fx.currency === fxDraftCurrency);
    if (matched) {
      setFxDraftRate(String(matched.rate_to_vnd));
    }
  }, [fxDraftCurrency, fxRatesList]);

  const runSimulation = async (override?: {
    serviceCode?: string;
    region?: string;
    weightKg?: number;
    country?: string;
  }) => {
    const svc = override?.serviceCode || selectedService;
    if (!svc) {
      onNotify({ type: 'error', message: 'Chưa có dịch vụ nào đang áp dụng trong bảng giá đang dùng.' });
      return;
    }

    const wVal = override?.weightKg ?? parseWeightKg(weightInput);
    if (wVal === null || wVal < 0.1) {
      onNotify({ type: 'error', message: `Trọng lượng phải là số từ 0,1 kg trở lên. ${WEIGHT_HINT}` });
      return;
    }

    // Ô kích thước: trống cả ba thì bỏ qua; gõ thì phải đủ ba chiều, số hợp lệ (không lặng lẽ bỏ cân quy đổi)
    const dimTexts = [lengthCm, widthCm, heightCm].map((v) => v.trim());
    const dimValues = dimTexts.map((v) => (v ? parseSizeCm(v) : null));
    const anyDim = dimTexts.some(Boolean);
    if (anyDim && dimValues.some((v) => v === null)) {
      onNotify({ type: 'error', message: 'Nhập đủ Dài, Rộng, Cao (cm) của một kiện bằng số (VD: 30,5), hoặc để trống cả ba.' });
      return;
    }
    const [lengthVal, widthVal, heightVal] = anyDim ? dimValues : [null, null, null];

    const parsedItemCount = itemCountInput.trim() ? parseInt(itemCountInput.trim(), 10) : undefined;

    const parsedPackageCount = Number(packageCountInput.trim() || 0);
    if (!Number.isInteger(parsedPackageCount) || parsedPackageCount < 0 || parsedPackageCount > 1000) {
      onNotify({ type: 'error', message: 'Số kiện phải là số nguyên từ 1 đến 1000.' });
      return;
    }

    const manual = entersManualFees ? readManualFees(manualFeeRows) : { fees: [], error: null };
    if (manual.error) {
      onNotify({ type: 'error', message: manual.error });
      return;
    }

    try {
      const result = await simulateMutation.mutateAsync({
        service_code: svc,
        region: override?.region || selectedRegion || 'USA',
        weight_kg: wVal,
        length_cm: lengthVal ?? undefined,
        width_cm: widthVal ?? undefined,
        height_cm: heightVal ?? undefined,
        commodity_code: commodityCode,
        item_count: parsedItemCount && Number.isFinite(parsedItemCount) && parsedItemCount > 0 ? parsedItemCount : undefined,
        destination_zip: destinationZip.trim() || undefined,
        package_count: parsedPackageCount || undefined,
        require_vat: requireVat,
        ship_date: shipDate || undefined,
        country: (override?.country ?? countryHint).trim() || undefined,
        batch_id: draftBatchId || undefined,
        ...(chosenMarkup === null ? {} : { markup_percent: chosenMarkup }),
        ...(customerId ? { customer_id: customerId } : {}),
        ...(manual.fees.length > 0 ? { manual_fees: manual.fees } : {}),
      });
      setQuoteResult(result);
    } catch (err) {
      // Không để kết quả lần trước (ngày gửi, cân, dịch vụ khác) nằm cạnh câu báo lỗi, dễ đọc nhầm là giá vừa tính
      setQuoteResult(null);
      onNotify({
        type: 'error',
        message: `Lỗi tính giá: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  const handleCalculate = async () => {
    await runSimulation();
  };

  const handleSmartAiSearch = async () => {
    const q = searchInput.trim();
    if (!q) {
      onNotify({ type: 'info', message: 'Nhập câu tìm kiếm, VD: "3 đại lý giá tốt nhất đi Mỹ 5kg".' });
      return;
    }
    // Ô cân nặng gõ sai thì báo, không lặng lẽ thay bằng số khác; để trống thì lấy cân trong câu hỏi
    const weightHint = parseWeightKg(weightInput);
    if (weightInput.trim() && (weightHint === null || weightHint < 0.1)) {
      onNotify({ type: 'error', message: `Trọng lượng phải là số từ 0,1 kg trở lên, hoặc để trống để lấy cân trong câu hỏi. ${WEIGHT_HINT}` });
      return;
    }
    try {
      const res = await smartQueryMutation.mutateAsync({
        query: q,
        weight_kg: weightHint ?? undefined,
        require_vat: requireVat,
        markup_percent: markupPercent,
        ship_date: shipDate || undefined,
      });
      if (res.parsed_intent.country) {
        setCountryHint(res.parsed_intent.country);
      }
      if (res.parsed_intent.weight_kg) {
        setWeightInput(weightText(res.parsed_intent.weight_kg));
      }
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Không thể lọc thông minh từ bảng giá đang dùng: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`,
      });
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Form */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <h2 className="text-base font-bold text-slate-800">Thông Số Lô Hàng Báo Giá</h2>
        <p className="text-xs text-slate-500">
          Dịch vụ được lấy tự động từ các bảng giá đang hiệu lực. Mỗi lần tính sẽ lưu một phiếu (mã QT-…) ở Lịch sử báo giá.
        </p>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-slate-700">Nguồn giá</span>
          <Select
            value={draftBatchId}
            onChange={(e) => chooseSource(e.target.value)}
            className="w-full"
          >
            <option value="">Bảng giá đang áp dụng</option>
            {draftBatches.map((b) => (
              <option key={b.id} value={b.id}>
                Tính thử: {b.partner_name} · bản {b.version_number ?? 1} ({formatBatchStatus(b.batch_status)}) · {shortFileName((b.source_filename || b.batch_code).normalize('NFC'))}
              </option>
            ))}
          </Select>
        </label>
        {draftBatchId && (
          <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
            BẢN NHÁP: bảng giá chưa áp dụng, không gửi khách.
          </p>
        )}

        {isRegionsError ? (
          <div role="alert" className="p-4 text-xs text-rose-800 bg-rose-50 rounded-lg border border-rose-200 flex items-center justify-between gap-3">
            <span>Không thể tải danh sách dịch vụ từ bảng giá đang dùng.</span>
            <Button variant="danger"
              type="button"
              onClick={() => void refetchRegions()}
              className="shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Thử lại
            </Button>
          </div>
        ) : isLoadingRegions ? (
          <div className="space-y-3 animate-pulse">
            <span role="status" className="sr-only">Đang tải danh sách dịch vụ...</span>
            <div className="h-9 bg-slate-200 rounded-lg w-full" />
            <div className="grid grid-cols-2 gap-3">
              <div className="h-9 bg-slate-200 rounded-lg" />
              <div className="h-9 bg-slate-200 rounded-lg" />
            </div>
            <div className="h-10 bg-slate-200 rounded-xl w-full" />
          </div>
        ) : regions.length === 0 ? (
          <div className="p-4 text-xs text-amber-800 bg-amber-50 rounded-lg border border-amber-200">
            {draftBatchId
              ? 'Bảng đã chọn chưa có dòng giá nào dùng được.'
              : `Chưa có bảng giá nào đang áp dụng. ${editsFx ? 'Hãy nạp và duyệt một bảng ở Trợ lý bảng giá' : 'Nhờ Ops nạp và duyệt bảng giá'}, hoặc chọn bảng ở "Nguồn giá" để tính thử.`}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCalculate();
            }}
            className="space-y-3 text-xs"
          >
            {/* Unified Search + AI Natural-Language Filter Bar */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
              <label htmlFor="quote-smart-search" className="font-bold text-slate-700 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                <span>Tìm nhanh dịch vụ / Hỏi AI lọc đại lý từ bảng giá đang dùng:</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
                  <Input
                    id="quote-smart-search"
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSmartAiSearch();
                      }
                    }}
                    placeholder='Gõ lọc trực tiếp (VD: DHL, Tài liệu) hoặc hỏi: "3 đại lý giá tốt nhất đi Mỹ 5kg"...'
                    className="w-full pl-8"
                  />
                </div>
                <Button variant="dark"
                  type="button"
                  disabled={smartQueryMutation.isPending || !searchInput.trim()}
                  onClick={() => void handleSmartAiSearch()}
                  className="shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {smartQueryMutation.isPending ? 'Đang lọc...' : 'AI lọc'}
                </Button>
              </div>

              {smartQueryMutation.data && (
                <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="font-bold text-slate-800">
                      <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[11px] mr-1.5">
                        {smartQueryMutation.data.parsed_intent.parsed_by === 'AI' ? 'AI' : 'Quy tắc'}
                      </span>
                      {smartQueryMutation.data.parsed_intent.intent_summary} (Cân: {formatKg(smartQueryMutation.data.parsed_intent.effective_weight_kg)})
                      {smartQueryMutation.data.goods_filter && (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                          Chỉ hiện giá cho: {smartQueryMutation.data.goods_filter.join(', ')}
                        </span>
                      )}
                    </div>
                    <span className="text-slate-500 tabular-nums">
                      Đủ ĐK: <strong>{smartQueryMutation.data.total_quotable}</strong>/{smartQueryMutation.data.total_candidates} gói
                    </span>
                  </div>

                  {(smartQueryMutation.data.scheduled_tables?.length ?? 0) > 0 && (
                    <div role="note" data-scheduled-tables className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2 space-y-0.5">
                      <p className="font-semibold">Có bảng giá mới đã duyệt cho ngày gửi này, nhưng tới ngày hiệu lực mới được dùng để báo giá:</p>
                      <ul className="list-disc pl-4">
                        {smartQueryMutation.data.scheduled_tables!.map((t, i) => (
                          <li key={`${t.partner_name ?? ''}-${t.effective_from}-${i}`}>
                            Bảng của {t.partner_name ?? 'đại lý'} hiệu lực từ <span className="tabular-nums">{formatPlainDate(t.effective_from)}</span>
                          </li>
                        ))}
                      </ul>
                      <p>Giá dưới đây chỉ lấy từ bảng đang dùng hôm nay. Đợi tới ngày hiệu lực rồi tính lại nếu cần giá theo bảng mới.</p>
                    </div>
                  )}

                  {smartQueryMutation.data.options.length === 0 ? (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                      Không tìm thấy bảng giá đang dùng khớp yêu cầu này (Hệ thống không tự bịa giá).
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {smartQueryMutation.data.options.map((opt) => (
                        <div
                          key={opt.service_code}
                          className="border border-slate-200 rounded-md p-2 flex items-center justify-between gap-2 hover:bg-blue-50/40"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">
                              {opt.partner_name} · {opt.dest_zone}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{opt.service_name}</div>
                            {!opt.is_quotable && opt.unquotable_reason && (
                              <div className="text-[11px] text-rose-700 mt-0.5">{opt.unquotable_reason}</div>
                            )}
                            {opt.is_quotable && opt.warnings?.map((warning) => (
                              <div key={warning} className="text-[11px] text-amber-800 mt-0.5">⚠ {warning}</div>
                            ))}
                          </div>
                          <div className="text-right shrink-0 flex items-center gap-2">
                            <div className="tabular-nums">
                              <div className="font-bold text-slate-800">
                                {(() => {
                                  const unit = opt.currency && opt.currency !== 'VND' ? opt.currency : 'đ';
                                  return opt.is_quotable && (opt.sell_price ?? opt.level3_final_allin)
                                    ? `${(opt.sell_price ?? opt.level3_final_allin ?? 0).toLocaleString('vi-VN')} ${unit}`
                                    : opt.level1_raw_rate > 0
                                      ? `Gốc: ${opt.level1_raw_rate.toLocaleString('vi-VN')} ${unit}`
                                      : 'Chưa có giá';
                                })()}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {opt.is_quotable ? 'Đủ ALL-IN' : 'Tạm khóa ALL-IN'}
                              </div>
                            </div>
                            <Button variant="primary" size="1"
                              type="button"
                              onClick={() => {
                                setSelectedRegion(opt.region);
                                setSelectedService(opt.service_code);
                                setWeightInput(weightText(smartQueryMutation.data!.parsed_intent.effective_weight_kg));
                                const resolvedCountry = smartQueryMutation.data!.parsed_intent.country || '';
                                setCountryHint(resolvedCountry);
                                void runSimulation({
                                  serviceCode: opt.service_code,
                                  region: opt.region,
                                  weightKg: smartQueryMutation.data!.parsed_intent.effective_weight_kg,
                                  country: resolvedCountry,
                                });
                              }}
                            >
                              Tính chi tiết
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full sm:w-80">
                <label htmlFor="quote-customer" className="font-bold text-slate-700 block mb-1">
                  Khách hàng:
                </label>
                <Select id="quote-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full">
                  <option value="">Khách lẻ (chưa chọn khách)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.code}
                    </option>
                  ))}
                </Select>
              </div>
              <p className="pb-2 text-[11px] text-slate-500">Chọn khách để áp mức lời riêng của khách và lưu phiếu vào lịch sử của khách đó.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="quote-region" className="font-bold text-slate-700 block mb-1">
                  Tuyến:
                </label>
                <Select
                  id="quote-region"
                  value={selectedRegion}
                  onChange={(e) => setSelectedRegion(e.target.value)}
                  className="w-full"
                >
                  {regions.map((r) => (
                    <option key={r} value={r}>
                      {formatRegionName(r)}
                    </option>
                  ))}
                </Select>
                {selectedRegion === 'MULTI_ZONE' && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Chưa biết nước thuộc vùng nào: gõ nước ở So sánh giá, máy tự chọn vùng{editsFx ? ', hoặc xem màn Phiên bản & vùng giá' : ''}.
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="quote-service" className="font-bold text-slate-700 block mb-1">
                  Dịch Vụ &amp; Đối Tác ({servicesInRegion.length} lựa chọn):
                </label>
                <Select
                  id="quote-service"
                  value={selectedService}
                  onChange={(e) => setSelectedService(e.target.value)}
                  className="w-full"
                >
                  {servicesInRegion.map((s) => (
                    <option key={s.service_code} value={s.service_code}>
                      {s.service_name}
                    </option>
                  ))}
                </Select>
                {notAppliedYet.length > 0 && (
                  <div role="note" data-not-applied className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 space-y-1">
                    <p>
                      Đại lý này còn bảng giá chưa áp dụng:{' '}
                      {notAppliedYet
                        .map((b) => {
                          if (b.batch_status === 'SCHEDULED' && b.effective_from) {
                            return `bản ${b.version_number ?? 1} (Chờ hiệu lực từ ${formatPlainDate(b.effective_from)})`;
                          }
                          const from = b.batch_status === 'APPROVED' && b.effective_from ? `, hiệu lực từ ${formatPlainDate(b.effective_from)}` : '';
                          return `bản ${b.version_number ?? 1} (${formatBatchStatus(b.batch_status)}${from})`;
                        })
                        .join('; ')}
                      . Giá ở đây đang tính theo bảng đang áp dụng.
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {notAppliedYet.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => chooseSource(b.id)}
                          className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950"
                        >
                          Tính thử bản {b.version_number ?? 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="quote-weight" className="font-bold text-slate-700 block mb-1">
                  Trọng lượng (kg):
                </label>
                <Input
                  id="quote-weight"
                  type="text"
                  inputMode="decimal"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  placeholder="VD: 0,5 hoặc 30,5"
                  className="w-full"
                />
              </div>
              <div>
                <label htmlFor="quote-country" className="font-bold text-slate-700 block mb-1">
                  Nước nhận:
                </label>
                <Input
                  id="quote-country"
                  type="text"
                  value={countryHint}
                  onChange={(e) => setCountryHint(e.target.value)}
                  placeholder="VD: New Zealand"
                  className="w-full"
                />
              </div>
              <div>
                <label htmlFor="quote-zip" className="font-bold text-slate-700 block mb-1">
                  Zipcode / Postcode:
                </label>
                <Input
                  id="quote-zip"
                  type="text"
                  value={destinationZip}
                  onChange={(e) => setDestinationZip(e.target.value)}
                  className="w-full"
                  placeholder="VD: 01002 (Vùng xa)"
                />
              </div>
            </div>

            <div>
              <span className="font-bold text-slate-700 block mb-1">
                Kích thước mỗi kiện (cm), tùy chọn. Cân quy đổi tính theo số kiện, các kiện cùng cỡ:
              </span>
              <div className="grid grid-cols-3 gap-2">
                <Input
                  aria-label="Chiều dài (cm)"
                  inputMode="decimal"
                  placeholder="Dài (cm)"
                  value={lengthCm}
                  onChange={(e) => setLengthCm(e.target.value)}
                />
                <Input
                  aria-label="Chiều rộng (cm)"
                  inputMode="decimal"
                  placeholder="Rộng (cm)"
                  value={widthCm}
                  onChange={(e) => setWidthCm(e.target.value)}
                />
                <Input
                  aria-label="Chiều cao (cm)"
                  inputMode="decimal"
                  placeholder="Cao (cm)"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="quote-commodity" className="font-bold text-slate-700 block mb-1">
                  Loại hàng & phụ thu:
                </label>
                <Select
                  id="quote-commodity"
                  value={commodityCode}
                  onChange={(e) => setCommodityCode(e.target.value)}
                  className="w-full"
                >
                  <option value="GENERAL">Hàng thông thường (không phụ thu)</option>
                  {scopedCommodities.map((c, idx) => {
                    const cur = c.currency || 'VND';
                    const curLabel = cur === 'VND' ? 'đ' : ` ${cur}`;
                    return (
                      <option key={`${c.partner_id}_${c.commodity_code || idx}`} value={c.commodity_code || ''}>
                        [{c.partner_id}] {c.commodity_name_vi}{c.source_sheet_name ? ` — ${c.source_sheet_name}` : ''} (+{c.surcharge_amount.toLocaleString('vi-VN')}{curLabel}
                        {c.surcharge_unit === 'PER_KG' ? '/kg' : ''}){c.source_sheet_name ? ` · ${c.source_sheet_name}` : ''}
                      </option>
                    );
                  })}
                </Select>
                {scopedCommodities.length === 0 && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Đối tác này chưa có phụ thu hàng hóa phù hợp tuyến.
                  </p>
                )}
                {requiresItemCount && (
                  <div className="mt-2">
                    <label htmlFor="quote-item-count" className="font-bold text-amber-800 block mb-1 text-[11px]">
                      Số lượng món / chai / cái (bắt buộc với loại hàng này):
                    </label>
                    <Input
                      id="quote-item-count"
                      type="number"
                      min={1}
                      step={1}
                      placeholder="VD: 3 hoặc 5"
                      value={itemCountInput}
                      onChange={(e) => setItemCountInput(e.target.value)}
                      className="w-full"
                    />
                  </div>
                )}
              </div>
              <div>
                <label htmlFor="quote-package-count" className="font-bold text-slate-700 block mb-1">
                  Số kiện:
                </label>
                <Input
                  id="quote-package-count"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="Để trống = 1 kiện"
                  value={packageCountInput}
                  onChange={(e) => setPackageCountInput(e.target.value)}
                  className="w-full"
                />
              </div>
              <div>
                <label htmlFor="quote-ship-date" className="font-bold text-slate-700 block mb-1">
                  Ngày gửi hàng dự kiến{shipDate && <span className="font-semibold tabular-nums text-slate-900"> · {formatPlainDate(shipDate)}</span>}
                </label>
                <Input
                  id="quote-ship-date"
                  type="date"
                  value={shipDate}
                  onChange={(e) => setShipDate(e.target.value)}
                  className="w-full"
                />
              </div>
            </div>

            {entersManualFees && <ManualFeesEditor idPrefix="quote" rows={manualFeeRows} onChange={setManualFeeRows} />}

            {/* Collapsible Internal FX Rate Config Bar */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-slate-700">
                  <span className="font-bold">Tỷ giá quy đổi FX:</span>
                  {fxRatesList.length === 0 ? (
                    <span className="text-slate-500">Chưa cấu hình (sẽ khóa nếu cước &amp; phụ phí lệch tiền tệ)</span>
                  ) : (
                    fxRatesList.map((fx) => (
                      <span
                        key={fx.currency}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 font-semibold text-slate-800 tabular-nums"
                      >
                        1 {fx.currency} = {fx.rate_to_vnd.toLocaleString('vi-VN')} đ
                      </span>
                    ))
                  )}
                </div>
                {editsFx && (
                  <Button variant="link"
                    type="button"
                    onClick={() => setShowFxDrawer((v) => !v)}
                  >
                    {showFxDrawer ? 'Ẩn chỉnh tỷ giá' : 'Cập nhật tỷ giá'}
                  </Button>
                )}
              </div>
              {editsFx && showFxDrawer && (
                <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
                  <Select
                    value={fxDraftCurrency}
                    onChange={(e) => setFxDraftCurrency(e.target.value)}
                  >
                    <option value="USD">USD</option>
                    <option value="GBP">GBP</option>
                    <option value="CAD">CAD</option>
                    <option value="AUD">AUD</option>
                    <option value="EUR">EUR</option>
                  </Select>
                  <Input
                    inputMode="decimal"
                    value={fxDraftRate}
                    onChange={(e) => setFxDraftRate(e.target.value)}
                    placeholder="VD: 32.500"
                    className="w-32"
                  />
                  <Button variant="secondary" size="1"
                    type="button"
                    disabled={upsertFxMutation.isPending}
                    onClick={async () => {
                      const val = parseMoney(fxDraftRate);
                      if (!Number.isFinite(val) || val <= 0) {
                        onNotify({ type: 'error', message: 'Nhập tỷ giá hợp lệ (> 0 đ).' });
                        return;
                      }
                      try {
                        const rate = { currency: fxDraftCurrency, rate_to_vnd: val };
                        try {
                          await upsertFxMutation.mutateAsync(rate);
                        } catch (err) {
                          const message = err instanceof Error ? err.message : '';
                          if (!message.includes('bất thường') || !(await confirm(`${message}\n\nVẫn lưu số này?`, { confirmLabel: 'Vẫn lưu' }))) throw err;
                          await upsertFxMutation.mutateAsync({ ...rate, confirm_unusual: true });
                        }
                        onNotify({
                          type: 'success',
                          message: `Đã lưu tỷ giá 1 ${fxDraftCurrency} = ${val.toLocaleString('vi-VN')} đ.`,
                        });
                        if (quoteResult) {
                          await runSimulation();
                        }
                      } catch (err) {
                        onNotify({
                          type: 'error',
                          message: err instanceof Error ? err.message : 'Lỗi lưu tỷ giá',
                        });
                      }
                    }}
                  >
                    {upsertFxMutation.isPending ? 'Đang lưu...' : 'Lưu tỷ giá'}
                  </Button>
                </div>
              )}
            </div>

            {/* Dynamic Excel Notes & Conditions Box (Code + AI extracted for this service) */}
            {liveExcelNotes.length > 0 && (
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-1.5">
                <div className="font-bold text-[11px] text-amber-950 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    Lưu ý &amp; Các khoản còn tính trong file Excel ({liveExcelNotes.length} mục đã đọc):
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] pr-1">
                  {liveExcelNotes.map((n, idx) => (
                    <div key={`${n.id}_${idx}`} className="bg-white/90 border border-amber-200/70 rounded px-2 py-1 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 flex items-center gap-1">
                          {n.is_ai_extracted && (
                            <span className="px-1 py-0.5 rounded bg-purple-100 text-purple-800 text-[11px] font-extrabold shrink-0">
                              AI
                            </span>
                          )}
                          <span>{n.notes && n.notes.length > n.title.length && n.notes.includes(n.title) ? `${n.title}…` : n.title}</span>
                        </div>
                        {n.notes && (
                          <div className="text-[11px] text-slate-600 leading-snug">{ruleNoteText(n.notes)}</div>
                        )}
                      </div>
                      {n.amount !== null && n.amount > 0 && (
                        <span className="font-bold text-rose-700 tabular-nums shrink-0 text-[11px]">
                          +{formatSurcharge(n.amount, n.unit, n.currency)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="vat-check"
                  checked={requireVat}
                  onChange={(e) => setRequireVat(e.target.checked)}
                  className="w-4"
                />
                <label htmlFor="vat-check" className="font-semibold text-slate-700 cursor-pointer">
                  Xuất hóa đơn VAT
                </label>
              </div>
              <div className="flex flex-col items-end gap-1">
                <MarkupControl id="quote-markup" value={markupPercent} onChange={setChosenMarkup} />
                <MarkupPolicyNote policyPercent={policyPercent} restricted={!seesCost} chosen={markupPercent} />
              </div>
            </div>

            <Button variant="primary"
              type="submit"
              disabled={simulateMutation.isPending || !selectedService}
              className="w-full mt-2"
            >
              <Calculator className="w-4 h-4" />
              {simulateMutation.isPending ? 'Đang tính toán...' : 'Tính giá & lưu phiếu'}
            </Button>
          </form>
        )}
      </div>

      <QuoteResultPanel quoteResult={quoteResult} />
    </div>
  );
}
