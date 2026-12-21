'use client';

import { parseMoney } from '@/lib/money';
import { formatPlainDate } from '@/lib/datetime';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import React, { useState, useEffect, useMemo } from 'react';
import { applicableCommodities } from '@/lib/commodity-scope';
import { AlertTriangle, Calculator, FileCheck2, RefreshCw, Search, Sparkles, Info, CheckCircle2 } from 'lucide-react';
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
import { formatRegionName } from '@/lib/labels';
import type { QuoteResult, ToastNotice } from '@/types/pricing';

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
  const [shipDate, setShipDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  /** '' = khách lẻ */
  const [customerId, setCustomerId] = useState<string>('');
  const { data: customers = [] } = useCustomers();
  const { data: policyTiers } = usePricingPolicies();
  /** null = chưa chỉnh: máy chủ tự áp mức lời theo chính sách của khách và tuyến */
  const [chosenMarkup, setChosenMarkup] = useState<number | null>(null);
  const seesCost = useMe().data?.sees_cost ?? false;
  const policyPercent = policyPercentFor(policyTiers, selectedRegion || null, customerId || null);
  // Ô biên lãi hiện mức theo chính sách cho tới khi người dùng tự chọn, để không lỡ báo giá 0%
  const markupPercent = chosenMarkup ?? policyPercent ?? 0;
  const [requireVat, setRequireVat] = useState<boolean>(true);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);

  const parsedWeightKg = useMemo(() => {
    const v = parseFloat(weightInput.replace(',', '.'));
    return Number.isFinite(v) && v >= 0.1 ? v : 0.5;
  }, [weightInput]);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.region) setSelectedRegion(prefill.region);
    if (prefill.serviceCode) setSelectedService(prefill.serviceCode);
    if (prefill.weightKg > 0) setWeightInput(String(prefill.weightKg));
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

    const wVal = override?.weightKg ?? parseFloat(weightInput.replace(',', '.'));
    if (!Number.isFinite(wVal) || wVal < 0.1) {
      onNotify({ type: 'error', message: 'Trọng lượng phải là số hợp lệ từ 0.1 kg trở lên (VD: 0.5, 1, 2.5).' });
      return;
    }

    const parsedItemCount = itemCountInput.trim() ? parseInt(itemCountInput.trim(), 10) : undefined;

    const parsedPackageCount = Number(packageCountInput.trim() || 0);
    if (!Number.isInteger(parsedPackageCount) || parsedPackageCount < 0 || parsedPackageCount > 1000) {
      onNotify({ type: 'error', message: 'Số kiện phải là số nguyên từ 1 đến 1000.' });
      return;
    }

    try {
      const result = await simulateMutation.mutateAsync({
        service_code: svc,
        region: override?.region || selectedRegion || 'USA',
        weight_kg: wVal,
        length_cm: lengthCm ? parseFloat(lengthCm) : undefined,
        width_cm: widthCm ? parseFloat(widthCm) : undefined,
        height_cm: heightCm ? parseFloat(heightCm) : undefined,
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
      });
      setQuoteResult(result);
    } catch (err) {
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
    try {
      const res = await smartQueryMutation.mutateAsync({
        query: q,
        weight_kg: parsedWeightKg,
        require_vat: requireVat,
        markup_percent: markupPercent,
        ship_date: shipDate || undefined,
      });
      if (res.parsed_intent.country) {
        setCountryHint(res.parsed_intent.country);
      }
      if (res.parsed_intent.weight_kg) {
        setWeightInput(String(res.parsed_intent.weight_kg));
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
          Dịch vụ được lấy tự động từ các bảng giá đang hiệu lực. Mỗi lần tính sẽ lưu mã đối chiếu (Snapshot).
        </p>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-slate-700">Nguồn giá</span>
          <Select
            value={draftBatchId}
            onChange={(e) => {
              setDraftBatchId(e.target.value);
              setSelectedRegion('');
              setSelectedService('');
              setQuoteResult(null);
            }}
            className="w-full"
          >
            <option value="">Bảng giá đang áp dụng</option>
            {draftBatches.map((b) => (
              <option key={b.id} value={b.id}>
                Tính thử: {b.partner_name} · {b.batch_code} ({b.batch_status})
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
          <div className="p-4 text-xs text-rose-800 bg-rose-50 rounded-lg border border-rose-200 flex items-center justify-between gap-3">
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
          <div aria-busy="true" className="space-y-3 animate-pulse">
            <span className="sr-only">Đang tải danh sách dịch vụ...</span>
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
              : 'Chưa có bảng giá nào đang áp dụng. Hãy duyệt và kích hoạt một bảng ở mục Kiểm duyệt, hoặc chọn bảng ở "Nguồn giá" để tính thử.'}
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
                <span>Tìm nhanh dịch vụ / Hỏi AI lọc đại lý từ bảng giá đang dùng (chỉ dữ liệu thật):</span>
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
                      <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] mr-1.5">
                        {smartQueryMutation.data.parsed_intent.parsed_by === 'AI' ? 'AI' : 'Quy tắc'}
                      </span>
                      {smartQueryMutation.data.parsed_intent.intent_summary} (Cân: {smartQueryMutation.data.parsed_intent.effective_weight_kg} kg)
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
                            <div className="text-[10px] text-slate-500 truncate">{opt.service_name}</div>
                            {!opt.is_quotable && opt.unquotable_reason && (
                              <div className="text-[10px] text-rose-700 mt-0.5">{opt.unquotable_reason}</div>
                            )}
                            {opt.is_quotable && opt.warnings?.map((warning) => (
                              <div key={warning} className="text-[10px] text-amber-800 mt-0.5">⚠ {warning}</div>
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
                              <div className="text-[10px] text-slate-500">
                                {opt.is_quotable ? 'Đủ ALL-IN' : 'Tạm khóa ALL-IN'}
                              </div>
                            </div>
                            <Button variant="primary" size="1"
                              type="button"
                              onClick={() => {
                                setSelectedRegion(opt.region);
                                setSelectedService(opt.service_code);
                                setWeightInput(String(smartQueryMutation.data!.parsed_intent.effective_weight_kg));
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
                    Tra cứu nước thuộc Zone nào tại mục Phiên bản &amp; Zone.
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
                  placeholder="VD: 0.5, 1, 2.5"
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
                  type="number"
                  placeholder="Dài (cm)"
                  value={lengthCm}
                  onChange={(e) => setLengthCm(e.target.value)}
                />
                <Input
                  aria-label="Chiều rộng (cm)"
                  type="number"
                  placeholder="Rộng (cm)"
                  value={widthCm}
                  onChange={(e) => setWidthCm(e.target.value)}
                />
                <Input
                  aria-label="Chiều cao (cm)"
                  type="number"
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
                <Button variant="link"
                  type="button"
                  onClick={() => setShowFxDrawer((v) => !v)}
                >
                  {showFxDrawer ? 'Ẩn chỉnh tỷ giá' : 'Cập nhật tỷ giá'}
                </Button>
              </div>
              {showFxDrawer && (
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
                          if (!message.includes('bất thường') || !window.confirm(`${message}\n\nVẫn lưu số này?`)) throw err;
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
                            <span className="px-1 py-0.5 rounded bg-purple-100 text-purple-800 text-[9px] font-extrabold shrink-0">
                              AI
                            </span>
                          )}
                          <span>{n.notes && n.notes.length > n.title.length && n.notes.includes(n.title) ? `${n.title}…` : n.title}</span>
                        </div>
                        {n.notes && (
                          <div className="text-[10px] text-slate-600 leading-snug">{n.notes}</div>
                        )}
                      </div>
                      {n.amount !== null && n.amount > 0 && (
                        <span className="font-bold text-rose-700 tabular-nums shrink-0 text-[10px]">
                          +{n.amount.toLocaleString('vi-VN')} {n.unit === 'PER_KG' ? 'đ/kg' : n.unit === 'PERCENT' ? '%' : 'đ/lô'}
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

      {/* Result */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm h-full flex flex-col">
        <h2 className="text-base font-bold text-slate-800 mb-4">Kết quả: giá mua → giá vốn → giá bán</h2>

        {!quoteResult ? (
          <div className="flex-1 min-h-[16rem] flex flex-col items-center justify-center text-slate-400 text-xs text-center border-2 border-dashed border-slate-200 rounded-xl p-6">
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
                      className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        quoteResult.quote_status === 'QUOTABLE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : quoteResult.quote_status === 'QUOTABLE_WITH_ASSUMPTIONS'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {quoteResult.quote_status}
                    </span>
                  )}
                  {quoteResult.confidence && (
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold text-[10px]">
                      {quoteResult.confidence}
                    </span>
                  )}
                  {quoteResult.is_preview_unconfirmed && (
                    <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold text-[10px]">
                      Chờ Ops xác nhận (Lần 1)
                    </span>
                  )}
                </div>
                <span className="text-slate-600 tabular-nums">
                  Cân tính cước: <strong>{quoteResult.chargeable_weight_kg ?? quoteResult.weight_kg} kg</strong>
                  {quoteResult.dim_weight_kg ? ` (Quy đổi: ${quoteResult.dim_weight_kg}kg)` : ''}
                </span>
              </div>
            )}

            {!quoteResult.is_quotable && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-xs text-rose-900">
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
                          <span className="ml-1.5 text-[10px] text-slate-500">({a.source_ref})</span>
                        )}
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold text-[9px] shrink-0 ${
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
                      <div className="text-[10px] font-bold text-slate-500 uppercase">Cấp 1: Cước Gốc</div>
                      <div className="font-bold text-sm text-slate-800 mt-1 tabular-nums">
                        {quoteResult.level1_raw_rate.toLocaleString('vi-VN')} {curUnit}
                      </div>
                    </div>
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                      <div className="text-[10px] font-bold text-blue-600 uppercase">Cấp 2: ALL-IN Chuẩn</div>
                      <div className="font-bold text-sm text-blue-900 mt-1 tabular-nums">
                        {quoteResult.level2_baseline_allin
                          ? `${quoteResult.level2_baseline_allin.toLocaleString('vi-VN')} ${curUnit}`
                          : 'Tạm khóa'}
                      </div>
                    </div>
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                      <div className="text-[10px] font-bold text-emerald-700 uppercase">
                        {quoteResult.markup_percent ? `Giá Bán (+${quoteResult.markup_percent}%)` : 'Cấp 3: ALL-IN Cuối'}
                      </div>
                      <div className="font-extrabold text-base text-emerald-700 mt-1 tabular-nums">
                        {(quoteResult.sell_price ?? quoteResult.level3_final_allin)
                          ? `${(quoteResult.sell_price ?? quoteResult.level3_final_allin ?? 0).toLocaleString('vi-VN')} ${curUnit}`
                          : 'Tạm khóa'}
                      </div>
                      {quoteResult.markup_percent ? (
                        <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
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
                    const feeAmt = quoteResult.breakdown
                      .filter(
                        (b) =>
                          !['BASE_FREIGHT', 'FUEL_SURCHARGE', 'TAX_VAT'].includes(b.code) &&
                          b.amount > 0,
                      )
                      .reduce((s, b) => s + b.amount, 0);
                    const allin = quoteResult.level3_final_allin ?? 0;
                    const gap =
                      quoteResult.sell_price && allin > 0 && quoteResult.sell_price > allin
                        ? quoteResult.sell_price - allin
                        : 0;
                    // Giá bán = All-in đã gồm VAT × (1 + lãi%): trong phần chênh có cả VAT trên tiền lãi,
                    // nên tách ra để "Biên lãi" chỉ là tiền lãi thật (chưa VAT).
                    const markupAmt = allin > 0 ? Math.round((gap * (allin - vatAmt)) / allin) : 0;
                    const vatTotal = vatAmt + (gap - markupAmt);
                    const segments = [
                      { label: 'Cước cơ bản', amount: baseAmt, color: 'bg-sky-600', dot: 'bg-sky-600' },
                      { label: 'PPXD', amount: fuelAmt, color: 'bg-amber-500', dot: 'bg-amber-500' },
                      { label: 'Phụ phí', amount: feeAmt, color: 'bg-violet-600', dot: 'bg-violet-600' },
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
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                    item.confidence === 'OPS_CONFIRMED'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : item.confidence === 'INFERRED_AI'
                                        ? 'bg-purple-100 text-purple-800'
                                        : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {item.confidence}
                                </span>
                              )}
                            </div>
                            {(item.source_ref || item.notes) && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {item.source_ref ? `[${item.source_ref}] ` : ''}
                                {item.notes}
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
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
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
                        <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[10px]">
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
                              <div className="text-[10px] text-slate-500">
                                Nguồn: {m.source_ref}
                                {m.notes ? ` · ${m.notes}` : ''}
                              </div>
                            </div>
                            {m.amount !== null && m.amount > 0 && (
                              <span className="font-bold text-orange-800 tabular-nums shrink-0 text-[10px]">
                                {m.amount.toLocaleString('vi-VN')} {m.currency === 'VND' ? 'đ' : m.currency}
                                {m.unit === 'PER_KG' ? '/kg' : m.unit === 'PERCENT' ? '%' : '/lô'}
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
                            <span className="px-1 py-0.5 rounded bg-purple-100 text-purple-800 text-[9px] font-extrabold shrink-0">
                              AI
                            </span>
                          )}
                          <span>{n.notes && n.notes.length > n.title.length && n.notes.includes(n.title) ? `${n.title}…` : n.title}</span>
                          {(n.source_sheet || n.source_row) && (
                            <span className="text-[10px] text-slate-400 font-normal">
                              ({n.source_sheet || ''} {n.source_row ? `Dòng ${n.source_row}` : ''})
                            </span>
                          )}
                        </div>
                        {n.notes && <div className="text-[10px] text-slate-600">{n.notes}</div>}
                      </div>
                      {n.amount !== null && n.amount > 0 && (
                        <span className="font-bold text-rose-700 tabular-nums shrink-0 text-[10px]">
                          +{n.amount.toLocaleString('vi-VN')} {n.unit === 'PER_KG' ? 'đ/kg' : n.unit === 'PERCENT' ? '%' : 'đ/lô'}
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
    </div>
  );
}
